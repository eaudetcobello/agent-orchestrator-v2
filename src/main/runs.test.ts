import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { query } from '@anthropic-ai/claude-agent-sdk';
import type { Run } from '../shared/types';
import { logRunEnded } from './worklog';
import { getRun, NoRunError, startRun, stopRun, whenEnded } from './runs';

vi.mock('@anthropic-ai/claude-agent-sdk', () => ({ query: vi.fn() }));
vi.mock('./claude', () => ({ stepOf: () => null }));
vi.mock('./db', () => ({
  endedByAppError: (reason: string) => reason,
  listSavedRuns: () => [],
  saveRun() {},
}));
vi.mock('./worklog', () => ({ logRunEnded: vi.fn() }));

/** A fake agent: it answers nothing, and ends when its run is aborted, `endDelayMs` after the abort. */
type FakeAgent = { messages: AsyncIterable<SDKMessage> };

function fakeAgent(signal: AbortSignal, endDelayMs: number): FakeAgent {
  const ended = new Promise<void>((resolve) => {
    signal.addEventListener('abort', () => setTimeout(resolve, endDelayMs));
  });

  async function next(): Promise<IteratorResult<SDKMessage>> {
    await ended;
    throw new Error('aborted');
  }

  return { messages: { [Symbol.asyncIterator]: () => ({ next }) } };
}

let endDelayMs = 0;

function useFakeAgents(): void {
  function fakeQuery(params: { prompt: unknown; options?: Options }): AsyncIterable<SDKMessage> {
    const signal = params.options?.abortController?.signal ?? new AbortController().signal;
    return fakeAgent(signal, endDelayMs).messages;
  }
  vi.mocked(query).mockImplementation(fakeQuery as unknown as typeof query);
}

let nextProject = 0;

/** Each test uses its own project, so runs of earlier tests never interfere. */
function begin(projectId: string): Run {
  return startRun({
    projectId,
    taskId: 'TASK-1',
    kind: 'work',
    cause: 'user',
    prompt: 'Work',
    options: {},
  });
}

describe('runs', () => {
  let projectId: string;

  beforeEach(() => {
    nextProject += 1;
    projectId = `project-${nextProject}`;
    endDelayMs = 0;
    useFakeAgents();
    vi.mocked(logRunEnded).mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives each run its own id and start time', () => {
    const run = begin(projectId);

    expect(run.id).not.toBe('');
    expect(run.startedAt).not.toBeNull();
    expect(run.stopRequested).toBe(false);
  });

  it('keeps a stopped run running until its agent ends, then marks it stopped', async () => {
    endDelayMs = 20;
    const run = begin(projectId);

    const stopping = stopRun(projectId, 'TASK-1', run.id);
    expect(stopping.state).toBe('running');
    expect(stopping.stopRequested).toBe(true);
    expect(getRun(projectId, 'TASK-1')?.state).toBe('running');
    expect(logRunEnded).not.toHaveBeenCalled();

    const ended = await whenEnded(projectId, 'TASK-1');
    expect(ended.state).toBe('stopped');
    expect(logRunEnded).toHaveBeenCalledTimes(1);
  });

  it('refuses a late stop meant for an earlier run, leaving the retry running', async () => {
    const first = begin(projectId);
    stopRun(projectId, 'TASK-1', first.id);
    await whenEnded(projectId, 'TASK-1');
    const retry = begin(projectId);

    expect(() => stopRun(projectId, 'TASK-1', first.id)).toThrow(NoRunError);
    expect(getRun(projectId, 'TASK-1')).toMatchObject({
      id: retry.id,
      state: 'running',
      stopRequested: false,
    });
  });

  it('marks a run stopped when its agent does not end in time', async () => {
    vi.useFakeTimers();
    endDelayMs = 60_000;
    const run = begin(projectId);

    stopRun(projectId, 'TASK-1', run.id);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(getRun(projectId, 'TASK-1')?.state).toBe('stopped');
  });
});
