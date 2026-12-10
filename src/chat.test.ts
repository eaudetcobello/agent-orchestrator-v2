import { describe, expect, it } from 'vitest';
import { chatReducer } from './chat';
import type { ChatState } from './chat';
import type { ChatSubject, Conversation } from './shared/types';

const subject: ChatSubject = { kind: 'task', id: 'TASK-1' };

function conversation(): Conversation {
  return {
    projectId: 'p',
    subject,
    answering: false,
    activity: null,
    messages: [
      { id: 0, role: 'user', text: 'Hello', error: null },
      { id: 1, role: 'assistant', text: 'Hi', error: null },
    ],
    model: 'sonnet',
    defaultModel: null,
    askedFolder: null,
  };
}

function loaded(): ChatState {
  return { conversation: conversation(), stale: false };
}

describe('chatReducer on a cleared event', () => {
  it('empties the conversation and keeps its model', () => {
    const state = chatReducer(loaded(), {
      type: 'event',
      event: { kind: 'cleared', projectId: 'p', subject },
    });

    expect(state.stale).toBe(false);
    expect(state.conversation?.messages).toEqual([]);
    expect(state.conversation?.model).toBe('sonnet');
  });

  it('takes the first message of the fresh conversation', () => {
    const cleared = chatReducer(loaded(), {
      type: 'event',
      event: { kind: 'cleared', projectId: 'p', subject },
    });
    const message = { id: 0, role: 'user' as const, text: 'Again', error: null };
    const state = chatReducer(cleared, {
      type: 'event',
      event: { kind: 'message', projectId: 'p', subject, message },
    });

    expect(state.stale).toBe(false);
    expect(state.conversation?.messages).toEqual([message]);
  });

  it('ignores the clearing of another chat', () => {
    const before = loaded();
    const state = chatReducer(before, {
      type: 'event',
      event: { kind: 'cleared', projectId: 'p', subject: { kind: 'task', id: 'TASK-2' } },
    });

    expect(state).toBe(before);
  });
});

describe('chatReducer on a folder request', () => {
  const askedFolder = { id: 'q-1', path: '/repos/obkio-mcp', reason: 'The MCP server lives there' };

  it('shows the folder the agent asks for, and hides it when the answer ends', () => {
    const asked = chatReducer(loaded(), {
      type: 'event',
      event: { kind: 'askedFolder', projectId: 'p', subject, askedFolder },
    });
    expect(asked.conversation?.askedFolder).toEqual(askedFolder);

    const ended = chatReducer(asked, {
      type: 'event',
      event: { kind: 'end', projectId: 'p', subject, messageId: 1, error: 'Stopped' },
    });
    expect(ended.conversation?.askedFolder).toBeNull();
  });
});
