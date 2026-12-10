import { execFile } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, sep } from 'node:path';
import { promisify } from 'node:util';
import type { ApprovedFolder, ChatSubject } from '../shared/types';
import { addProjectFolder, findProject, listProjectFolders, removeProjectFolder } from './db';

const run = promisify(execFile);

/** The agent that asks for a folder: the run of a task, or a chat. It says where the question shows. */
export type FolderAsker = { kind: 'run'; taskId: string } | { kind: 'chat'; subject: ChatSubject };

/** What an agent asks for: a folder or a file in it, and why it needs it. */
export type FolderRequest = {
  projectId: string;
  path: string;
  reason: string;
  asker: FolderAsker;
};

/** The question to the user: the resolved folder instead of the path the agent gave. */
export type FolderQuestion = FolderRequest;

export type FolderAnswer = 'approve' | 'deny';

/** Asks the user whether the agents of a project may use a folder. It may reject, for example when the user closes the chat that shows it. */
export type AskUser = (question: FolderQuestion, signal: AbortSignal) => Promise<FolderAnswer>;

/** Decides which folders outside its project an agent may use. */
export type FolderAccess = {
  /** Resolves with the folder the agent may use: the git top folder of the path, or the folder itself outside a repository. Asks the user unless the folder is in the project or was approved before. Rejects with FolderDeniedError, FolderRequestCancelledError when the signal aborts, or FolderPathError. */
  obtain(request: FolderRequest, signal: AbortSignal): Promise<string>;
  /** The approved folders of a project, oldest first. */
  list(projectId: string): ApprovedFolder[];
  /** Forgets an approved folder, so the next request for it asks again. */
  remove(projectId: string, path: string): void;
};

/** Thrown when the user denies a folder. */
export class FolderDeniedError extends Error {
  constructor(folder: string) {
    super(`The user denied access to ${folder}`);
    this.name = 'FolderDeniedError';
  }
}

/** Thrown when a request ends before the user answers: the run was stopped or the chat closed. */
export class FolderRequestCancelledError extends Error {
  constructor(folder: string) {
    super(`The request for ${folder} was cancelled before the user answered`);
    this.name = 'FolderRequestCancelledError';
  }
}

/** Thrown when the path of a request is not an absolute path to something that exists. */
export class FolderPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FolderPathError';
  }
}

/** The absolute path of a request, with a leading ~ expanded. Throws FolderPathError for a relative path. */
function absolutePath(path: string): string {
  const trimmed = path.trim();
  let expanded = trimmed;
  if (trimmed === '~') {
    expanded = homedir();
  } else if (trimmed.startsWith('~/')) {
    expanded = join(homedir(), trimmed.slice(2));
  }

  if (!isAbsolute(expanded)) {
    throw new FolderPathError(`Give an absolute path, not ${JSON.stringify(path)}`);
  }
  return expanded;
}

/** The real path of the folder of a path: the path itself for a folder, its parent for a file. Throws FolderPathError when it does not exist. */
async function folderOf(path: string): Promise<string> {
  try {
    const real = await realpath(path);
    const info = await stat(real);
    return info.isDirectory() ? real : dirname(real);
  } catch {
    throw new FolderPathError(`${path} does not exist`);
  }
}

/** The top folder of the git repository or worktree that holds a folder, or the folder itself outside one. */
async function topFolder(folder: string): Promise<string> {
  try {
    const { stdout } = await run('git', ['-C', folder, 'rev-parse', '--show-toplevel']);
    return await realpath(stdout.trim());
  } catch {
    return folder;
  }
}

/** True when `folder` is `parent` or inside it. */
function isInside(folder: string, parent: string): boolean {
  return folder === parent || folder.startsWith(parent.endsWith(sep) ? parent : parent + sep);
}

/** The real path of a project folder, or the path as saved when it no longer exists. */
async function projectFolder(projectId: string): Promise<string> {
  const project = findProject(projectId);
  if (project === null) {
    throw new Error(`Unknown project: ${projectId}`);
  }

  try {
    return await realpath(project.path);
  } catch {
    return project.path;
  }
}

/** Rejects with FolderRequestCancelledError once the signal aborts. Never resolves. */
function whenAborted(signal: AbortSignal, folder: string): Promise<never> {
  function wait(_resolve: unknown, reject: (error: Error) => void): void {
    function cancel(): void {
      reject(new FolderRequestCancelledError(folder));
    }

    if (signal.aborted) {
      cancel();
      return;
    }
    signal.addEventListener('abort', cancel, { once: true });
  }
  return new Promise<never>(wait);
}

/** The FolderAccess of the app: approvals live in the project_folders table, and `askUser` puts the question to the user. */
export function createFolderAccess(askUser: AskUser): FolderAccess {
  async function obtain(request: FolderRequest, signal: AbortSignal): Promise<string> {
    const folder = await topFolder(await folderOf(absolutePath(request.path)));

    if (isInside(folder, await projectFolder(request.projectId))) {
      return folder;
    }

    const approved = listProjectFolders(request.projectId).some((saved) =>
      isInside(folder, saved.path),
    );
    if (approved) {
      return folder;
    }

    if (signal.aborted) {
      throw new FolderRequestCancelledError(folder);
    }

    const question: FolderQuestion = { ...request, path: folder };
    const answer = await Promise.race([askUser(question, signal), whenAborted(signal, folder)]);
    if (answer !== 'approve') {
      throw new FolderDeniedError(folder);
    }

    addProjectFolder(request.projectId, folder);
    return folder;
  }

  function list(projectId: string): ApprovedFolder[] {
    return listProjectFolders(projectId);
  }

  function remove(projectId: string, path: string): void {
    removeProjectFolder(projectId, path);
  }

  return { obtain, list, remove };
}
