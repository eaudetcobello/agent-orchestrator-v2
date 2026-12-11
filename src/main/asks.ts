import { randomUUID } from 'node:crypto';
import type { Ask, AskAnswer, AskBody, ChatSubject } from '../shared/types';

/** The agent that asks: the run of a task, or a chat. It says where the ask shows. */
export type Asker = { kind: 'run'; taskId: string } | { kind: 'chat'; subject: ChatSubject };

/** A question of an agent to the user. */
export type AskRequest = {
  projectId: string;
  asker: Asker;
  body: AskBody;
};

/** Thrown to the agent's side when an ask ends without an answer: its run stopped, its chat answer ended, or it was cancelled. */
export class AskCancelledError extends Error {
  constructor() {
    super('The question was cancelled before the user answered');
    this.name = 'AskCancelledError';
  }
}

/** An ask shown in the app, waiting for the user. */
type Waiting = {
  request: AskRequest;
  cleanup(): void;
  resolve: (answer: AskAnswer) => void;
  reject: (error: Error) => void;
};

/** Ask id to the ask waiting for its answer. */
const waiting = new Map<string, Waiting>();

/** Shows an ask on the run or chat of its asker, or hides it (null). */
export type ShowAsk = (projectId: string, asker: Asker, ask: Ask | null) => void;

let show: ShowAsk = () => {};

/** Sets the function that shows each ask on its run or chat, and hides it once it ends. */
export function onAsk(listener: ShowAsk): void {
  show = listener;
}

/** Forgets a waiting ask and hides it. Returns it, or null when it already ended. */
function end(id: string): Waiting | null {
  const entry = waiting.get(id);
  if (entry === undefined) {
    return null;
  }

  waiting.delete(id);
  entry.cleanup();
  show(entry.request.projectId, entry.request.asker, null);
  return entry;
}

/**
 * Shows the ask on the run or chat of its asker and resolves with the user's answer, of the
 * kind of the ask. Rejects with AskCancelledError when the signal aborts or the ask is cancelled.
 */
export function askUser(request: AskRequest, signal: AbortSignal): Promise<AskAnswer> {
  const id = randomUUID();

  function wait(resolve: (answer: AskAnswer) => void, reject: (error: Error) => void): void {
    if (signal.aborted) {
      reject(new AskCancelledError());
      return;
    }

    // A run or chat has room for one pending question. Never replace an unanswered approval.
    for (const entry of waiting.values()) {
      if (
        entry.request.projectId === request.projectId &&
        JSON.stringify(entry.request.asker) === JSON.stringify(request.asker)
      ) {
        reject(new Error('Wait for the pending question before asking again.'));
        return;
      }
    }

    function cancel(): void {
      cancelAsk(id);
    }
    function cleanup(): void {
      signal.removeEventListener('abort', cancel);
    }
    waiting.set(id, { request, resolve, reject, cleanup });
    signal.addEventListener('abort', cancel, { once: true });
    show(request.projectId, request.asker, { ...request.body, id });
  }
  return new Promise<AskAnswer>(wait);
}

/** Answers a waiting ask. Throws when it already ended, for example because its run stopped, or when the answer is of another kind. */
export function answerAsk(id: string, answer: AskAnswer): void {
  const entry = waiting.get(id);
  if (entry === undefined) {
    throw new Error('This question is no longer waiting');
  }
  if (entry.request.body.kind !== answer.kind) {
    throw new Error(`A ${entry.request.body.kind} question cannot take a ${answer.kind} answer`);
  }

  end(id);
  entry.resolve(answer);
}

/** Ends a waiting ask without an answer. Does nothing when it already ended. */
export function cancelAsk(id: string): void {
  const entry = end(id);
  entry?.reject(new AskCancelledError());
}
