import { execFile } from 'node:child_process';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { slugify } from '../shared/branches';

const run = promisify(execFile);

/** The folder of the project root that holds the task worktrees. */
export const WORKTREES_DIR = '.worktrees';

/** The folder of WORKTREES_DIR that holds the checkouts of milestone branches, which merges go into. */
const MILESTONES_DIR = 'milestones';

/** The worktree of a task. */
export type Worktree = { path: string; branch: string };

/** Thrown when git cannot prepare or merge a task worktree. The message is safe to show to the user. */
export class WorktreeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorktreeError';
  }
}

type GitFailure = { code?: unknown; stdout?: string; stderr?: string; message?: string };

/** The folder name and branch of a task, from its lowercased id and its title. */
export function worktreeNames(taskId: string, title: string): { dir: string; branch: string } {
  const dir = taskId.toLowerCase();
  const slug = slugify(title);
  return { dir, branch: slug ? `${dir}-${slug}` : dir };
}

/** The folder of the worktree of a task: `<root>/.worktrees/<lowercased id>`. */
export function worktreePath(root: string, taskId: string): string {
  return join(root, WORKTREES_DIR, worktreeNames(taskId, '').dir);
}

/** The WorktreeError of a failed git call, with the first line of its stderr. */
function refused(error: unknown): WorktreeError {
  const failure = error as GitFailure;
  const stderr = failure.stderr?.trim().split('\n')[0];
  return new WorktreeError(`Cannot prepare the worktree: ${stderr || failure.message}`);
}

/** Runs git in cwd and returns its trimmed stdout. A failure throws WorktreeError. */
async function git(cwd: string, args: string[]): Promise<string> {
  try {
    const { stdout } = await run('git', ['-C', cwd, ...args]);
    return stdout.trim();
  } catch (error) {
    throw refused(error);
  }
}

/** Appends `.worktrees/` to the root .gitignore unless git already ignores that folder. */
async function ensureIgnored(root: string): Promise<void> {
  try {
    await run('git', ['-C', root, 'check-ignore', '-q', `${WORKTREES_DIR}/x`]);
    return;
  } catch (error) {
    // Exit 1 means "not ignored"; any other failure is a real error.
    if ((error as GitFailure).code !== 1) {
      throw refused(error);
    }
  }

  const file = join(root, '.gitignore');
  const current = await readFile(file, 'utf8').catch(() => '');
  const separator = current === '' || current.endsWith('\n') ? '' : '\n';
  await writeFile(file, `${current}${separator}${WORKTREES_DIR}/\n`);
}

/** The folder and branch of each block of `git worktree list --porcelain`. */
function parseWorktreeList(output: string): { folder: string; branch: string | null }[] {
  const worktrees: { folder: string; branch: string | null }[] = [];
  for (const block of output.split('\n\n')) {
    const lines = block.split('\n');
    const folder = lines.find((line) => line.startsWith('worktree '))?.slice('worktree '.length);
    const branch = lines
      .find((line) => line.startsWith('branch '))
      ?.slice('branch refs/heads/'.length);
    if (folder) {
      worktrees.push({ folder, branch: branch ?? null });
    }
  }
  return worktrees;
}

