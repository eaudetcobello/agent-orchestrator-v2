import type { NodeProps } from '@xyflow/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { BacklogTask, Run } from '../shared/types';
import { RunStatus, TaskNode, type TaskNodeType } from './TaskNode';

vi.mock('@xyflow/react', () => ({
  Handle: () => null,
  Position: { Left: 'left', Right: 'right' },
}));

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

function renderNode(taskFields: Partial<BacklogTask> = {}, value?: Run): string {
  const props = {
    data: { task: { ...task, ...taskFields }, run: value },
  } as NodeProps<TaskNodeType>;
  return renderToStaticMarkup(<TaskNode {...props} />);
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

describe('TaskNode actions', () => {
  it('shows one primary button for the current plan state', () => {
    const research = renderNode({ hasPlan: false, planApproved: false });
    expect(research).toContain('Create plan');
    expect(research).not.toContain('Review plan');
    expect(research).not.toContain('Start work');

    const review = renderNode({ planApproved: false });
    expect(review).toContain('Review plan');
    expect(review).not.toContain('Create plan');
    expect(review).not.toContain('Start work');

    const start = renderNode();
    expect(start).toContain('Start work');
    expect(start).not.toContain('Create plan');
    expect(start).not.toContain('Review plan');
  });

  it('keeps Stop, Answer and changes in the run status line', () => {
    const running = renderNode({}, run());
    expect(running).toContain('>Stop</button>');
    expect(running).not.toContain('Start work');

    const asking = renderNode(
      {},
      run({
        ask: {
          id: 'ask-1',
          kind: 'questions',
          questions: [
            {
              question: 'Which approach?',
              header: 'Approach',
              options: [{ label: 'First', description: 'Use the first approach' }],
              multiSelect: false,
            },
          ],
        },
      }),
    );
    expect(asking).toContain('>Answer</button>');
    expect(asking).not.toContain('Start work');

    const changes = renderNode({}, run({ state: 'done', branch: 'TASK-1-a-task' }));
    expect(changes).toContain('>Merge</button>');
    expect(changes).not.toContain('Start work');
  });

  it('always offers the overflow menu and no primary action for a Done task', () => {
    const html = renderNode({ status: 'Done' });

    expect(html).toContain('aria-label="More actions"');
    expect(html).not.toContain('Create plan');
    expect(html).not.toContain('Review plan');
    expect(html).not.toContain('Start work');
  });
});
