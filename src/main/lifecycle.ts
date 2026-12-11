import { pendingBranch, taskReadiness, type Refusal } from '../shared/readiness';
import type { Project, Run, RunKind, TaskChanges, TaskMerge, WorkLogCause } from '../shared/types';
import { isDone } from '../shared/types';
import { TaskStatus } from '../shared/types';
import { getTask, listTasks, setTaskStatus } from './backlog';
import { taskChats } from './chat';
import { researchOptions, researchPrompt, workOptions, workPrompt } from './claude';
import { findMerge, lastMerge, saveMerge, saveResearch } from './db';
import { askTools } from './askTools';
import { taskModel } from './settings';
import { getRun, markMerged, reserveTask, restoreRun, startRun } from './runs';
import { createTaskBranches } from './taskBranches';
import { loggedTaskEvent } from './worklog';
import * as git from './worktree';
import type { Worktree } from './worktree';

async function setDone(project: Project, taskId: string): Promise<void> {
  await setTaskStatus(project.path, taskId, TaskStatus.DONE);
}

async function doneTaskIds(project: Project): Promise<Set<string>> {
  const tasks = await listTasks(project);
  return new Set(tasks.filter((task) => isDone(task.status)).map((task) => task.id));
}

/** Saves a merge and clears the branch of the task's last run. */
function recordMerge(project: Project, merge: TaskMerge): void {
  saveMerge(project.id, merge);
  markMerged(project.id, merge.taskId);
}

/** The branches of every task, on real git and the project's backlog. */
const taskBranches = createTaskBranches({
  git,
  status: { setDone, doneTaskIds },
  recordMerge,
});

/** Thrown when a lifecycle rule refuses a run or a merge. The message is safe to show to the user. */
export class RunRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RunRefusedError';
  }
}

/** One kind of step of a sequence. `start` starts the run on a task and resolves with it, or with null to skip the task. `finish` runs after a done run. A throw from either fails the sequence. */
export type SequenceStep = {
  start: (project: Project, taskId: string) => Promise<Run | null>;
  finish?: (project: Project, run: Run) => Promise<void>;
};

function refuseUnless(refusal: Refusal | null, action: string): void {
  if (refusal !== null) {
    throw new RunRefusedError(`Cannot ${action} ${refusal.taskId}. ${refusal.message}`);
  }
}

/** Starts a research run on a task and logs it with its cause. A done research run leaves a new, non-empty plan in the task, and its session is saved for the chat. */
export function researchTask(project: Project, taskId: string, cause: WorkLogCause): Promise<Run> {
  const event = { kind: 'research' as const, taskId, cause };
  return loggedTaskEvent(project.id, event, () => startResearch(project, taskId, cause), noCommit);
}

async function startResearch(project: Project, taskId: string, cause: WorkLogCause): Promise<Run> {
  const task = await getTask(project, taskId);
  const run = getRun(project.id, task.id);
  const readiness = taskReadiness(task, run, taskChats(project.id, task.id));
  refuseUnless(readiness.research, 'research');

  const model = taskModel(project.id, task.id, 'research');

  async function checkNewPlan(): Promise<string | null> {
    const after = await getTask(project, task.id);
    const plan = after.implementationPlan?.trim() ?? '';
    if (plan === '' || plan === (task.implementationPlan?.trim() ?? '')) {
      return 'The agent ended without writing a new plan';
    }
    return null;
  }

  function saveSession(run: Run): void {
    if (run.sessionId !== null) {
      saveResearch(project.id, task.id, run.sessionId, model ?? 'the default model');
    }
  }

  // Stopping the run also cancels an ask waiting for the user.
  const controller = new AbortController();
  const asks = askTools(project.id, { kind: 'run', taskId: task.id }, controller.signal);

  return startRun({
    projectId: project.id,
    taskId: task.id,
    kind: 'research',
    cause,
    prompt: researchPrompt(task.id),
    options: { ...researchOptions(project.path, model, asks), abortController: controller },
    check: checkNewPlan,
    onDone: saveSession,
  });
}

/** Starts a work run on a task in its git worktree and logs it with its cause. A done work run leaves a clean worktree and a final summary, with the task still In Progress: Merge sets it Done. Throws RunRefusedError when the task's readiness refuses Start, and WorktreeError when git cannot prepare the worktree. Unfinished dependencies do not refuse it. */
export function workOnTask(project: Project, taskId: string, cause: WorkLogCause): Promise<Run> {
  const event = { kind: 'start' as const, taskId, cause };
  return loggedTaskEvent(project.id, event, () => startWork(project, taskId, cause), noCommit);
}

