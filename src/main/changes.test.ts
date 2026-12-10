import { describe, expect, it } from 'vitest';
import type { TaskChanges } from '../shared/types';
import { CHAT_DIFF_MAX, changesContext, referenceContext } from './changes';

const modifiedDiff = [
  'diff --git a/src/app.ts b/src/app.ts',
  'index 1111111..2222222 100644',
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -1,4 +1,5 @@',
  ' const a = 1;',
  '-const b = 2;',
  '+const b = 3;',
  '+const c = 4;',
  ' const d = 5;',
  ' const e = 6;',
  '',
].join('\n');

const renamedDiff = [
  'diff --git a/src/old.ts b/src/new.ts',
  'similarity index 80%',
  'rename from src/old.ts',
  'rename to src/new.ts',
  'index 1111111..2222222 100644',
  '--- a/src/old.ts',
  '+++ b/src/new.ts',
  '@@ -1,2 +1,2 @@',
  ' export const name = "x";',
  '-export const size = 1;',
  '+export const size = 2;',
  '',
].join('\n');

const deletedDiff = [
  'diff --git a/src/gone.ts b/src/gone.ts',
  'deleted file mode 100644',
  'index 1111111..0000000',
  '--- a/src/gone.ts',
  '+++ /dev/null',
  '@@ -1,2 +0,0 @@',
  '-export const gone = true;',
  '-export const left = false;',
  '',
].join('\n');

function branchChanges(diff: string): TaskChanges {
  return {
    taskId: 'TASK-7',
    branch: 'task-7-add-things',
    target: 'main',
    merge: null,
    commits: ['Add things'],
    diff,
  };
}

function mergedChanges(diff: string): TaskChanges {
  const merge = {
    taskId: 'TASK-7',
    branch: 'task-7-add-things',
    commit: 'abcdef0123456789',
    mergedAt: '2026-12-10T10:00:00.000Z',
  };
  return { ...branchChanges(diff), target: null, merge };
}

describe('changesContext', () => {
  it('labels selected lines by their new line numbers and sends only those lines', () => {
    const pick = {
      kind: 'lines' as const,
      path: 'src/app.ts',
      newLines: { first: 2, last: 3 },
      oldLines: { first: 2, last: 2 },
    };

    const { label, context } = changesContext(branchChanges(modifiedDiff), pick);

    expect(label).toBe('Lines 2-3 of src/app.ts');
    expect(context).toContain('```diff\n-const b = 2;\n+const b = 3;\n+const c = 4;\n```');
    expect(context).toContain('The whole diff of this file:');
    expect(context).toContain('--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1,4 +1,5 @@');
  });

  it('labels removed-only lines by their old line numbers', () => {
    const pick = {
      kind: 'lines' as const,
      path: 'src/app.ts',
      newLines: null,
      oldLines: { first: 2, last: 2 },
    };

    const { label, context } = changesContext(branchChanges(modifiedDiff), pick);

    expect(label).toBe('Removed line 2 of src/app.ts');
    expect(context).toContain('```diff\n-const b = 2;\n```');
  });

  it('names a renamed file by its new path and the path it came from', () => {
    const pick = {
      kind: 'lines' as const,
      path: 'src/new.ts',
      newLines: { first: 2, last: 2 },
      oldLines: { first: 2, last: 2 },
    };

    const { label, context } = changesContext(branchChanges(renamedDiff), pick);

    expect(label).toBe('Line 2 of src/new.ts');
    expect(context).toContain('src/new.ts (renamed from src/old.ts)');
    expect(context).toContain('--- a/src/old.ts\n+++ b/src/new.ts');
  });

  it('names a deleted file by its old path', () => {
    const pick = {
      kind: 'lines' as const,
      path: 'src/gone.ts',
      newLines: null,
      oldLines: { first: 1, last: 2 },
    };

    const { label, context } = changesContext(branchChanges(deletedDiff), pick);

    expect(label).toBe('Removed lines 1-2 of src/gone.ts');
    expect(context).toContain('src/gone.ts (deleted)');
    expect(context).toContain('-export const gone = true;\n-export const left = false;');
  });

  it('cuts the diff of all the changes at CHAT_DIFF_MAX characters', () => {
    const long = `${modifiedDiff}${'+x'.repeat(CHAT_DIFF_MAX)}`;

    const { label, context } = changesContext(branchChanges(long), { kind: 'all' });

    expect(label).toBe('All the changes of task-7-add-things');
    expect(context).toContain(`The diff is cut at ${CHAT_DIFF_MAX} characters.`);
    expect(context).not.toContain(long);
    expect(context).toContain(long.slice(0, CHAT_DIFF_MAX));
  });

  it('keeps a short diff of all the changes whole', () => {
    const { context } = changesContext(branchChanges(modifiedDiff), { kind: 'all' });

    expect(context).toContain(modifiedDiff);
    expect(context).toContain('- Add things');
    expect(context).not.toContain('The diff is cut');
  });

  it('sends the agent to the worktree for an unmerged branch', () => {
    const { label, context } = changesContext(branchChanges(modifiedDiff), null);

    expect(label).toBeNull();
    expect(context).toContain('branch task-7-add-things, not merged yet');
    expect(context).toContain('`.worktrees/task-7`');
  });

  it('lets the agent edit an unmerged branch and only read a merge', () => {
    const branch = changesContext(branchChanges(modifiedDiff), { kind: 'all' });
    const merge = changesContext(mergedChanges(modifiedDiff), null);

    expect(branch.editable).toBe(true);
    expect(branch.context).toContain('commit each change there on branch task-7-add-things');
    expect(merge.editable).toBe(false);
    expect(merge.context).toContain('You cannot edit them');
  });

  it('sends the agent to the project for a merge', () => {
    const { context } = changesContext(mergedChanges(modifiedDiff), null);

    expect(context).toContain('merge commit abcdef0123');
    expect(context).toContain('their files are in the project');
    expect(context).not.toContain('.worktrees/');
  });

  it('refuses lines of a file that is not in the changes', () => {
    const pick = {
      kind: 'lines' as const,
      path: 'src/other.ts',
      newLines: { first: 1, last: 1 },
      oldLines: null,
    };

    expect(() => changesContext(branchChanges(modifiedDiff), pick)).toThrow(
      'src/other.ts is no longer in the changes.',
    );
  });
});

describe('referenceContext', () => {
  it('reads the changes of the merge commit the reference names', async () => {
    const asked: (string | null)[] = [];

    async function readChanges(mergeCommit: string | null): Promise<TaskChanges> {
      asked.push(mergeCommit);
      return mergedChanges(modifiedDiff);
    }

    const reference = {
      source: { kind: 'merge' as const, commit: 'abcdef0123456789' },
      pick: null,
    };
    await referenceContext(reference, readChanges);

    expect(asked).toEqual(['abcdef0123456789']);
  });
});
