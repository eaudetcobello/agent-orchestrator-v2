import { taskReadiness } from '../shared/readiness';
import type { Project, Run, RunKind, TaskChanges, TaskMerge, WorkLogCause } from '../shared/types';
import { isDone } from '../shared/types';
import type { BacklogTask } from '../shared/types';
import { TaskStatus } from '../shared/types';
import { milestoneBranch } from '../shared/branches';
import { getTask, listTasks, setTaskStatus } from './backlog';
import { isAnswering } from './chat';
import { researchOptions, researchPrompt, workOptions, workPrompt } from './claude';
import { findMerge, lastMerge, saveMerge, saveResearch } from './db';
import { taskModel } from './settings';
import { getRun, markMerged, reserveTask, restoreRun, startRun } from './runs';
import { loggedTaskEvent } from './worklog';
import {
  branchChanges,
  checkoutOf,
  currentBranch,
  ensureBranch,
  ensureWorktree,
  hasCommit,
  isClean,
  listWorktrees,
  mergeWorktree,
  removeWorktree,
  worktreePath,
} from './worktree';
import type { Worktree } from './worktree';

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

/** Throws RunRefusedError with a refusal from the task's readiness, and does nothing when the action is allowed. */
function refuseUnless(refusal: string | null, action: string, taskId: string): void {
  if (refusal !== null) {
    throw new RunRefusedError(`Cannot ${action} ${taskId}. ${refusal}`);
  }
}

/** Refuses a run while the plan chat of the task answers, since both use the task's session. */
function refuseWhileAnswering(project: Project, taskId: string): void {
  if (isAnswering(project.id, { kind: 'plan', id: taskId })) {
    throw new RunRefusedError(`Task ${taskId} is answering a chat message`);
  }
}

/** Refuses a work run or a merge while the changes chat of the task answers, since it may edit and commit in the task worktree. */
function refuseWhileEditing(project: Project, taskId: string): void {
  if (isAnswering(project.id, { kind: 'changes', id: taskId })) {
    throw new RunRefusedError(`The changes chat of ${taskId} is answering a message`);
  }
}

/** Starts a research run on a task and logs it with its cause. A done research run leaves a new, non-empty plan in the task, and its session is saved for the chat. */
export function researchTask(project: Project, taskId: string, cause: WorkLogCause): Promise<Run> {
  const event = { kind: 'research' as const, taskId, cause };
  return loggedTaskEvent(project.id, event, () => startResearch(project, taskId, cause), noCommit);
}

async function startResearch(project: Project, taskId: string, cause: WorkLogCause): Promise<Run> {
  const task = await getTask(project, taskId);
  refuseUnless(taskReadiness(task, getRun(project.id, task.id)).research, 'research', task.id);
  refuseWhileAnswering(project, task.id);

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

  return startRun({
    projectId: project.id,
    taskId: task.id,
    kind: 'research',
    cause,
    prompt: researchPrompt(task.id),
    options: researchOptions(project.path, model),
    check: checkNewPlan,
    onDone: saveSession,
  });
}

/** Starts a work run on a task in its git worktree and logs it with its cause. A done work run leaves a clean worktree and a new final summary, with the task still In Progress: Merge sets it Done. Throws RunRefusedError when the task's readiness refuses Start, and WorktreeError when git cannot prepare the worktree. Unfinished dependencies do not refuse it. */
export function workOnTask(project: Project, taskId: string, cause: WorkLogCause): Promise<Run> {
  const event = { kind: 'start' as const, taskId, cause };
  return loggedTaskEvent(project.id, event, () => startWork(project, taskId, cause), noCommit);
}

