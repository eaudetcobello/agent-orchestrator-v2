import { describe, expect, it } from 'vitest';
import type { AskedFolder } from '../shared/types';
import type { FolderAsker, FolderQuestion } from './folderAccess';
import { FolderRequestCancelledError } from './folderAccess';
import {
  answerFolderQuestion,
  askInApp,
  cancelFolderQuestion,
  onFolderQuestion,
} from './folderQuestions';

const asker: FolderAsker = { kind: 'chat', subject: { kind: 'project', id: 'project-1' } };

const question: FolderQuestion = {
  projectId: 'project-1',
  path: '/repos/obkio-mcp',
  reason: 'The MCP server lives there',
  asker,
};

/** Records what the app shows, newest last. */
function recordShown(): (AskedFolder | null)[] {
  const shown: (AskedFolder | null)[] = [];

  function show(_projectId: string, _asker: FolderAsker, asked: AskedFolder | null): void {
    shown.push(asked);
  }
  onFolderQuestion(show);
  return shown;
}

describe('askInApp', () => {
  it('shows the question, then hides it and resolves with the answer', async () => {
    const shown = recordShown();
    const answered = askInApp(question, new AbortController().signal);

    const asked = shown[0];
    expect(asked).toMatchObject({ path: '/repos/obkio-mcp', reason: 'The MCP server lives there' });
    answerFolderQuestion(asked?.id ?? '', 'approve');

    await expect(answered).resolves.toBe('approve');
    expect(shown.at(-1)).toBeNull();
  });

  it('rejects and hides the question when it is cancelled or its signal aborts', async () => {
    const shown = recordShown();
    const cancelled = askInApp(question, new AbortController().signal);
    cancelFolderQuestion(shown[0]?.id ?? '');
    await expect(cancelled).rejects.toBeInstanceOf(FolderRequestCancelledError);

    const controller = new AbortController();
    const aborted = askInApp(question, controller.signal);
    controller.abort();
    await expect(aborted).rejects.toBeInstanceOf(FolderRequestCancelledError);
    expect(shown.filter((asked) => asked === null)).toHaveLength(2);
  });

  it('refuses an answer to a question that no longer waits', () => {
    expect(() => answerFolderQuestion('unknown', 'deny')).toThrow('no longer waiting');
  });
});
