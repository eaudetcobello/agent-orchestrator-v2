import { isDone, type BacklogTask, type Run } from './types';

/** Resolve the open task's direct prerequisites across the whole project, in declared order. */
export function unfinishedPrerequisites(tasks: BacklogTask[], taskId: string): BacklogTask[] {
  const task = tasks.find((candidate) => candidate.id === taskId);
  if (!task || task.dependencies.length === 0) {
    return [];
  }

  const byId = new Map(tasks.map((task) => [task.id.toUpperCase(), task]));
  const unfinished: BacklogTask[] = [];

  for (const id of task.dependencies) {
    const prerequisite = byId.get(id.toUpperCase());
    if (prerequisite && prerequisite !== task && !isDone(prerequisite.status)) {
      unfinished.push(prerequisite);
    }
  }

  return unfinished;
}

/** Only these chats share a session or worktree with a run. */
export type TaskChats = { plan?: boolean; changes?: boolean };

const messages = {
  running: 'The current run must finish or stop first.',
  noPlan: 'Use Research to create a plan before review.',
  approval: 'Approve the plan before starting work.',
  planChat: 'Wait for the plan chat to finish.',
  changesChat: 'Wait for the changes chat to finish.',
  unmerged: 'Merge before researching again.',
  noBranch: 'There is no completed work to merge.',
};

export type Refusal = {
  reason: keyof typeof messages;
  taskId: string;
  message: string;
};

export type TaskAction = 'research' | 'review' | 'start' | 'merge';
export type Readiness = Record<TaskAction, Refusal | null>;

/** Changes stay readable even when a chat temporarily prevents merging them. */
export function pendingBranch(run: Run | null | undefined): string | null {
  return run?.kind === 'work' && run.state === 'done' ? run.branch : null;
}

/** Null means allowed. Dependencies only order sequences, never individual actions. */
export function taskReadiness(
  task: BacklogTask,
  run: Run | null | undefined,
  chats: TaskChats = {},
): Readiness {
  function refuse(reason: Refusal['reason']): Refusal {
    return { reason, taskId: task.id, message: messages[reason] };
  }

  const running = run?.state === 'running' ? refuse('running') : null;
  const missingPlan = task.hasPlan ? null : refuse('noPlan');
  const approval = task.planApproved ? null : refuse('approval');
  const planChat = chats.plan ? refuse('planChat') : null;
  const changesChat = chats.changes ? refuse('changesChat') : null;
  const unmerged = pendingBranch(run) !== null;

  return {
    // Research replaces the last run and would lose its pending branch.
    research: running ?? (unmerged ? refuse('unmerged') : planChat),
    review: running ?? missingPlan,
    start: running ?? planChat ?? changesChat ?? missingPlan ?? approval,
    merge: unmerged ? changesChat : refuse('noBranch'),
  };
}

export type PrimaryAction = 'research' | 'answer' | 'review' | 'start' | 'stop' | 'changes';

/** The one action a task node offers for the task's current state, null once the task is Done. */
export function primaryAction(
  task: BacklogTask,
  run: Run | null | undefined,
): PrimaryAction | null {
  if (run?.state === 'running') {
    return run.ask ? 'answer' : 'stop';
  }

  if (pendingBranch(run) !== null) {
    return 'changes';
  }

  if (isDone(task.status)) {
    return null;
  }

  if (!task.hasPlan) {
    return 'research';
  }

  return task.planApproved ? 'start' : 'review';
}