async function startWork(project: Project, taskId: string, cause: WorkLogCause): Promise<Run> {
  const task = await getTask(project, taskId);
  const run = getRun(project.id, task.id);
  const readiness = taskReadiness(task, run, taskChats(project.id, task.id));
  refuseUnless(readiness.start, 'start');

  // Reserved before git, so a double click or a chat message cannot start while the worktree is prepared.
  const release = reserveTask(project.id, task.id);
  let worktree: Worktree;
  try {
    worktree = await taskBranches.create(project, task);
  } finally {
    release();
  }
  const { path: worktreeFolder, branch } = worktree;

  async function checkFinished(): Promise<string | null> {
    const uncommitted = await taskBranches.uncommitted(project, task.id);
    if (uncommitted !== null) {
      return uncommitted;
    }
    // Only checks that a summary exists: a summary from an earlier attempt that the agent keeps is still valid.
    const after = await getTask(project, task.id);
    if ((after.finalSummary?.trim() ?? '') === '') {
      return 'The agent ended without writing a final summary';
    }
    return null;
  }

  const prompt = workPrompt({
    taskId: task.id,
    branch,
    worktree: worktreeFolder,
    root: project.path,
  });
  const model = taskModel(project.id, task.id, 'work');

  // Stopping the run also cancels an ask waiting for the user.
  const controller = new AbortController();
  const asks = askTools(project.id, { kind: 'run', taskId: task.id }, controller.signal);

  return startRun({
    projectId: project.id,
    taskId: task.id,
    kind: 'work',
    cause,
    prompt,
    options: {
      ...workOptions(project.path, worktree.path, model, asks),
      abortController: controller,
    },
    check: checkFinished,
    branch,
  });
}

/** Merges the branch of the done work run of a task into its milestone branch, or the project's current branch without a milestone, sets the task Done, removes its worktree and branch, logs the merge with its cause and commit, and resolves with the branch. Throws RunRefusedError when the task's readiness refuses Merge, and WorktreeError when git cannot merge. */
export async function mergeTask(
  project: Project,
  taskId: string,
  cause: WorkLogCause,
  expectedBranch?: string,
): Promise<string> {
  async function merge(): Promise<TaskMerge> {
    await restoreRuns(project);
    const task = await getTask(project, taskId);
    const run = getRun(project.id, task.id);
    const readiness = taskReadiness(task, run, taskChats(project.id, task.id));
    refuseUnless(readiness.merge, 'merge');

    const branch = pendingBranch(run);
    if (branch === null || (expectedBranch !== undefined && branch !== expectedBranch)) {
      throw new RunRefusedError(`The pending branch of ${task.id} changed before merge.`);
    }
    return taskBranches.merge(project, task, branch);
  }

  const event = { kind: 'merge' as const, taskId, cause };
  const merged = await loggedTaskEvent(project.id, event, merge, mergeCommit);
  return merged.branch;
}

/** The commit a research or work run logs: none. */
function noCommit(): null {
  return null;
}

function mergeCommit(merge: TaskMerge): string {
  return merge.commit;
}

/** The commits and diff of a task. With a merge commit, what that recorded merge brought. Without, the pending changes when present, otherwise what the task's last merge brought. Throws RunRefusedError when there is none, or the commit is not a merge of the task, and WorktreeError when the merge commit is no longer in the repository. */
export async function taskChanges(
  project: Project,
  taskId: string,
  mergeCommit: string | null,
): Promise<TaskChanges> {
  await restoreRuns(project);
  const task = await getTask(project, taskId);

  if (mergeCommit !== null) {
    const merge = findMerge(project.id, task.id, mergeCommit);
    if (merge === null) {
      throw new RunRefusedError(`${mergeCommit} is not a recorded merge of ${task.id}.`);
    }
    return taskBranches.mergedChanges(project, merge);
  }

  const branch = pendingBranch(getRun(project.id, task.id));
  if (branch !== null) {
    return taskBranches.pendingChanges(project, task, branch);
  }

  const merge = lastMerge(project.id, task.id);
  if (merge === null) {
    throw new RunRefusedError(`${task.id} has no changes to show: the app never merged it.`);
  }
  return taskBranches.mergedChanges(project, merge);
}

/** Adds a done work run for each task worktree on disk whose task is Done and that has no run in memory, so Merge survives an app restart. */
export async function restoreRuns(project: Project): Promise<void> {
  for (const { taskId, branch } of await taskBranches.doneBranches(project)) {
    restoreRun(project.id, taskId, branch);
  }
}

/** The steps of each kind of sequence. Both skip a Done task. A work sequence merges each done run, including one it did not start, so the next task's worktree starts from its code. */
export const sequenceSteps: Record<RunKind, SequenceStep> = {
  research: {
    start: startResearchStep,
  },
  work: {
    start: startWorkStep,
    finish: finishWorkStep,
  },
};

async function startResearchStep(project: Project, taskId: string): Promise<Run | null> {
  const task = await getTask(project, taskId);
  return isDone(task.status) ? null : researchTask(project, task.id, 'sequence');
}

async function startWorkStep(project: Project, taskId: string): Promise<Run | null> {
  await restoreRuns(project);

  const task = await getTask(project, taskId);
  if (isDone(task.status)) {
    return null;
  }

  // A done run that is not merged yet goes straight to finishWorkStep, which merges it.
  const run = getRun(project.id, task.id);
  if (pendingBranch(run) !== null) {
    return run;
  }

  return workOnTask(project, task.id, 'sequence');
}

async function finishWorkStep(project: Project, run: Run): Promise<void> {
  if (run.branch !== null) {
    await mergeTask(project, run.taskId, 'sequence', run.branch);
  }
}
