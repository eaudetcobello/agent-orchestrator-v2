import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { BacklogTask, Run } from '../shared/types';
import { RunStatus } from './TaskNode';

const task: BacklogTask = {
  id: 'TASK-1',
  title: 'A task',
  status: 'In Progress',
  dependencies: [],
  parentTaskId: null,
  isReady: true,
  hasPlan: true,
  planApproved: true,
  planDisapproved: false,
  milestone: null,
};

function run(fields: Partial<Run> = {}): Run {
  return {
    id: 'run-1',
    projectId: 'project',
    taskId: task.id,
    kind: 'work',
    state: 'running',
    startedAt: '2026-12-11T15:04:05.000Z',
    stopRequested: false,
    step: 'Reading files',
    sessionId: null,
    error: null,
    branch: null,
    ask: null,
    ...fields,
  };
}

function render(value: Run): string {
  return renderToStaticMarkup(<RunStatus task={task} run={value} showChangesOnly={false} />);
}

describe('RunStatus', () => {
  it('shows when the run started and offers Stop while it runs', () => {
    const value = run();
    const html = render(value);
    const time = new Date(value.startedAt!).toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
    });

    expect(html).toContain(`Work started at ${time}`);
    expect(html).toContain('Reading files');
    expect(html).toContain('>Stop</button>');
  });

  it('shows Stopping without Stop after a stop request, then stopped when the run ends', () => {
    const stopping = render(run({ stopRequested: true }));

    expect(stopping).toContain('Stopping work...');
    expect(stopping).toContain('The agent is ending. Changes made so far stay in place.');
    expect(stopping).not.toContain('>Stop</button>');

    const stopped = render(run({ stopRequested: true, state: 'stopped' }));
    expect(stopped).toContain('Work stopped');
    expect(stopped).not.toContain('Stopping work...');
  });
});
