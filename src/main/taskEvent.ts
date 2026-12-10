import type { WorkLogCause, WorkLogEntry } from '../shared/types';

/** An event of a task that lifecycle.ts writes in the work log itself, whoever caused it. */
export type TaskEvent = {
  kind: 'research' | 'start' | 'merge';
  taskId: string;
  cause: WorkLogCause;
};

/** How a task event ended: with the merge commit it made, if any, or with its error. */
export type TaskEventOutcome = { commit: string | null } | { error: string };

/** An entry of the work log before it is saved: everything but its id, project and time. */
export type WorkLogRecord = Omit<WorkLogEntry, 'id' | 'projectId' | 'at'>;

/** What each task event says in the work log. */
const DETAILS: Record<TaskEvent['kind'], string> = {
  research: 'Started research',
  start: 'Started work',
  merge: 'Merged the task branch',
};

/** The work log entry of a task event. A failed event keeps its error and no commit. */
export function taskEventRecord(event: TaskEvent, outcome: TaskEventOutcome): WorkLogRecord {
  const failed = 'error' in outcome;

  return {
    action: event.kind,
    taskId: event.taskId,
    milestoneId: null,
    detail: DETAILS[event.kind],
    error: failed ? outcome.error : null,
    cause: event.cause,
    commit: failed ? null : outcome.commit,
  };
}
