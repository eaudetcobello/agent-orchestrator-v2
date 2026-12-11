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

/** The actions on a task that readiness decides. */
export type TaskAction = 'research' | 'review' | 'start' | 'merge';

/** For each action, null when it is allowed now, otherwise why it is refused, as a sentence the user reads. */
export type Readiness = Record<TaskAction, string | null>;

const RUNNING = 'An agent is running on the task.';

/**
 * Which actions a task allows, from the task and its last run. The main process refuses with it and the renderer disables
 * buttons with it. Dependencies never count: they only order sequences. A chat answering on the task is checked by the main process only.
 */
export function taskReadiness(task: BacklogTask, run: Run | null | undefined): Readiness {
  const running = run?.state === 'running';
  const unmergedBranch =
    run?.kind === 'work' && run.state === 'done' && run.branch !== null ? run.branch : null;

  return {
    research: running ? RUNNING : researchRefusal(unmergedBranch),
    review: running ? RUNNING : planRefusal(task),
    start: running ? RUNNING : (planRefusal(task) ?? approvalRefusal(task)),
    merge: unmergedBranch === null ? 'The task has no done work run to merge.' : null,
  };
}

// A research run replaces the task's last run, which would drop the Merge of an unmerged work run.
function researchRefusal(unmergedBranch: string | null): string | null {
  return unmergedBranch === null ? null : `Merge ${unmergedBranch} before researching again.`;
}

function planRefusal(task: BacklogTask): string | null {
  return task.hasPlan ? null : 'The task has no plan. Research it first.';
}

function approvalRefusal(task: BacklogTask): string | null {
  return task.planApproved ? null : 'The plan is not approved. Review it first.';
}
