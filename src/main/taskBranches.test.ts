import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BacklogTask, Milestone, Project, TaskMerge } from '../shared/types';
import type { TaskBranches, TaskBranchGit, TaskStatusStore } from './taskBranches';
import { createTaskBranches } from './taskBranches';
import * as realGit from './worktree';

const project: Project = { id: 'project-1', name: 'Project', path: '/repo' };

const SSO: Milestone = { id: 'm-1', title: 'SSO' };

function task(id: string, milestone: Milestone | null = null): BacklogTask {
  return {
    id,
    title: 'Login',
    status: 'In Progress',
    dependencies: [],
    parentTaskId: null,
    isReady: true,
    hasPlan: true,
    planApproved: true,
    planDisapproved: false,
    milestone,
  };
}

/** A git that records its calls and answers with fixed values. */
type FakeGit = TaskBranchGit & { calls: string[] };

function fakeGit(): FakeGit {
  const calls: string[] = [];

  async function ensureWorktree(
    root: string,
    taskId: string,
    _title: string,
    base: string,
  ): Promise<realGit.Worktree> {
    calls.push(`ensureWorktree ${taskId} from ${base}`);
    return {
      path: `${root}/.worktrees/${taskId.toLowerCase()}`,
      branch: `${taskId.toLowerCase()}-login`,
    };
  }

  async function mergeWorktree(into: string, _path: string, branch: string): Promise<string> {
    calls.push(`merge ${branch} into ${into}`);
    return `commit-of-${branch}`;
  }

  async function removeWorktree(_root: string, _path: string, branch: string): Promise<void> {
    calls.push(`remove ${branch}`);
  }

  async function ensureBranch(_root: string, branch: string): Promise<void> {
    calls.push(`ensureBranch ${branch}`);
  }

  return {
    calls,
    worktreePath: (root: string, taskId: string) => `${root}/.worktrees/${taskId.toLowerCase()}`,
    ensureWorktree,
    ensureBranch,
    currentBranch: async () => 'main',
    checkoutOf: async (root: string, branch: string) => `${root}/.worktrees/milestones/${branch}`,
    listWorktrees: async () => [
      { taskId: 'TASK-1', branch: 'task-1-login' },
      { taskId: 'TASK-2', branch: 'task-2-login' },
    ],
    isClean: async () => true,
    mergeWorktree,
    removeWorktree,
    branchChanges: async (_root: string, base: string, tip: string) => ({
      commits: [`${base}..${tip}`],
      diff: '',
    }),
    hasCommit: async () => true,
  };
}

/** Task statuses in memory: TASK-1 starts Done. */
type FakeStatus = TaskStatusStore & { done: Set<string> };

function fakeStatus(): FakeStatus {
  const done = new Set<string>(['TASK-1']);

  async function setDone(_project: Project, taskId: string): Promise<void> {
    done.add(taskId);
  }

  return {
    done,
    setDone,
    doneTaskIds: async () => new Set(done),
  };
}

