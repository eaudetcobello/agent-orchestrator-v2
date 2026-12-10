import { randomUUID } from 'node:crypto';
import type { AskedFolder, FolderAnswer } from '../shared/types';
import type { FolderAsker, FolderQuestion } from './folderAccess';
import { FolderRequestCancelledError } from './folderAccess';

/** A question shown in the app, waiting for the user. */
type Waiting = {
  question: FolderQuestion;
  resolve: (answer: FolderAnswer) => void;
  reject: (error: Error) => void;
};

/** Question id to the question waiting for its answer. */
const waiting = new Map<string, Waiting>();

/** Shows a question on the run or chat of its asker, or hides it (null). */
type ShowQuestion = (projectId: string, asker: FolderAsker, asked: AskedFolder | null) => void;

let show: ShowQuestion = () => {};

/** Sets the function that shows each question on its run or chat, and hides it once it ends. */
export function onFolderQuestion(listener: ShowQuestion): void {
  show = listener;
}

/** Forgets a waiting question and hides it. Returns it, or null when it already ended. */
function end(id: string): Waiting | null {
  const entry = waiting.get(id);
  if (entry === undefined) {
    return null;
  }

  waiting.delete(id);
  show(entry.question.projectId, entry.question.asker, null);
  return entry;
}

/** The askUser of the app: shows the question on its run or chat and resolves with the user's answer. Rejects with FolderRequestCancelledError when the signal aborts or the question is cancelled. */
export function askInApp(question: FolderQuestion, signal: AbortSignal): Promise<FolderAnswer> {
  const id = randomUUID();

  function wait(resolve: (answer: FolderAnswer) => void, reject: (error: Error) => void): void {
    waiting.set(id, { question, resolve, reject });
    show(question.projectId, question.asker, { id, path: question.path, reason: question.reason });

    function cancel(): void {
      cancelFolderQuestion(id);
    }
    signal.addEventListener('abort', cancel, { once: true });
  }
  return new Promise<FolderAnswer>(wait);
}

/** Answers a waiting question. Throws when it already ended, for example because its run was stopped. */
export function answerFolderQuestion(id: string, answer: FolderAnswer): void {
  const entry = end(id);
  if (entry === null) {
    throw new Error('This folder request is no longer waiting');
  }
  entry.resolve(answer);
}

/** Ends a waiting question without an answer, as when its chat is closed. Does nothing when it already ended. */
export function cancelFolderQuestion(id: string): void {
  const entry = end(id);
  entry?.reject(new FolderRequestCancelledError(entry.question.path));
}
