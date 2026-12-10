import { type ChatEvent, type Conversation, sameSubject } from './shared/types';

/** The conversation the chat panel shows. `stale` is true when an event could not be applied, so the panel loads the conversation again. */
export type ChatState = { conversation: Conversation | null; stale: boolean };

export type ChatAction =
  /** A conversation from the main process replaces the one on screen. */
  | { type: 'loaded'; conversation: Conversation }
  /** A chat event of the main process. */
  | { type: 'event'; event: ChatEvent };

export const initialChatState: ChatState = { conversation: null, stale: false };

/** Applies a loaded conversation or a chat event. An event that does not follow the conversation on screen marks it stale. */
export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  if (action.type === 'loaded') {
    return { conversation: action.conversation, stale: false };
  }

  const { event } = action;
  const conversation = state.conversation;
  const ours =
    conversation !== null &&
    event.projectId === conversation.projectId &&
    sameSubject(event.subject, conversation.subject);
  if (!ours) {
    return state;
  }

  if (event.kind === 'model') {
    return { ...state, conversation: { ...conversation, model: event.model } };
  }

  if (event.kind === 'cleared') {
    return {
      ...state,
      conversation: {
        ...conversation,
        answering: false,
        activity: null,
        askedFolder: null,
        messages: [],
      },
    };
  }

  if (event.kind === 'activity') {
    return { ...state, conversation: { ...conversation, activity: event.activity } };
  }

  if (event.kind === 'askedFolder') {
    return { ...state, conversation: { ...conversation, askedFolder: event.askedFolder } };
  }

  const { messages } = conversation;

  if (event.kind === 'message') {
    if (event.message.id < messages.length) {
      return state;
    }
    if (event.message.id > messages.length) {
      return { ...state, stale: true };
    }
    const startsAnswer = event.message.role === 'assistant';
    const answering = startsAnswer ? true : conversation.answering;
    const activity = startsAnswer ? null : conversation.activity;
    return {
      ...state,
      conversation: {
        ...conversation,
        answering,
        activity,
        messages: [...messages, event.message],
      },
    };
  }

  const target = messages[event.messageId];
  if (!target) {
    return { ...state, stale: true };
  }

  if (event.kind === 'delta') {
    // The conversation on screen already holds this text.
    if (event.offset + event.text.length <= target.text.length) {
      return state;
    }
    if (event.offset !== target.text.length) {
      return { ...state, stale: true };
    }
    const next = messages.with(event.messageId, { ...target, text: target.text + event.text });
    return { ...state, conversation: { ...conversation, messages: next } };
  }

  const next = messages.with(event.messageId, { ...target, error: event.error });
  return {
    ...state,
    conversation: {
      ...conversation,
      answering: false,
      activity: null,
      askedFolder: null,
      messages: next,
    },
  };
}
