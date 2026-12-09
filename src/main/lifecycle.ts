import type { Project, Run, RunKind } from '../shared/types';
import { isDone } from '../shared/types';
import { getTask, listTasks } from './backlog';
import type { BacklogTaskDetail } from './backlog';
import { isAnswering } from './chat';
import { researchOptions, researchPrompt, workOptions, workPrompt } from './claude';
import { getModels, saveResearch } from './db';
import { isRunning, listRuns, markMerged, RunConflictError, restoreRun, startRun } from './runs';
import { ensureWorktree, isClean, listWorktrees, mergeWorktree, worktreePath } from './worktree';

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

/** Refuses a run while the chat agent of the task answers, since both use the task's session. */
function refuseWhileAnswering(project: Project, taskId: string): void {
  if (isAnswering(project.id, taskId)) {
    throw new RunRefusedError(`Task ${taskId} is answering a chat message`);
  }
}

/** Starts a research run on a task. A done research run leaves a new, non-empty plan in the task, and its session is saved for the chat. */
export async function researchTask(project: Project, taskId: string): Promise<Run> {
  const task = await getTask(project.path, taskId);
  refuseWhileAnswering(project, task.id);
  const model = getModels(project.id, task.id).research;

  async function checkNewPlan(): Promise<string | null> {
    const after = await getTask(project.path, task.id);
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
    prompt: researchPrompt(task.id),
    options: researchOptions(project.path, model),
    check: checkNewPlan,
    onDone: saveSession,
  });
}

/** Starts a work run on a task in its git worktree. A done work run leaves a clean worktree and the task Done. Throws RunRefusedError when the task has no plan or a dependency that is not Done, and WorktreeError when git cannot prepare the worktree. */
export async function workOnTask(project: Project, taskId: string): Promise<Run> {
  const task = await getTask(project.path, taskId);
  if (!task.hasPlan) {
    throw new RunRefusedError(`Task ${task.id} has no plan`);
  }

  const blocking = await firstUnfinishedDependency(project, task);
  if (blocking !== null) {
    throw new RunRefusedError(`Task ${task.id} depends on ${blocking}, which is not Done`);
  }

  refuseWhileAnswering(project, task.id);
  // Checked before git, so a double click does not prepare the worktree twice.
  if (isRunning(project.id, task.id)) {
    throw new RunConflictError(task.id);
  }

  const worktree = await ensureWorktree(project.path, task.id, task.title);

  async function checkFinished(): Promise<string | null> {
    if (!(await isClean(worktree.path))) {
      return `The agent left uncommitted changes in ${worktree.path}`;
    }
    const after = await getTask(project.path, task.id);
    return isDone(after.status) ? null : 'The agent ended without setting the task Done';
  }

  const prompt = workPrompt({
    taskId: task.id,
    branch: worktree.branch,
    worktree: worktree.path,
    root: project.path,
  });
  const model = getModels(project.id, task.id).work;

  return startRun({
    projectId: project.id,
    taskId: task.id,
    kind: 'work',
    prompt,
    options: workOptions(project.path, worktree.path, model),
    check: checkFinished,
    branch: worktree.branch,
  });
}

/** Merges the branch of the done work run of a task into the project's current branch, removes its worktree and branch, and resolves with the branch. Throws RunRefusedError when the task has no done work run, and WorktreeError when git cannot merge. */
export async function mergeTask(project: Project, taskId: string): Promise<string> {
  await restoreRuns(project);

  const run = listRuns(project.id).find((candidate) => candidate.taskId === taskId);
  if (!run || run.kind !== 'work' || run.state !== 'done' || run.branch === null) {
    throw new RunRefusedError(`Task ${taskId} has no done work run to merge`);
  }

  await mergeBranch(project, taskId, run.branch);
  return run.branch;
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
  const task = await getTask(project.path, taskId);
  return isDone(task.status) ? null : researchTask(project, task.id);
}

async function startWorkStep(project: Project, taskId: string): Promise<Run | null> {
  const task = await getTask(project.path, taskId);
  return isDone(task.status) ? null : workOnTask(project, task.id);
}

async function finishWorkStep(project: Project, run: Run): Promise<void> {
  if (run.branch !== null) {
    await mergeBranch(project, run.taskId, run.branch);
  }
}

async function mergeBranch(project: Project, taskId: string, branch: string): Promise<void> {
  await mergeWorktree(project.path, worktreePath(project.path, taskId), branch);
  markMerged(project.id, taskId);
}

/** The first dependency of a task that is not Done. A dependency with no task counts as not Done. */
async function firstUnfinishedDependency(
  project: Project,
  task: BacklogTaskDetail,
): Promise<string | null> {
  const statuses = await taskStatuses(project);
  const blocking = task.dependencies.find((dependency) => !isDone(statuses.get(dependency)));
  return blocking ?? null;
}

async function taskStatuses(project: Project): Promise<Map<string, string>> {
  const tasks = await listTasks(project.path);
  return new Map(tasks.map((task) => [task.id, task.status]));
}
