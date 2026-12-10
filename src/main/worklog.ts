import type { Run, WorkLogAction, WorkLogCause, WorkLogEntry } from '../shared/types';
import { findProject, runEndedDetail, saveWorkLogEntry } from './db';
import { taskEventRecord } from './taskEvent';
import type { TaskEvent, WorkLogRecord } from './taskEvent';

/** What an action of the user writes in the work log, apart from its time and result. */
export type WorkLogFields = {
  action: WorkLogAction;
  taskId: string | null;
  /** The milestone of a milestone chat message. Left out for any other action. */
  milestoneId?: string | null;
  detail: string;
};

let notifyWorkLogEntry: (entry: WorkLogEntry) => void = () => {};

/** Sets the function told about each new entry of the work log. */
export function onWorkLogEntry(listener: (entry: WorkLogEntry) => void): void {
  notifyWorkLogEntry = listener;
}

/** Runs an action of the user, then records it in the project's work log with its error, if any. The result or the error passes through. */
export async function logged<T>(
  projectId: string,
  fields: WorkLogFields,
  perform: () => T | Promise<T>,
): Promise<T> {
  function userRecord(error: string | null): WorkLogRecord {
    return {
      action: fields.action,
      taskId: fields.taskId,
      milestoneId: fields.milestoneId ?? null,
      detail: fields.detail,
      error,
      cause: 'user',
      commit: null,
    };
  }

  try {
    const result = await perform();
    record(projectId, userRecord(null));
    return result;
  } catch (error) {
    record(projectId, userRecord(errorText(error)));
    throw error;
  }
}

/** Runs a task event, then records it in the project's work log with its cause and its merge commit or error. The result or the error passes through. */
export async function loggedTaskEvent<T>(
  projectId: string,
  event: TaskEvent,
  perform: () => Promise<T>,
  commitOf: (result: T) => string | null,
): Promise<T> {
  try {
    const result = await perform();
    record(projectId, taskEventRecord(event, { commit: commitOf(result) }));
    return result;
  } catch (error) {
    record(projectId, taskEventRecord(event, { error: errorText(error) }));
    throw error;
  }
}

/** Records the end of a run in its project's work log, with its error and the cause of its start. */
export function logRunEnded(run: Run, cause: WorkLogCause): void {
  record(run.projectId, {
    action: 'runEnded',
    taskId: run.taskId,
    milestoneId: null,
    detail: runEndedDetail(run),
    error: run.error,
    cause,
    commit: null,
  });
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function record(projectId: string, fields: WorkLogRecord): void {
  // An unknown project has no log to write to.
  if (findProject(projectId) === null) {
    return;
  }

  const entry = saveWorkLogEntry({ ...fields, projectId, at: new Date().toISOString() });
  notifyWorkLogEntry(entry);
}
