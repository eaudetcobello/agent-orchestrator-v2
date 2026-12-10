import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FolderAnswer } from '../shared/types';
import { insertProject, open } from './db';
import type { FolderAccess, FolderQuestion, FolderRequest } from './folderAccess';
import {
  createFolderAccess,
  FolderDeniedError,
  FolderPathError,
  FolderRequestCancelledError,
} from './folderAccess';

/** A question to the user that waits until the test answers it. */
type Pending = { question: FolderQuestion; answer(answer: FolderAnswer): void };

/** The fake user: it records each question and lets the test wait for the next one and answer it. */
type FakeUser = {
  asked: Pending[];
  ask(question: FolderQuestion): Promise<FolderAnswer>;
  /** Resolves with the next question once the user is asked it. */
  nextQuestion(): Promise<Pending>;
};

function fakeUser(): FakeUser {
  const asked: Pending[] = [];
  const waiting: ((pending: Pending) => void)[] = [];

  function ask(question: FolderQuestion): Promise<FolderAnswer> {
    function wait(resolve: (answer: FolderAnswer) => void): void {
      const pending = { question, answer: resolve };
      asked.push(pending);
      waiting.shift()?.(pending);
    }
    return new Promise<FolderAnswer>(wait);
  }

  function nextQuestion(): Promise<Pending> {
    return new Promise<Pending>((resolve) => waiting.push(resolve));
  }

  return { asked, ask, nextQuestion };
}

let base: string;
let database: DatabaseSync;
let project: string;
let user: FakeUser;
let access: FolderAccess;

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', ['-C', cwd, ...args]);
}

/** A git repository with one file in a subfolder. */
function makeRepo(name: string): string {
  const repo = join(base, name);
  mkdirSync(join(repo, 'src'), { recursive: true });
  writeFileSync(join(repo, 'src', 'main.go'), 'package main\n');
  git(repo, 'init', '-q');
  return repo;
}

function request(path: string): FolderRequest {
  return {
    projectId: 'project-1',
    path,
    reason: 'The MCP server lives there',
    asker: { kind: 'run', taskId: 'TASK-5' },
  };
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'folder-access-')));
  database = open(join(base, 'app.db'));
  project = makeRepo('api');
  insertProject({ id: 'project-1', name: 'api', path: project });
  user = fakeUser();
  access = createFolderAccess(user.ask);
});

afterEach(() => {
  database.close();
  rmSync(base, { recursive: true, force: true });
});

describe('FolderAccess', () => {
  it('allows a folder of the project without asking', async () => {
    const folder = await access.obtain(request(join(project, 'src')), new AbortController().signal);

    expect(folder).toBe(project);
    expect(user.asked).toEqual([]);
  });

  it('asks for the top folder of the repository of a file, and saves an approval', async () => {
    const other = makeRepo('obkio-mcp');
    const asked = user.nextQuestion();
    const obtained = access.obtain(
      request(join(other, 'src', 'main.go')),
      new AbortController().signal,
    );
    const pending = await asked;

    expect(pending.question.path).toBe(other);
    expect(pending.question.reason).toBe('The MCP server lives there');
    pending.answer('approve');

    await expect(obtained).resolves.toBe(other);
    expect(access.list('project-1').map((saved) => saved.path)).toEqual([other]);
  });

  it('allows a folder approved before without asking again', async () => {
    const other = makeRepo('obkio-mcp');
    const asked = user.nextQuestion();
    const first = access.obtain(request(other), new AbortController().signal);
    (await asked).answer('approve');
    await first;

    const again = await access.obtain(request(join(other, 'src')), new AbortController().signal);

    expect(again).toBe(other);
    expect(user.asked).toHaveLength(1);
  });

  it('rejects a denied folder and saves nothing', async () => {
    const other = makeRepo('obkio-mcp');
    const asked = user.nextQuestion();
    const obtained = access.obtain(request(other), new AbortController().signal);
    (await asked).answer('deny');

    await expect(obtained).rejects.toBeInstanceOf(FolderDeniedError);
    expect(access.list('project-1')).toEqual([]);
  });

  it('asks for a folder outside any repository as it is', async () => {
    const plain = join(base, 'notes');
    mkdirSync(plain);
    const asked = user.nextQuestion();
    const obtained = access.obtain(request(plain), new AbortController().signal);
    const pending = await asked;

    expect(pending.question.path).toBe(plain);
    pending.answer('approve');
    await expect(obtained).resolves.toBe(plain);
  });

  it('cancels a waiting request when its signal aborts, and saves nothing', async () => {
    const other = makeRepo('obkio-mcp');
    const controller = new AbortController();
    const asked = user.nextQuestion();
    const obtained = access.obtain(request(other), controller.signal);
    const pending = await asked;

    controller.abort();

    await expect(obtained).rejects.toBeInstanceOf(FolderRequestCancelledError);
    pending.answer('approve');
    expect(access.list('project-1')).toEqual([]);
  });

  it('refuses a relative path and a path that does not exist', async () => {
    const signal = new AbortController().signal;

    await expect(access.obtain(request('obkio-mcp'), signal)).rejects.toBeInstanceOf(
      FolderPathError,
    );
    await expect(access.obtain(request(join(base, 'missing')), signal)).rejects.toBeInstanceOf(
      FolderPathError,
    );
    expect(user.asked).toEqual([]);
  });

  it('asks again for a removed folder', async () => {
    const other = makeRepo('obkio-mcp');
    const asked = user.nextQuestion();
    const first = access.obtain(request(other), new AbortController().signal);
    (await asked).answer('approve');
    await first;

    access.remove('project-1', other);
    const askedAgain = user.nextQuestion();
    void access.obtain(request(other), new AbortController().signal);

    expect(access.list('project-1')).toEqual([]);
    expect((await askedAgain).question.path).toBe(other);
  });
});
