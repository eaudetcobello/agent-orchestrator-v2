import { milestoneBranch } from '../shared/branches';
import type { BacklogTask, Project, TaskChanges, TaskMerge } from '../shared/types';
import type { Worktree } from './worktree';
import { WorktreeError } from './worktree';

/** The git calls TaskBranches makes. worktree.ts implements them on real git. */
export type TaskBranchGit = {
  worktreePath(root: string, taskId: string): string;
  ensureWorktree(root: string, taskId: string, title: string, base: string): Promise<Worktree>;
  ensureBranch(root: string, branch: string): Promise<void>;
  currentBranch(root: string): Promise<string | null>;
  checkoutOf(root: string, branch: string): Promise<string>;
  listWorktrees(root: string): Promise<{ taskId: string; branch: string }[]>;
  isClean(path: string): Promise<boolean>;
  mergeWorktree(into: string, path: string, branch: string, message: string): Promise<string>;
  removeWorktree(root: string, path: string, branch: string): Promise<void>;
  branchChanges(
    root: string,
    base: string,
    tip: string,
  ): Promise<{ commits: string[]; diff: string }>;
  hasCommit(root: string, commit: string): Promise<boolean>;
};

/** The task statuses TaskBranches reads and sets. */
export type TaskStatusStore = {
  /** Sets the task Done. */
  setDone(project: Project, taskId: string): Promise<void>;
  /** The ids of the project's Done tasks. */
  doneTaskIds(project: Project): Promise<Set<string>>;
};

export type TaskBranchesDependencies = {
  git: TaskBranchGit;
  status: TaskStatusStore;
  /** Saves a merge once git made its commit. */
  recordMerge(project: Project, merge: TaskMerge): void;
};

/** Everything about the branches of a task: where they start, what Merge would bring, and the merge itself. */
export type TaskBranches = {
  /** The task branch and its worktree, created when missing: from the task's milestone branch (created from the project's current branch when missing), otherwise from the project's `HEAD`. */
  create(project: Project, task: BacklogTask): Promise<Worktree>;
  /** Null when every task branch is committed, otherwise the problem as a sentence. */
  uncommitted(project: Project, taskId: string): Promise<string | null>;
  /** The changes Merge would bring from the task branch into its merge target. */
  pendingChanges(project: Project, task: BacklogTask, branch: string): Promise<TaskChanges>;
  /** The changes a recorded merge brought. Throws WorktreeError when its commit is no longer in the repository. */
  mergedChanges(project: Project, merge: TaskMerge): Promise<TaskChanges>;
  /** Merges the task branch after the merges already queued in its repo, records the merge, sets the task Done, removes the worktree and branch, and resolves with the merge. A status or cleanup failure is logged: the merge stands. Throws WorktreeError when git cannot merge. */
  merge(project: Project, task: BacklogTask, branch: string): Promise<TaskMerge>;
  /** The task branches on disk whose task is Done, so a Merge survives an app restart. */
  doneBranches(project: Project): Promise<{ taskId: string; branch: string }[]>;
};

/** Creates TaskBranches on the given git, task statuses and merge record. */
export function createTaskBranches(dependencies: TaskBranchesDependencies): TaskBranches {
  const { git, status, recordMerge } = dependencies;

  /** Repo folder to the last merge queued in it, so two merges never run git in the same checkout at once. */
  const mergeQueues = new Map<string, Promise<void>>();

  async function create(project: Project, task: BacklogTask): Promise<Worktree> {
    const base = await branchBase(project, task);
    return git.ensureWorktree(project.path, task.id, task.title, base);
  }

  async function branchBase(project: Project, task: BacklogTask): Promise<string> {
    if (task.milestone === null) {
      return 'HEAD';
    }

    const branch = milestoneBranch(task.milestone);
    await git.ensureBranch(project.path, branch);
    return branch;
  }

  /** The branch Merge merges a task into: its milestone branch, otherwise the project's current branch (`HEAD` when detached). */
  async function mergeTarget(project: Project, task: BacklogTask): Promise<string> {
    if (task.milestone !== null) {
      return milestoneBranch(task.milestone);
    }
    return (await git.currentBranch(project.path)) ?? 'HEAD';
  }

  async function uncommitted(project: Project, taskId: string): Promise<string | null> {
    const folder = git.worktreePath(project.path, taskId);
    if (await git.isClean(folder)) {
      return null;
    }
    return `The agent left uncommitted changes in ${folder}`;
  }

  async function pendingChanges(
    project: Project,
    task: BacklogTask,
    branch: string,
  ): Promise<TaskChanges> {
    const target = await mergeTarget(project, task);
    // A milestone branch not created yet would start from HEAD.
    const base = (await git.hasCommit(project.path, target)) ? target : 'HEAD';
    const { commits, diff } = await git.branchChanges(project.path, base, branch);
    return { taskId: task.id, branch, target, merge: null, commits, diff };
  }

  async function mergedChanges(project: Project, merge: TaskMerge): Promise<TaskChanges> {
    if (!(await git.hasCommit(project.path, merge.commit))) {
      throw new WorktreeError(
        `The merge commit ${merge.commit.slice(0, 10)} of ${merge.taskId} is no longer in the repository.`,
      );
    }

    // The second parent is the task branch, the first the branch it merged into.
    const { commits, diff } = await git.branchChanges(
      project.path,
      `${merge.commit}^1`,
      `${merge.commit}^2`,
    );
    return { taskId: merge.taskId, branch: merge.branch, target: null, merge, commits, diff };
  }

  function merge(project: Project, task: BacklogTask, branch: string): Promise<TaskMerge> {
    const repo = project.path;
    const previous = mergeQueues.get(repo) ?? Promise.resolve();
    const merged = previous.then(() => mergeAndClean(project, task, branch));
    // A failed merge does not block the next one.
    mergeQueues.set(
      repo,
      merged.then(
        () => {},
        () => {},
      ),
    );
    return merged;
  }

  async function mergeAndClean(
    project: Project,
    task: BacklogTask,
    branch: string,
  ): Promise<TaskMerge> {
    const folder = git.worktreePath(project.path, task.id);
    const message = `Merge ${task.id}: ${task.title}`;

    // Without a milestone the target is the root's own branch, so the merge runs in the root.
    const target = await mergeTarget(project, task);
    const into =
      task.milestone === null ? project.path : await git.checkoutOf(project.path, target);
    const commit = await git.mergeWorktree(into, folder, branch, message);
    const merged: TaskMerge = {
      taskId: task.id,
      branch,
      commit,
      mergedAt: new Date().toISOString(),
    };
    recordMerge(project, merged);

    try {
      await status.setDone(project, task.id);
    } catch (error) {
      console.warn(`Merged ${branch}, but cannot set ${task.id} Done:`, error);
    }

    try {
      await git.removeWorktree(project.path, folder, branch);
    } catch (error) {
      console.warn(`Merged ${branch}, but cannot remove its worktree:`, error);
    }
    return merged;
  }

  async function doneBranches(project: Project): Promise<{ taskId: string; branch: string }[]> {
    const done = await status.doneTaskIds(project);
    const worktrees = await git.listWorktrees(project.path);
    return worktrees.filter((worktree) => done.has(worktree.taskId));
  }

  return { create, uncommitted, pendingChanges, mergedChanges, merge, doneBranches };
}
