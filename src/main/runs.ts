import { query } from '@anthropic-ai/claude-agent-sdk';
import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { AskedFolder, Run, RunKind, WorkLogCause } from '../shared/types';
import { stepOf } from './claude';
import { endedByAppError, listSavedRuns, saveRun } from './db';
import { logRunEnded } from './worklog';

/** Checks a run after its success result. Resolves to the error text that fails the run, or to null. */
export type RunCheck = () => Promise<string | null>;

export type RunRequest = {
  projectId: string;
  taskId: string;
  kind: RunKind;
  /** Who started the run. The work log entry of its end keeps it. */
  cause: WorkLogCause;
  prompt: string;
  /** The SDK options. Their abortController, when set, stops the run, so tools built before the run can follow it. */
  options: Options;
  /** Runs after the success result. Its error text fails the run. */
  check?: RunCheck;
  /** Called once when the run ends done. */
  onDone?: (run: Run) => void;
  /** The task branch of a work run. */
  branch?: string | null;
};

/** Thrown when a run starts on a task that already has a running agent. */
export class RunConflictError extends Error {
  constructor(taskId: string) {
    super(`Task ${taskId} already has a running agent`);
    this.name = 'RunConflictError';
  }
}

/** Thrown when a stop names a task that has no running agent. */
export class NoRunError extends Error {
  constructor(taskId: string) {
    super(`Task ${taskId} has no running agent`);
    this.name = 'NoRunError';
  }
}

type RunEntry = {
  run: Run;
  cause: WorkLogCause;
  /** True once the end of the run is in the work log, or for a run that ended before the app started. */
  endLogged: boolean;
  controller: AbortController;
  /** Resolves with a copy of the run when it leaves running. */
  ended: Promise<Run>;
  resolveEnded: (run: Run) => void;
};

/** Project id to task id to the last run of that task, read from the saved runs on first use. */
const runsByProject = new Map<string, Map<string, RunEntry>>();

let notifyRunChanged: (run: Run) => void = () => {};

/** Sets the function told about each change of a run. */
export function onRunChanged(listener: (run: Run) => void): void {
  notifyRunChanged = listener;
}

function newEntry(
  run: Run,
  cause: WorkLogCause,
  controller: AbortController = new AbortController(),
): RunEntry {
  let resolveEnded: (run: Run) => void = () => {};
  const ended = new Promise<Run>((resolve) => {
    resolveEnded = resolve;
  });
  return {
    run,
    cause,
    endLogged: false,
    controller,
    ended,
    resolveEnded,
  };
}

/** An entry for a run that ended before this start of the app. */
function endedEntry(run: Run): RunEntry {
  const entry = newEntry(run, 'user');
  entry.endLogged = true;
  entry.resolveEnded({ ...run });
  return entry;
}

function projectRuns(projectId: string): Map<string, RunEntry> {
  let runs = runsByProject.get(projectId);
  if (!runs) {
    runs = new Map();
    // The database failed the runs left running when the app last closed, so every saved run has ended.
    for (const run of listSavedRuns(projectId)) {
      runs.set(run.taskId, endedEntry(run));
    }
    runsByProject.set(projectId, runs);
  }
  return runs;
}

/** Starts an agent on a task and returns the run at once. Throws RunConflictError when the task has a running agent. */
export function startRun(request: RunRequest): Run {
  const { projectId, taskId, kind, cause, prompt, options, check, onDone } = request;
  const runs = projectRuns(projectId);
  if (runs.get(taskId)?.run.state === 'running') {
    throw new RunConflictError(taskId);
  }

  const run: Run = {
    projectId,
    taskId,
    kind,
    state: 'running',
    step: '',
    sessionId: null,
    error: null,
    branch: request.branch ?? null,
    askedFolder: null,
  };
  const entry = newEntry(run, cause, options.abortController);
  runs.set(taskId, entry);

  let messages: AsyncIterable<SDKMessage> | undefined;
  try {
    messages = query({ prompt, options: { ...options, abortController: entry.controller } });
  } catch (error) {
    failRun(entry, error);
  }

  emit(entry);
  if (messages) {
    void consumeRun(entry, messages, check, onDone);
  }
  return { ...run };
}

