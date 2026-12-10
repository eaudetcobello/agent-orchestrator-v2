import { describe, expect, it } from 'vitest';
import { taskEventRecord } from './taskEvent';

describe('taskEventRecord', () => {
  it('records a merge of the user with its commit', () => {
    const record = taskEventRecord(
      { kind: 'merge', taskId: 'TASK-3', cause: 'user' },
      { commit: 'abc123' },
    );

    expect(record).toEqual({
      action: 'merge',
      taskId: 'TASK-3',
      milestoneId: null,
      detail: 'Merged the task branch',
      error: null,
      cause: 'user',
      commit: 'abc123',
    });
  });

  it('records a merge of a sequence with its cause and commit', () => {
    const record = taskEventRecord(
      { kind: 'merge', taskId: 'TASK-4', cause: 'sequence' },
      { commit: 'def456' },
    );

    expect(record.cause).toBe('sequence');
    expect(record.commit).toBe('def456');
    expect(record.detail).toBe('Merged the task branch');
    expect(record.error).toBeNull();
  });

  it('records a failed merge with its error and no commit', () => {
    const record = taskEventRecord(
      { kind: 'merge', taskId: 'TASK-5', cause: 'user' },
      { error: 'Merge conflict in src/app.ts' },
    );

    expect(record.error).toBe('Merge conflict in src/app.ts');
    expect(record.commit).toBeNull();
    expect(record.action).toBe('merge');
  });

  it('keeps the wording of research and start entries, without a commit', () => {
    const research = taskEventRecord(
      { kind: 'research', taskId: 'TASK-6', cause: 'sequence' },
      { commit: null },
    );
    const start = taskEventRecord(
      { kind: 'start', taskId: 'TASK-6', cause: 'user' },
      { commit: null },
    );

    expect(research.detail).toBe('Started research');
    expect(start.detail).toBe('Started work');
    expect(research.commit).toBeNull();
  });
});
