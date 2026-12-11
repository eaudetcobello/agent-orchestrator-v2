import { describe, expect, it } from 'vitest';
import { pendingBranch, primaryAction, taskReadiness, unfinishedPrerequisites } from './readiness';
import type { BacklogTask, Run } from './types';

function task(fields: Partial<BacklogTask> = {}): BacklogTask {
  return {
    id: 'TASK-1',
    title: 'A task',
    status: 'To Do',
    dependencies: [],
    parentTaskId: null,
    isReady: true,
    hasPlan: true,
    planApproved: true,
    planDisapproved: false,
    milestone: null,
    ...fields,
  };
}

function run(fields: Partial<Run> = {}): Run {
  return {
    id: 'run-1',
    projectId: 'project',
    taskId: 'TASK-1',
    kind: 'work',
    startedAt: null,
    stopRequested: false,
    state: 'done',
    step: '',
    sessionId: null,
    error: null,
    branch: null,
    ask: null,
    ...fields,
  };
}

describe('unfinishedPrerequisites', () => {
  it('keeps direct unfinished tasks in dependency order across milestones', () => {
    const organize = task({
      dependencies: ['task-3', 'TASK-4', 'TASK-2'],
      milestone: { id: 'm-1', title: 'Inbox' },
    });
    const rules = task({ id: 'TASK-2', title: 'Choose rules', dependencies: ['TASK-5'] });
    const mail = task({ id: 'TASK-3', title: 'Review messages', status: 'In Progress' });
    const done = task({ id: 'TASK-4', status: 'Done' });
    const account = task({ id: 'TASK-5', title: 'Choose account' });

    const tasks = [organize, rules, mail, done, account];

    expect(unfinishedPrerequisites(tasks, organize.id)).toEqual([mail, rules]);
    expect(unfinishedPrerequisites(tasks, rules.id)).toEqual([account]);
    expect(unfinishedPrerequisites(tasks, mail.id)).toEqual([]);
  });

  it('never links a task to itself or to an unknown task', () => {
    const current = task({ dependencies: ['TASK-1', 'TASK-99'] });
    expect(unfinishedPrerequisites([current], current.id)).toEqual([]);
  });
});