async function startWork(project: Project, taskId: string, cause: WorkLogCause): Promise<Run> {
  const task = await getTask(project, taskId);
  refuseUnless(taskReadiness(task, getRun(project.id, task.id)).start, 'start', task.id);
  refuseWhileAnswering(project, task.id);
  refuseWhileEditing(project, task.id);
  // Reserved before git, so a double click or a chat message cannot start while the worktree is prepared.
  const release = reserveTask(project.id, task.id);
  let worktree: Worktree;
  try {
    worktree = await ensureWorktree(
      project.path,
      task.id,
      task.title,
      await worktreeBase(project, task),
    );
  } finally {
    release();
  }
  const { path: worktreeFolder, branch } = worktree;

  async function checkFinished(): Promise<string | null> {
    if (!(await isClean(worktreeFolder))) {
      return `The agent left uncommitted changes in ${worktreeFolder}`;
    }
    const after = await getTask(project, task.id);
    const summary = after.finalSummary?.trim() ?? '';
    if (summary === '' || summary === (task.finalSummary?.trim() ?? '')) {
      return 'The agent ended without writing a new final summary';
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

  return startRun({
    projectId: project.id,
    taskId: task.id,
    kind: 'work',
    cause,
    prompt,
    options: workOptions(project.path, worktree.path, model),
    check: checkFinished,
    branch,
  });
}

/** The branch a new task worktree starts from: the task's milestone branch, created from the project's current branch when it does not exist, otherwise the project's `HEAD`. */
async function worktreeBase(project: Project, task: BacklogTask): Promise<string> {
  if (task.milestone === null) {
    return 'HEAD';
  }

  const branch = milestoneBranch(task.milestone);
  await ensureBranch(project.path, branch);
  return branch;
}

/** The branch Merge merges a task into: its milestone branch, otherwise the project's current branch (`HEAD` when detached). */
async function mergeTarget(project: Project, task: BacklogTask): Promise<string> {
  if (task.milestone !== null) {
    return milestoneBranch(task.milestone);
  }
  return (await currentBranch(project.path)) ?? 'HEAD';
}

/** Merges the branch of the done work run of a task into its milestone branch, or the project's current branch without a milestone, sets the task Done, removes its worktree and branch, logs the merge with its cause and commit, and resolves with the branch. Throws RunRefusedError when the task's readiness refuses Merge, and WorktreeError when git cannot merge. */
export async function mergeTask(
  project: Project,
  taskId: string,
  cause: WorkLogCause,
): Promise<string> {
  async function merge(): Promise<TaskMerge> {
    const branch = await mergeableBranch(project, taskId);
    return mergeBranch(project, taskId, branch);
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

/** The commits and diff of a task. With a merge commit, what that recorded merge brought. Without, what Merge would bring when it is allowed, otherwise what the task's last merge brought. Throws RunRefusedError when there is none, or the commit is not a merge of the task. */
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
    return mergedChanges(project, merge);
  }

  const run = getRun(project.id, task.id);
  if (taskReadiness(task, run).merge === null && run?.branch) {
    const target = await mergeTarget(project, task);
    // A milestone branch not created yet would start from HEAD.
    const base = (await hasCommit(project.path, target)) ? target : 'HEAD';
    const { commits, diff } = await branchChanges(project.path, base, run.branch);
    return { taskId: task.id, branch: run.branch, target, merge: null, commits, diff };
  }

  const merge = lastMerge(project.id, task.id);
  if (merge === null) {
    throw new RunRefusedError(`${task.id} has no changes to show: the app never merged it.`);
  }
  return mergedChanges(project, merge);
}

/** What a recorded merge brought: the changes of its second parent since it split from the first. */
async function mergedChanges(project: Project, merge: TaskMerge): Promise<TaskChanges> {
  const taskId = merge.taskId;
  if (!(await hasCommit(project.path, merge.commit))) {
    throw new RunRefusedError(
      `The merge commit ${merge.commit.slice(0, 10)} of ${taskId} is no longer in the repository.`,
    );
  }

  const { commits, diff } = await branchChanges(
    project.path,
    `${merge.commit}^1`,
    `${merge.commit}^2`,
  );
  return { taskId, branch: merge.branch, target: null, merge, commits, diff };
}

/** The branch of the done work run of a task. Throws RunRefusedError when the task's readiness refuses Merge. */
async function mergeableBranch(project: Project, taskId: string): Promise<string> {
  await restoreRuns(project);

  const task = await getTask(project, taskId);
  const run = getRun(project.id, task.id);
  refuseUnless(taskReadiness(task, run).merge, 'merge', task.id);
  refuseWhileEditing(project, task.id);
  const branch = run?.branch ?? null;
  if (branch === null) {
    throw new Error(`Readiness allowed merging ${task.id} without a branch`);
  }

  return branch;
}

/** Adds a done work run for each task worktree on disk whose task is Done and that has no run in memory, so Merge survives an app restart. */
export async function restoreRuns(project: Project): Promise<void> {
  const statuses = await taskStatuses(project);
  for (const { taskId, branch } of await listWorktrees(project.path)) {
    if (isDone(statuses.get(taskId))) {
      restoreRun(project.id, taskId, branch);
    }
  }
}

/** The steps of each kind of sequence. Both skip a Done task. A work sequence merges each done run, so the next task's worktree starts from its code. */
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
  const task = await getTask(project, taskId);
  return isDone(task.status) ? null : workOnTask(project, task.id, 'sequence');
}

async function finishWorkStep(project: Project, run: Run): Promise<void> {
  const branch = run.branch;
  if (branch === null) {
    return;
  }

  const event = { kind: 'merge' as const, taskId: run.taskId, cause: 'sequence' as const };
  await loggedTaskEvent(
    project.id,
    event,
    () => mergeBranch(project, run.taskId, branch),
    mergeCommit,
  );
}

/** Project id to the last merge of that project, so two merges never run git in the same checkout at once. */
const mergeQueues = new Map<string, Promise<void>>();

/** Merges a task branch after the merges already queued in its project, and resolves with the recorded merge. */
function mergeBranch(project: Project, taskId: string, branch: string): Promise<TaskMerge> {
  const previous = mergeQueues.get(project.id) ?? Promise.resolve();
  const merge = previous.then(() => mergeAndClean(project, taskId, branch));
  // A failed merge does not block the next one.
  mergeQueues.set(
    project.id,
    merge.then(
      () => {},
      () => {},
    ),
  );
  return merge;
}

/** Merges a task branch into its merge target with a commit that names the task, records the merge, sets the task Done, then removes its worktree and branch, and resolves with the merge. A status or cleanup failure is logged: the merge is done. */
async function mergeAndClean(project: Project, taskId: string, branch: string): Promise<TaskMerge> {
  const folder = worktreePath(project.path, taskId);
  const task = await getTask(project, taskId);
  const message = `Merge ${task.id}: ${task.title}`;

  // Without a milestone the target is the root's own branch, so the merge runs in the root.
  const target = await mergeTarget(project, task);
  const into = task.milestone === null ? project.path : await checkoutOf(project.path, target);
  const commit = await mergeWorktree(into, folder, branch, message);
  const merge = { taskId: task.id, branch, commit, mergedAt: new Date().toISOString() };
  saveMerge(project.id, merge);
  markMerged(project.id, taskId);

  try {
    await setTaskStatus(project.path, task.id, TaskStatus.DONE);
  } catch (error) {
    console.warn(`Merged ${branch}, but cannot set ${task.id} Done:`, error);
  }

  try {
    await removeWorktree(project.path, folder, branch);
  } catch (error) {
    console.warn(`Merged ${branch}, but cannot remove its worktree:`, error);
  }
  return merge;
}

async function taskStatuses(project: Project): Promise<Map<string, string>> {
  const tasks = await listTasks(project);
  return new Map(tasks.map((task) => [task.id, task.status]));
}