export function listRuns(projectId: string): Run[] {
  return [...projectRuns(projectId).values()].map((entry) => ({ ...entry.run }));
}

export function getRun(projectId: string, taskId: string): Run | null {
  const entry = projectRuns(projectId).get(taskId);
  return entry ? { ...entry.run } : null;
}

export function isRunning(projectId: string, taskId: string): boolean {
  return runsByProject.get(projectId)?.get(taskId)?.run.state === 'running';
}

/** The tasks whose run is being prepared (for example a worktree being added), as `<project id>/<task id>`. */
const reservedTasks = new Set<string>();

/** True when a task has a running agent or a run being prepared. */
export function isBusy(projectId: string, taskId: string): boolean {
  return isRunning(projectId, taskId) || reservedTasks.has(`${projectId}/${taskId}`);
}

/** Marks a task busy while its run is prepared, so a second start or a chat message is refused. Throws RunConflictError when the task is already busy. Returns the function that releases it. */
export function reserveTask(projectId: string, taskId: string): () => void {
  if (isBusy(projectId, taskId)) {
    throw new RunConflictError(taskId);
  }

  const key = `${projectId}/${taskId}`;
  reservedTasks.add(key);

  function release(): void {
    reservedTasks.delete(key);
  }
  return release;
}

/** Stops the running agent of a task and returns the stopped run. Throws NoRunError when the task has none. */
export function stopRun(projectId: string, taskId: string): Run {
  const entry = runsByProject.get(projectId)?.get(taskId);
  if (!entry || entry.run.state !== 'running') {
    throw new NoRunError(taskId);
  }

  stopEntry(entry);
  return { ...entry.run };
}

/** Ends every running agent of every project. The app calls it when it quits: each run fails with that reason and its last step. */
export function stopAllRuns(): void {
  for (const runs of runsByProject.values()) {
    for (const entry of runs.values()) {
      if (entry.run.state === 'running') {
        quitEntry(entry);
      }
    }
  }
}

/** Stops and forgets the runs of a removed project. */
export function forgetRuns(projectId: string): void {
  for (const entry of runsByProject.get(projectId)?.values() ?? []) {
    if (entry.run.state === 'running') {
      stopEntry(entry);
    }
  }
  runsByProject.delete(projectId);
}

/** Adds a done work run for a task that has no run in memory, as after an app restart. It sends no event. */
export function restoreRun(projectId: string, taskId: string, branch: string): void {
  const runs = projectRuns(projectId);
  if (runs.has(taskId)) {
    return;
  }

  const run: Run = {
    projectId,
    taskId,
    kind: 'work',
    state: 'done',
    step: '',
    sessionId: null,
    error: null,
    branch,
    askedFolder: null,
  };
  runs.set(taskId, endedEntry(run));
}

/** Clears the branch of the last run of a task after the branch is merged. */
export function markMerged(projectId: string, taskId: string): void {
  const entry = runsByProject.get(projectId)?.get(taskId);
  if (!entry) {
    return;
  }
  entry.run.branch = null;
  emit(entry);
}

/** Shows the folder the running agent of a task asks for, or hides it (null). Does nothing once the run ended. */
export function showAskedFolder(
  projectId: string,
  taskId: string,
  asked: AskedFolder | null,
): void {
  const entry = runsByProject.get(projectId)?.get(taskId);
  if (!entry || entry.run.state !== 'running') {
    return;
  }
  entry.run.askedFolder = asked;
  emit(entry);
}

/** Resolves with the last run of a task once it is done, failed or stopped. Rejects with NoRunError when the task has no run. */
export function whenEnded(projectId: string, taskId: string): Promise<Run> {
  const entry = runsByProject.get(projectId)?.get(taskId);
  if (!entry) {
    return Promise.reject(new NoRunError(taskId));
  }
  return entry.ended;
}

