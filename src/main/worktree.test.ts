import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkoutOf, currentBranch, ensureBranch, ensureWorktree, mergeWorktree } from './worktree';

let root: string;

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
}

/** Commits a new file in the checkout at cwd. */
function commitFile(cwd: string, name: string): void {
  writeFileSync(join(cwd, name), `${name}\n`);
  git(cwd, 'add', name);
  git(cwd, 'commit', '-q', '-m', `Add ${name}`);
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'worktree-test-')));
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'commit.gpgsign', 'false');
  commitFile(root, 'readme.md');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('merging a task into a milestone branch', () => {
  it('starts the task from the milestone branch and merges into it without touching the root', async () => {
    await ensureBranch(root, 'm-1-sso');
    const into = await checkoutOf(root, 'm-1-sso');
    commitFile(into, 'milestone.md');

    const worktree = await ensureWorktree(root, 'TASK-1', 'Login', 'm-1-sso');
    expect(git(worktree.path, 'log', '--format=%s', '-1', 'HEAD')).toBe('Add milestone.md');
    commitFile(worktree.path, 'login.md');

    const commit = await mergeWorktree(into, worktree.path, worktree.branch, 'Merge TASK-1: Login');

    expect(git(root, 'rev-parse', 'm-1-sso')).toBe(commit);
    expect(await currentBranch(root)).toBe('main');
    expect(git(root, 'log', '--format=%s', 'main')).toBe('Add readme.md');
  });

  it('merges in the root when the root has the milestone branch checked out', async () => {
    git(root, 'checkout', '-q', '-b', 'm-1-sso');
    expect(await checkoutOf(root, 'm-1-sso')).toBe(root);
  });

  it('reuses the milestone worktree for later merges', async () => {
    const first = await checkoutOf(root, 'm-1-sso');
    expect(first).toBe(join(root, '.worktrees', 'milestones', 'm-1-sso'));
    expect(await checkoutOf(root, 'm-1-sso')).toBe(first);
  });
});

describe('a task without a milestone', () => {
  it('starts from the root HEAD and merges into the root current branch', async () => {
    const worktree = await ensureWorktree(root, 'TASK-2', 'Fix', 'HEAD');
    commitFile(worktree.path, 'fix.md');

    const commit = await mergeWorktree(root, worktree.path, worktree.branch, 'Merge TASK-2: Fix');

    expect(git(root, 'rev-parse', 'main')).toBe(commit);
  });
});
