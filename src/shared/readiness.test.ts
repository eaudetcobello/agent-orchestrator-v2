import { describe, expect, it } from 'vitest';
import { taskReadiness, unfinishedPrerequisites } from './readiness';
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
    projectId: 'project',
    taskId: 'TASK-1',
    kind: 'work',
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
      merge: 'The task has no done work run to merge.',
    });
  });

  it('refuses review and start without a plan, but allows research', () => {
    const readiness = taskReadiness(task({ hasPlan: false, planApproved: false }), null);

    expect(readiness.research).toBeNull();
    expect(readiness.review).toBe('The task has no plan. Research it first.');
    expect(readiness.start).toBe('The task has no plan. Research it first.');
  });

  it('refuses start of a plan that is not approved, edited since its approval included', () => {
    const readiness = taskReadiness(task({ planApproved: false }), undefined);

    expect(readiness.review).toBeNull();
    expect(readiness.start).toBe('The plan is not approved. Review it first.');
  });

  it('refuses start of a disapproved plan', () => {
    const disapproved = task({ planApproved: false, planDisapproved: true });

    expect(taskReadiness(disapproved, undefined).start).toBe(
      'The plan is not approved. Review it first.',
    );
  });

  it('ignores unfinished dependencies', () => {
    const blocked = task({ dependencies: ['TASK-2'], isReady: false });

    expect(taskReadiness(blocked, undefined).start).toBeNull();
  });

  it('refuses every run action while an agent runs on the task', () => {
    const readiness = taskReadiness(task(), run({ kind: 'research', state: 'running' }));

    expect(readiness.research).toBe('An agent is running on the task.');
    expect(readiness.review).toBe('An agent is running on the task.');
    expect(readiness.start).toBe('An agent is running on the task.');
    expect(readiness.merge).not.toBeNull();
  });

  it('allows merge of a done work run with a branch, and refuses research until it is merged', () => {
    const readiness = taskReadiness(task(), run({ branch: 'TASK-1-a-task' }));

    expect(readiness.merge).toBeNull();
    expect(readiness.research).toBe('Merge TASK-1-a-task before researching again.');
    expect(readiness.start).toBeNull();
  });

  it('refuses merge of a failed work run or a merged one', () => {
    const failed = run({ state: 'failed', branch: 'TASK-1-a-task' });
    const merged = run({ branch: null });

    expect(taskReadiness(task(), failed).merge).not.toBeNull();
    expect(taskReadiness(task(), merged).merge).not.toBeNull();
    expect(taskReadiness(task(), failed).research).toBeNull();
  });
});
