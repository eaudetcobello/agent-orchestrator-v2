import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Run } from '../shared/types';
import { listSavedRuns, listTaskWorkLog, open, saveRun } from './db';

const folders: string[] = [];

function databasePath(): string {
  const folder = mkdtempSync(join(tmpdir(), 'orchestrator-db-'));
  folders.push(folder);
  return join(folder, 'app.db');
}

function workRun(state: Run['state'], step: string): Run {
  return {
    id: 'run-1',
    projectId: 'project-1',
    taskId: 'TASK-2',
    kind: 'work',
    startedAt: null,
    stopRequested: false,
    state,
    step,
    sessionId: 'session-1',
    error: null,
    branch: 'task-2-branch',
    ask: null,
  };
}

afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

describe('saved runs', () => {
  it('fail a run left running when the app closed, with its last step, and log it', () => {
    const path = databasePath();
    const first = open(path);
    saveRun(workRun('running', 'Bash: npm test'));
    first.close();

    const reopened = open(path);
    const [run] = listSavedRuns('project-1');
    const [entry] = listTaskWorkLog('project-1', 'TASK-2');
    reopened.close();

    expect(run.state).toBe('failed');
    expect(run.error).toBe('The app closed while the agent was running. Last step: Bash: npm test');
    expect(run.sessionId).toBe('session-1');
    expect(entry.action).toBe('runEnded');
    expect(entry.detail).toBe('Work failed');
    expect(entry.error).toBe(run.error);
  });

  it('keep a run that ended as it was', () => {
    const path = databasePath();
    const first = open(path);
    saveRun(workRun('done', 'Committed'));
    first.close();

    const reopened = open(path);
    const [run] = listSavedRuns('project-1');
    const entries = listTaskWorkLog('project-1', 'TASK-2');
    reopened.close();

    expect(run.state).toBe('done');
    expect(run.error).toBeNull();
    expect(entries).toHaveLength(0);
  });
});