describe('taskReadiness', () => {
  it('allows research, review and start of a task with an approved plan and no run', () => {
    expect(taskReadiness(task(), undefined)).toEqual({
      research: null,
      review: null,
      start: null,
      merge: { taskId: 'TASK-1', reason: 'noBranch', message: expect.any(String) },
    });
  });

  it('refuses review and start without a plan, but allows research', () => {
    const readiness = taskReadiness(task({ hasPlan: false, planApproved: false }), null);

    expect(readiness.research).toBeNull();
    expect(readiness.review?.reason).toBe('noPlan');
    expect(readiness.start?.reason).toBe('noPlan');
  });

  it('refuses start of a plan that is not approved, edited since its approval included', () => {
    const readiness = taskReadiness(task({ planApproved: false }), undefined);

    expect(readiness.review).toBeNull();
    expect(readiness.start?.reason).toBe('approval');
  });

  it('refuses start of a disapproved plan', () => {
    const disapproved = task({ planApproved: false, planDisapproved: true });

    expect(taskReadiness(disapproved, undefined).start?.reason).toBe('approval');
  });

  it('ignores unfinished dependencies', () => {
    const blocked = task({ dependencies: ['TASK-2'], isReady: false });

    expect(taskReadiness(blocked, undefined).start).toBeNull();
  });

  it('refuses every run action while an agent runs on the task', () => {
    const readiness = taskReadiness(task(), run({ kind: 'research', state: 'running' }));

    expect(readiness.research?.reason).toBe('running');
    expect(readiness.review?.reason).toBe('running');
    expect(readiness.start?.reason).toBe('running');
    expect(readiness.merge).not.toBeNull();
  });

  it('keeps research and start refused while a stop is pending', () => {
    const readiness = taskReadiness(task(), run({ state: 'running', stopRequested: true }));

    expect(readiness.research?.reason).toBe('running');
    expect(readiness.start?.reason).toBe('running');
  });

  it('allows merge of a done work run with a branch, and refuses research until it is merged', () => {
    const readiness = taskReadiness(task(), run({ branch: 'TASK-1-a-task' }));

    expect(readiness.merge).toBeNull();
    expect(readiness.research?.reason).toBe('unmerged');
    expect(readiness.start).toBeNull();
  });

  it('refuses merge of a failed work run or a merged one', () => {
    const failed = run({ state: 'failed', branch: 'TASK-1-a-task' });
    const merged = run({ branch: null });

    expect(taskReadiness(task(), failed).merge).not.toBeNull();
    expect(taskReadiness(task(), merged).merge).not.toBeNull();
    expect(taskReadiness(task(), failed).research).toBeNull();
  });

  it('clears plan chat restrictions without waiting for sequence prerequisites', () => {
    const current = task({ dependencies: ['TASK-2'], isReady: false });
    const tasks = [current, task({ id: 'TASK-2', title: 'Choose account' })];
    const active = taskReadiness(current, null, { plan: true });

    expect(active.start).toMatchObject({ taskId: current.id, reason: 'planChat' });
    expect(active.research).toEqual(active.start);
    expect(active.review).toBeNull();
    expect(taskReadiness(current, null, { plan: false }).start).toBeNull();
    expect(unfinishedPrerequisites(tasks, current.id)[0].title).toBe('Choose account');
  });

  it('keeps the branch visible while changes chat prevents Start and Merge', () => {
    const done = run({ branch: 'inbox' });
    const active = taskReadiness(task(), done, { changes: true });

    expect(active.merge?.reason).toBe('changesChat');
    expect(active.start).toEqual(active.merge);
    expect(active.review).toBeNull();
    expect(active.research?.reason).toBe('unmerged');
    expect(pendingBranch(done)).toBe('inbox');
    expect(taskReadiness(task(), done, { changes: false }).merge).toBeNull();
  });

  it('only applies chat restrictions to actions that share the session or worktree', () => {
    expect(taskReadiness(task(), null, { changes: true }).research).toBeNull();
    expect(taskReadiness(task(), run({ branch: 'inbox' }), { plan: true }).merge).toBeNull();
    const unapproved = task({ planApproved: false });
    expect(taskReadiness(unapproved, null, { plan: true }).start?.reason).toBe('planChat');
    expect(taskReadiness(unapproved, null).start?.reason).toBe('approval');
  });
});

describe('primaryAction', () => {
  it('creates a plan when the task has none', () => {
    expect(primaryAction(task({ hasPlan: false, planApproved: false }), null)).toBe('research');
  });

  it('reviews a plan that is not approved, even a disapproved one', () => {
    expect(primaryAction(task({ planApproved: false }), null)).toBe('review');
    expect(primaryAction(task({ planApproved: false, planDisapproved: true }), null)).toBe(
      'review',
    );
  });

  it('starts work once the plan is approved', () => {
    expect(primaryAction(task(), null)).toBe('start');
    expect(primaryAction(task(), run({ kind: 'research' }))).toBe('start');
  });

  it('stops a running agent and answers one that asks', () => {
    expect(primaryAction(task(), run({ state: 'running' }))).toBe('stop');

    const ask: Run['ask'] = { id: 'ask-1', kind: 'folder', path: '/tmp', reason: 'Read it' };
    expect(primaryAction(task(), run({ state: 'running', ask }))).toBe('answer');
  });

  it('shows the changes of finished work before anything else', () => {
    expect(primaryAction(task({ status: 'Done' }), run({ branch: 'task/TASK-1' }))).toBe('changes');
  });

  it('offers nothing once the task is Done', () => {
    expect(primaryAction(task({ status: 'Done' }), run())).toBeNull();
  });
});