/** True when the repository at root has a local branch of that name. */
export async function branchExists(root: string, branch: string): Promise<boolean> {
  return run('git', ['-C', root, 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`]).then(
    () => true,
    () => false,
  );
}

/** The worktrees of the repository at root, after git forgets the ones whose folder was deleted. */
async function registeredWorktrees(
  root: string,
): Promise<{ folder: string; branch: string | null }[]> {
  await git(root, ['worktree', 'prune']);
  return parseWorktreeList(await git(root, ['worktree', 'list', '--porcelain']));
}

/** Returns the worktree of a task at `<root>/.worktrees/<id>`, creating it when the folder is not a registered worktree: on its existing branch, otherwise on a new branch from base (a branch name or `HEAD`). */
export async function ensureWorktree(
  root: string,
  taskId: string,
  title: string,
  base: string,
): Promise<Worktree> {
  await ensureIgnored(root);
  const { dir, branch } = worktreeNames(taskId, title);
  const path = worktreePath(root, taskId);
  const wanted = join(await realpath(root), WORKTREES_DIR, dir);

  for (const worktree of await registeredWorktrees(root)) {
    if (worktree.folder === wanted) {
      return { path, branch: worktree.branch ?? branch };
    }
  }

  const args = (await branchExists(root, branch))
    ? ['worktree', 'add', path, branch]
    : ['worktree', 'add', '-b', branch, path, base];
  await git(root, args);
  return { path, branch };
}

/** The branch checked out in root, or null when its HEAD is detached. */
export async function currentBranch(root: string): Promise<string | null> {
  try {
    const { stdout } = await run('git', ['-C', root, 'symbolic-ref', '--short', '-q', 'HEAD']);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

/** Creates the branch from the HEAD of root unless it exists. */
export async function ensureBranch(root: string, branch: string): Promise<void> {
  if (!(await branchExists(root, branch))) {
    await git(root, ['branch', branch, 'HEAD']);
  }
}

/** The folder where the branch is checked out: root or any worktree that has it, otherwise a new worktree at `<root>/.worktrees/milestones/<branch>`, which stays for the later merges into that branch. */
export async function checkoutOf(root: string, branch: string): Promise<string> {
  for (const worktree of await registeredWorktrees(root)) {
    if (worktree.branch === branch) {
      return worktree.folder;
    }
  }

  await ensureIgnored(root);
  await ensureBranch(root, branch);
  const path = join(root, WORKTREES_DIR, MILESTONES_DIR, branch);
  await git(root, ['worktree', 'add', path, branch]);
  return path;
}

/** The task worktrees registered under `<root>/.worktrees/`, with the task id from the folder name. Empty when root is not a git repository. */
export async function listWorktrees(root: string): Promise<{ taskId: string; branch: string }[]> {
  let output: string;
  let base: string;
  try {
    base = join(await realpath(root), WORKTREES_DIR);
    output = (await run('git', ['-C', root, 'worktree', 'list', '--porcelain'])).stdout;
  } catch {
    return [];
  }

  const worktrees: { taskId: string; branch: string }[] = [];
  for (const { folder, branch } of parseWorktreeList(output)) {
    if (branch !== null && dirname(folder) === base) {
      worktrees.push({ taskId: basename(folder).toUpperCase(), branch });
    }
  }
  return worktrees;
}

/** True when the worktree at path has no uncommitted or untracked change. */
export async function isClean(path: string): Promise<boolean> {
  return (await git(path, ['status', '--porcelain'])) === '';
}

/** Merges the branch of the task worktree at path into the branch checked out in the folder into, with a merge commit of that message, and resolves with the commit id. Never fast-forwards, so the commit always marks the task's changes. A dirty worktree or a failed merge throws WorktreeError, and a merge that began is aborted first. */
export async function mergeWorktree(
  into: string,
  path: string,
  branch: string,
  message: string,
): Promise<string> {
  if (!(await isClean(path))) {
    throw new WorktreeError(`The worktree ${path} has uncommitted changes`);
  }

  try {
    await run('git', ['-C', into, 'merge', '--no-ff', '-m', message, branch]);
    return await git(into, ['rev-parse', 'HEAD']);
  } catch (error) {
    // Aborts only a merge that began: when git stopped before (a dirty file in the way), there is nothing to abort.
    const began = await run('git', ['-C', into, 'rev-parse', '-q', '--verify', 'MERGE_HEAD']).then(
      () => true,
      () => false,
    );
    if (began) {
      await run('git', ['-C', into, 'merge', '--abort']).catch(() => {});
    }

    const failure = error as GitFailure;
    const output = `${failure.stdout ?? ''}\n${failure.stderr ?? ''}`;
    const line = output
      .split('\n')
      .find((text) => /conflict|error|fatal/i.test(text))
      ?.trim();
    throw new WorktreeError(`Cannot merge ${branch}: ${line || failure.message}`);
  }
}

/** The largest diff git may print, in bytes. execFile fails above its default of 1 MiB. */
const DIFF_MAX_BYTES = 64 * 1024 * 1024;

/** The changes of tip since it split from base, in root: its commit subjects, oldest first, and its unified diff. `HEAD` and a task branch give what a merge would bring; the two parents of a merge commit give what it brought. */
export async function branchChanges(
  root: string,
  base: string,
  tip: string,
): Promise<{ commits: string[]; diff: string }> {
  try {
    const log = await run(
      'git',
      ['-C', root, 'log', '--reverse', '--format=%s', `${base}..${tip}`],
      { maxBuffer: DIFF_MAX_BYTES },
    );
    // Three dots: changes on tip only, not the ones base made since they split.
    const diff = await run('git', ['-C', root, 'diff', '--no-color', `${base}...${tip}`], {
      maxBuffer: DIFF_MAX_BYTES,
    });

    const commits = log.stdout.split('\n').filter((line) => line !== '');
    return { commits, diff: diff.stdout };
  } catch (error) {
    const failure = error as GitFailure;
    const stderr = failure.stderr?.trim().split('\n')[0];
    throw new WorktreeError(`Cannot read the changes of ${tip}: ${stderr || failure.message}`);
  }
}

/** True when commit is a commit of the repository at root. */
export async function hasCommit(root: string, commit: string): Promise<boolean> {
  return run('git', ['-C', root, 'cat-file', '-e', `${commit}^{commit}`]).then(
    () => true,
    () => false,
  );
}

/** Removes the task worktree at path and deletes its merged branch. */
export async function removeWorktree(root: string, path: string, branch: string): Promise<void> {
  await git(root, ['worktree', 'remove', path]);
  await git(root, ['branch', '-d', branch]);
}