/** Reads the messages of one run until its result. It never rejects. */
async function consumeRun(
  entry: RunEntry,
  messages: AsyncIterable<SDKMessage>,
  check: RunCheck | undefined,
  onDone: ((run: Run) => void) | undefined,
): Promise<void> {
  const { run } = entry;

  try {
    for await (const message of messages) {
      // A stopped run keeps its state: the messages that come after the stop are dropped.
      if (run.state !== 'running') {
        return;
      }

      let changed = false;
      if (
        'session_id' in message &&
        typeof message.session_id === 'string' &&
        message.session_id !== run.sessionId
      ) {
        run.sessionId = message.session_id;
        changed = true;
      }

      const step = stepOf(message);
      if (step !== null && step !== run.step) {
        run.step = step;
        changed = true;
      }

      if (message.type === 'result') {
        const done = await finishRun(entry, message, check);
        if (done) {
          onDone?.({ ...run });
        }
        emit(entry);
        return;
      }

      if (changed) {
        emit(entry);
      }
    }
  } catch (error) {
    // The SDK throws after an error result: the first final state stays.
    if (run.state === 'running') {
      failRun(entry, error);
      emit(entry);
    }
    return;
  }

  if (run.state === 'running') {
    run.state = 'failed';
    run.error = 'The agent ended without a result';
    emit(entry);
  }
}

/** Sets the final state of a run from its result message and its check. Resolves to true when the run is done. */
async function finishRun(
  entry: RunEntry,
  message: Extract<SDKMessage, { type: 'result' }>,
  check: RunCheck | undefined,
): Promise<boolean> {
  const { run } = entry;

  if (message.subtype !== 'success' || message.is_error) {
    const text = message.subtype === 'success' ? message.result : message.errors.join('\n');
    run.state = 'failed';
    run.error = text || message.subtype;
    return false;
  }

  let problem: string | null = null;
  if (check) {
    try {
      problem = await check();
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
  }

  // The run may have been stopped while the check ran.
  if (run.state !== 'running') {
    return false;
  }
  run.state = problem === null ? 'done' : 'failed';
  run.error = problem === null ? null : withAgentReply(problem, message.result);
  return problem === null;
}

/** The error of a run its check failed, followed by the agent's last message, which often says why it stopped. */
function withAgentReply(problem: string, reply: string): string {
  const text = reply.trim();
  if (text === '') {
    return problem;
  }
  return `${problem}. The agent said:\n\n${text}`;
}

/** Marks a run stopped, sends its event, then aborts its query. */
function stopEntry(entry: RunEntry): void {
  entry.run.state = 'stopped';
  emit(entry);
  // The SDK closes the agent process: SIGTERM after 2 s if it is still alive, then SIGKILL 5 s later.
  entry.controller.abort();
}

/** Fails a run because the app quits, sends its event, then aborts its query. */
function quitEntry(entry: RunEntry): void {
  entry.run.state = 'failed';
  entry.run.error = endedByAppError('The app quit while the agent was running', entry.run.step);
  emit(entry);
  entry.controller.abort();
}

/** Ends a run on a thrown error: stopped after an abort, failed otherwise. */
function failRun(entry: RunEntry, error: unknown): void {
  if (entry.controller.signal.aborted) {
    entry.run.state = 'stopped';
    return;
  }
  entry.run.state = 'failed';
  entry.run.error = error instanceof Error ? error.message : String(error);
}

/** Saves a run and tells the listener about it. A run that left running resolves its `ended` promise and logs its end once. */
function emit(entry: RunEntry): void {
  // A request of an agent that ended can no longer be answered.
  if (entry.run.state !== 'running') {
    entry.run.askedFolder = null;
  }
  saveRun(entry.run);
  notifyRunChanged({ ...entry.run });
  if (entry.run.state === 'running') {
    return;
  }

  entry.resolveEnded({ ...entry.run });
  if (!entry.endLogged) {
    entry.endLogged = true;
    // The stop of the user is logged by its own action.
    if (entry.run.state !== 'stopped') {
      logRunEnded(entry.run, entry.cause);
    }
  }
}
