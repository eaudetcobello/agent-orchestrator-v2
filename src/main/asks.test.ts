import { describe, expect, it } from 'vitest';
import type { Ask } from '../shared/types';
import type { Asker, AskRequest } from './asks';
import { answerAsk, AskCancelledError, askUser, cancelAsk, onAsk } from './asks';

const asker: Asker = { kind: 'chat', subject: { kind: 'project', id: 'project-1' } };

const folderRequest: AskRequest = {
  projectId: 'project-1',
  asker,
  body: { kind: 'folder', path: '/repos/obkio-mcp', reason: 'The MCP server lives there' },
};

const questionsRequest: AskRequest = {
  projectId: 'project-1',
  asker: { kind: 'run', taskId: 'TASK-1' },
  body: {
    kind: 'questions',
    questions: [
      {
        question: 'Which library?',
        header: 'Library',
        options: [
          { label: 'date-fns', description: 'Small functions' },
          { label: 'luxon', description: 'Time zones built in' },
        ],
        multiSelect: false,
      },
    ],
  },
};

/** Records what the app shows, newest last. */
function recordShown(): (Ask | null)[] {
  const shown: (Ask | null)[] = [];

  function show(_projectId: string, _asker: Asker, ask: Ask | null): void {
    shown.push(ask);
  }
  onAsk(show);
  return shown;
}

describe('askUser', () => {
  it('shows the ask, then hides it and resolves with the answer', async () => {
    const shown = recordShown();
    const answered = askUser(folderRequest, new AbortController().signal);

    const ask = shown[0];
    expect(ask).toMatchObject({ kind: 'folder', path: '/repos/obkio-mcp' });
    answerAsk(ask?.id ?? '', { kind: 'folder', answer: 'approve' });

    await expect(answered).resolves.toEqual({ kind: 'folder', answer: 'approve' });
    expect(shown.at(-1)).toBeNull();
  });

  it('shows questions and resolves with the answers', async () => {
    const shown = recordShown();
    const answered = askUser(questionsRequest, new AbortController().signal);

    expect(shown[0]).toMatchObject({ kind: 'questions', questions: [{ header: 'Library' }] });
    const answers = { 'Which library?': 'luxon' };
    answerAsk(shown[0]?.id ?? '', { kind: 'questions', answers });

    await expect(answered).resolves.toEqual({ kind: 'questions', answers });
  });

  it('refuses an answer of another kind and keeps the ask waiting', async () => {
    const shown = recordShown();
    const answered = askUser(questionsRequest, new AbortController().signal);
    const id = shown[0]?.id ?? '';

    expect(() => answerAsk(id, { kind: 'folder', answer: 'approve' })).toThrow('cannot take');
    expect(shown).toHaveLength(1);

    cancelAsk(id);
    await expect(answered).rejects.toBeInstanceOf(AskCancelledError);
  });

  it('rejects and hides the ask when it is cancelled or its signal aborts', async () => {
    const shown = recordShown();
    const cancelled = askUser(folderRequest, new AbortController().signal);
    cancelAsk(shown[0]?.id ?? '');
    await expect(cancelled).rejects.toBeInstanceOf(AskCancelledError);

    const controller = new AbortController();
    const aborted = askUser(folderRequest, controller.signal);
    controller.abort();
    await expect(aborted).rejects.toBeInstanceOf(AskCancelledError);
    expect(shown.filter((ask) => ask === null)).toHaveLength(2);
  });

  it('rejects at once without showing anything when the signal already aborted', async () => {
    const shown = recordShown();
    const controller = new AbortController();
    controller.abort();

    await expect(askUser(folderRequest, controller.signal)).rejects.toBeInstanceOf(
      AskCancelledError,
    );
    expect(shown).toHaveLength(0);
  });

  it('refuses an answer to an ask that no longer waits', () => {
    expect(() => answerAsk('unknown', { kind: 'folder', answer: 'deny' })).toThrow(
      'no longer waiting',
    );
  });
});
