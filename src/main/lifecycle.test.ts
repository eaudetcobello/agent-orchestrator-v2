import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project, Run } from '../shared/types';
import { type BacklogTaskDetail, getTask } from './backlog';
import { taskChats } from './chat';
import { mergeTask, sequenceSteps, taskChanges } from './lifecycle';
import { getRun, startRun } from './runs';
import { mergeWorktree } from './worktree';

vi.mock('./backlog', () => ({ getTask: vi.fn(), listTasks: async () => [] }));
vi.mock('./chat', () => ({ taskChats: vi.fn() }));
vi.mock('./db', () => ({ findProject: () => null }));
vi.mock('./runs', () => ({ getRun: vi.fn(), startRun: vi.fn() }));
vi.mock('./worktree', () => ({
  listWorktrees: async () => [],
  currentBranch: async () => 'main',
  hasCommit: async () => true,
  branchChanges: async () => ({ commits: ['Sort mail'], diff: '' }),
  mergeWorktree: vi.fn(),
}));

const project: Project = { id: 'p', name: 'Inbox', path: '/repo' };
const task: BacklogTaskDetail = {
  id: 'TASK-1',
  title: 'Sort mail',
  status: 'In Progress',
  dependencies: [],
  parentTaskId: null,
  milestone: null,
  isReady: true,
  hasPlan: true,
  planApproved: false,
  planDisapproved: false,
  description: null,
  implementationPlan: 'Sort mail by date.',
  acceptanceCriteria: [],
  finalSummary: null,
};
const done: Run = {
  id: 'run-1',
  projectId: project.id,
  taskId: task.id,
  kind: 'work',
  startedAt: null,
  stopRequested: false,
  state: 'done',
  step: '',
  error: null,
  sessionId: null,
  ask: null,
  branch: 'inbox',
};

describe('pending work in a sequence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getTask).mockResolvedValue(task);
    vi.mocked(getRun).mockReturnValue(done);
    vi.mocked(taskChats).mockReturnValue({});
  });

  it('rechecks changes chat before merging and keeps the pending diff readable', async () => {
    const step = sequenceSteps.work;
    expect(await step.start(project, task.id)).toEqual(done);
    vi.mocked(taskChats).mockReturnValue({ changes: true });

    await expect(step.finish?.(project, done)).rejects.toThrow('changes chat');
    await expect(mergeTask(project, task.id, 'user')).rejects.toThrow('changes chat');
    await expect(taskChanges(project, task.id, null)).resolves.toMatchObject({
      branch: 'inbox',
      commits: ['Sort mail'],
      merge: null,
    });
    expect(mergeWorktree).not.toHaveBeenCalled();
    expect(startRun).not.toHaveBeenCalled();
  });

  it('does not merge a different branch if the last run changes', async () => {
    vi.mocked(getRun).mockReturnValue({ ...done, branch: 'other' });
    await expect(sequenceSteps.work.finish?.(project, done)).rejects.toThrow(
      'changed before merge',
    );
    expect(mergeWorktree).not.toHaveBeenCalled();
  });
});
