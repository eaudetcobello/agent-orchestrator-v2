import type { WorkLogAction, WorkLogEntry } from '../shared/types';
import { findProject, saveWorkLogEntry } from './db';

/** What an action writes in the work log, apart from its time and result. */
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
  try {
    const result = await perform();
    record(projectId, fields, null);
    return result;
  } catch (error) {
    record(projectId, fields, error instanceof Error ? error.message : String(error));
    throw error;
  }
}

function record(projectId: string, fields: WorkLogFields, error: string | null): void {
  // An unknown project has no log to write to.
  if (findProject(projectId) === null) {
    return;
  }

  const entry = saveWorkLogEntry({
    projectId,
    at: new Date().toISOString(),
    action: fields.action,
    taskId: fields.taskId,
    milestoneId: fields.milestoneId ?? null,
    detail: fields.detail,
    error,
  });
  notifyWorkLogEntry(entry);
}