describe('TaskBranches on a fake git', () => {
  let git: FakeGit;
  let status: FakeStatus;
  let merges: TaskMerge[];
  let branches: TaskBranches;

  beforeEach(() => {
    git = fakeGit();
    status = fakeStatus();
    merges = [];
    branches = createTaskBranches({
      git,
      status,
      recordMerge: (_project: Project, merge: TaskMerge) => merges.push(merge),
    });
  });

  it('starts a task without a milestone from HEAD and merges it in the root', async () => {
    await branches.create(project, task('TASK-3'));
    await branches.merge(project, task('TASK-3'), 'task-3-login');

    expect(git.calls).toEqual([
      'ensureWorktree TASK-3 from HEAD',
      'merge task-3-login into /repo',
      'remove task-3-login',
    ]);
  });

  it('starts a task of a milestone from its branch and merges it in that branch checkout', async () => {
    await branches.create(project, task('TASK-3', SSO));
    await branches.merge(project, task('TASK-3', SSO), 'task-3-login');

    expect(git.calls).toEqual([
      'ensureBranch m-1-sso',
      'ensureWorktree TASK-3 from m-1-sso',
      'merge task-3-login into /repo/.worktrees/milestones/m-1-sso',
      'remove task-3-login',
    ]);
  });

  it('shows the changes Merge would bring against the merge target', async () => {
    const changes = await branches.pendingChanges(project, task('TASK-3', SSO), 'task-3-login');

    expect(changes.target).toBe('m-1-sso');
    expect(changes.commits).toEqual(['m-1-sso..task-3-login']);
  });

  it('records the merge and sets the task Done', async () => {
    const merge = await branches.merge(project, task('TASK-3'), 'task-3-login');

    expect(merge.commit).toBe('commit-of-task-3-login');
    expect(merges).toEqual([merge]);
    expect(status.done.has('TASK-3')).toBe(true);
  });

  it('runs the merges of one repo one after another, even after a failed one', async () => {
    let release: () => void = () => {};
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });

    async function slowMerge(_into: string, _path: string, branch: string): Promise<string> {
      git.calls.push(`start ${branch}`);
      if (branch === 'task-3-login') {
        await blocked;
        throw new realGit.WorktreeError('conflict');
      }
      return `commit-of-${branch}`;
    }
    git.mergeWorktree = slowMerge;

    const first = branches.merge(project, task('TASK-3'), 'task-3-login');
    const second = branches.merge(project, task('TASK-4'), 'task-4-login');
    await vi.waitFor(() => expect(git.calls).toContain('start task-3-login'));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(git.calls).toEqual(['start task-3-login']);

    release();
    await expect(first).rejects.toThrow('conflict');
    await second;
    expect(git.calls).toEqual(['start task-3-login', 'start task-4-login', 'remove task-4-login']);
  });

  it('keeps the merge when the cleanup fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    git.removeWorktree = async () => {
      throw new realGit.WorktreeError('busy');
    };

    const merge = await branches.merge(project, task('TASK-3'), 'task-3-login');

    expect(merges).toEqual([merge]);
    expect(status.done.has('TASK-3')).toBe(true);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('keeps the merge when the task cannot be set Done', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    status.setDone = async () => {
      throw new Error('backlog failed');
    };

    const merge = await branches.merge(project, task('TASK-3'), 'task-3-login');

    expect(merges).toEqual([merge]);
    expect(git.calls).toContain('remove task-3-login');
    warn.mockRestore();
  });

  it('lists the branches on disk of Done tasks only', async () => {
    expect(await branches.doneBranches(project)).toEqual([
      { taskId: 'TASK-1', branch: 'task-1-login' },
    ]);
  });

  it('reports a worktree with uncommitted changes', async () => {
    git.isClean = async () => false;

    expect(await branches.uncommitted(project, 'TASK-3')).toBe(
      'The agent left uncommitted changes in /repo/.worktrees/task-3',
    );
  });
});

describe('TaskBranches on real git', () => {
  let root: string;

  function run(cwd: string, ...args: string[]): string {
    return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
  }

  function commitFile(cwd: string, name: string): void {
    writeFileSync(join(cwd, name), `${name}\n`);
    run(cwd, 'add', name);
    run(cwd, 'commit', '-q', '-m', `Add ${name}`);
  }

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'task-branches-test-')));
    run(root, 'init', '-q', '-b', 'main');
    run(root, 'config', 'user.email', 'test@example.com');
    run(root, 'config', 'user.name', 'Test');
    run(root, 'config', 'commit.gpgsign', 'false');
    commitFile(root, 'readme.md');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('creates a task branch, shows its changes, merges it into the milestone branch and cleans up', async () => {
    const repo: Project = { id: 'project-1', name: 'Repo', path: root };
    const merges: TaskMerge[] = [];
    const status = fakeStatus();
    const branches = createTaskBranches({
      git: realGit,
      status,
      recordMerge: (_project: Project, merge: TaskMerge) => merges.push(merge),
    });
    const login = task('TASK-1', SSO);

    const worktree = await branches.create(repo, login);
    commitFile(worktree.path, 'login.md');
    expect(await branches.uncommitted(repo, login.id)).toBeNull();

    const pending = await branches.pendingChanges(repo, login, worktree.branch);
    expect(pending.target).toBe('m-1-sso');
    expect(pending.commits).toEqual(['Add login.md']);

    const merge = await branches.merge(repo, login, worktree.branch);
    expect(run(root, 'rev-parse', 'm-1-sso')).toBe(merge.commit);
    expect(run(root, 'log', '--format=%s', 'main')).toBe('Add readme.md');
    expect(existsSync(worktree.path)).toBe(false);

    const merged = await branches.mergedChanges(repo, merge);
    expect(merged.commits).toEqual(['Add login.md']);
  });
});
