import { describe, expect, it } from 'vitest';
import { clearFinished, followProgress, newestFirst } from './progress';
import type { LiveProgress } from './progress';
import type { Run, RunState, Sequence } from './shared/types';

function run(taskId: string, state: RunState): Run {
  return {
    id: `run-${taskId}`,
    projectId: 'p',
    taskId,
    kind: 'work',
    startedAt: null,
    stopRequested: false,
    state,
    step: '',
    sessionId: null,
    error: null,
    branch: null,
    ask: null,
  };
}

function sequence(state: RunState, index = 0): Sequence {
  return { projectId: 'p', kind: 'work', taskIds: ['T-1', 'T-2'], index, state, error: null };
}

function live(change: Partial<LiveProgress>): LiveProgress {
  return { sequence: null, runs: [], chats: [], ...change };
}

const chat = {
  key: 'task:T-1',
  label: 'Task · One',
  activity: null,
  target: { subject: { kind: 'task' as const, id: 'T-1' }, title: 'One' },
  asking: false,
};

describe('followProgress', () => {
  it('adds a started run on top and keeps its line once it ends', () => {
    let items = followProgress([], live({ runs: [run('T-1', 'running')] }));
    items = followProgress(items, live({ runs: [run('T-1', 'running'), run('T-2', 'running')] }));
    items = followProgress(items, live({ runs: [run('T-1', 'done'), run('T-2', 'running')] }));

    const keys = newestFirst(items).map((item) => item.key);
    expect(keys).toEqual(['run:T-2', 'run:T-1']);
    expect(items.find((item) => item.key === 'run:T-1')).toMatchObject({ run: { state: 'done' } });
  });

  it('moves a task that runs again to the top', () => {
    let items = followProgress([], live({ runs: [run('T-1', 'running')] }));
    items = followProgress(items, live({ runs: [run('T-1', 'done'), run('T-2', 'running')] }));
    items = followProgress(items, live({ runs: [run('T-1', 'running'), run('T-2', 'running')] }));

    expect(newestFirst(items).map((item) => item.key)).toEqual(['run:T-1', 'run:T-2']);
  });

  it('ignores runs that ended before the card saw them', () => {
    expect(followProgress([], live({ runs: [run('T-1', 'done')] }))).toEqual([]);
  });

  it('updates the line of a sequence and adds a line when it starts again', () => {
    let items = followProgress([], live({ sequence: sequence('running') }));
    items = followProgress(items, live({ sequence: sequence('done', 2) }));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ sequence: { state: 'done' } });

    items = followProgress(items, live({ sequence: sequence('running') }));
    expect(items).toHaveLength(2);
  });

  it('marks a chat as no longer answering once it leaves the live chats', () => {
    let items = followProgress([], live({ chats: [chat] }));
    items = followProgress(items, live({ chats: [{ ...chat, activity: 'Read a.ts' }] }));
    expect(items[0]).toMatchObject({ answering: true, activity: 'Read a.ts' });

    items = followProgress(items, live({}));
    expect(items[0]).toMatchObject({ answering: false, activity: null });
  });

  it('follows a chat that asks the user and stops asking once its answer ends', () => {
    let items = followProgress([], live({ chats: [chat] }));
    items = followProgress(items, live({ chats: [{ ...chat, asking: true }] }));
    expect(items[0]).toMatchObject({ answering: true, asking: true });

    items = followProgress(items, live({}));
    expect(items[0]).toMatchObject({ answering: false, asking: false });
  });

  it('keeps the lines that still run when cleared', () => {
    let items = followProgress([], live({ runs: [run('T-1', 'running'), run('T-2', 'running')] }));
    items = followProgress(items, live({ runs: [run('T-1', 'done'), run('T-2', 'running')] }));

    expect(clearFinished(items).map((item) => item.key)).toEqual(['run:T-2']);
  });
});
