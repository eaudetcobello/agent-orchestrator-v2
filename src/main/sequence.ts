import type { Project, Run, RunKind, RunState, Sequence } from '../shared/types';
import type { SequenceStep } from './lifecycle';
import { sequenceSteps } from './lifecycle';
import { getRun, isRunning, stopRun, whenEnded } from './runs';

/** Thrown when a sequence starts while another one runs in the project. */
export class SequenceBusyError extends Error {
  constructor() {
    super('A sequence is already running');
    this.name = 'SequenceBusyError';
  }
}

/** Thrown when a stop finds no running sequence. */
export class NoSequenceError extends Error {
  constructor() {
    super('No sequence is running');
    this.name = 'NoSequenceError';
  }
}

/** Project id to the last sequence of that project. */
const sequences = new Map<string, Sequence>();

let notifySequenceChanged: (sequence: Sequence) => void = () => {};

/** Sets the function told about each change of a sequence. */
export function onSequenceChanged(listener: (sequence: Sequence) => void): void {
  notifySequenceChanged = listener;
}

/** The last sequence of a project, null without one. */
export function getSequence(projectId: string): Sequence | null {
  const sequence = sequences.get(projectId);
  return sequence ? copySequence(sequence) : null;
}

/** Starts runs of one kind on tasks of a project, one after another, and returns the sequence at once. Throws SequenceBusyError while a sequence runs. */
export function startSequence(project: Project, kind: RunKind, taskIds: string[]): Sequence {
  if (sequences.get(project.id)?.state === 'running') {
    throw new SequenceBusyError();
  }

  const sequence: Sequence = {
    projectId: project.id,
    kind,
    taskIds: [...new Set(taskIds)],
    index: 0,
    state: 'running',
    error: null,
  };
  sequences.set(project.id, sequence);
  emit(sequence);
  void driveSequence(project, sequence, sequenceSteps[kind]);
  return copySequence(sequence);
}

/** Stops the running sequence of a project and the run of its current task. Throws NoSequenceError when none runs. */
export function stopSequence(projectId: string): Sequence {
  const sequence = sequences.get(projectId);
  if (sequence?.state !== 'running') {
    throw new NoSequenceError();
  }

  endSequence(sequence, 'stopped', null);
  stopTaskRun(projectId, sequence.taskIds[sequence.index]);
  return copySequence(sequence);
}

/** Forgets the sequence of a removed project, stopping it first. */
export function forgetSequence(projectId: string): void {
  if (sequences.get(projectId)?.state === 'running') {
    stopSequence(projectId);
  }
  sequences.delete(projectId);
}

/** Runs the steps until the last task, a failure or a stop. Each task starts once the run of the previous one is done. It never rejects. */
async function driveSequence(
  project: Project,
  sequence: Sequence,
  step: SequenceStep,
): Promise<void> {
  for (; sequence.index < sequence.taskIds.length; sequence.index++) {
    if (sequence.state !== 'running') {
      return;
    }

    const taskId = sequence.taskIds[sequence.index];
    emit(sequence);

    let run: Run | null;
    try {
      run = await step.start(project, taskId);
    } catch (error) {
      return endSequence(sequence, 'failed', `${taskId}: ${errorMessage(error)}`);
    }
    if (run === null) {
      continue;
    }

    // A stop that came while the run was starting ends the run too.
    if (sequence.state !== 'running') {
      return stopTaskRun(project.id, taskId);
    }

    const ended = await whenEnded(project.id, taskId);
    if (sequence.state !== 'running') {
      return;
    }
    if (ended.state === 'stopped') {
      return endSequence(sequence, 'stopped', null);
    }
    if (ended.state !== 'done') {
      return endSequence(sequence, 'failed', `${taskId}: ${ended.error ?? 'The run failed'}`);
    }

    try {
      await step.finish?.(project, ended);
    } catch (error) {
      return endSequence(sequence, 'failed', `${taskId}: ${errorMessage(error)}`);
    }
  }

  if (sequence.state === 'running') {
    endSequence(sequence, 'done', null);
  }
}

function endSequence(
  sequence: Sequence,
  state: Exclude<RunState, 'running'>,
  error: string | null,
): void {
  // A stopped sequence keeps its state when its pending step fails afterwards.
  if (sequence.state !== 'running') {
    return;
  }
  sequence.state = state;
  sequence.error = error;
  emit(sequence);
}

function stopTaskRun(projectId: string, taskId: string): void {
  const run = getRun(projectId, taskId);
  if (run !== null && isRunning(projectId, taskId)) {
    stopRun(projectId, taskId, run.id);
  }
}

function emit(sequence: Sequence): void {
  // An older sequence of the project never replaces the current one on screen.
  if (sequences.get(sequence.projectId) !== sequence) {
    return;
  }
  notifySequenceChanged(copySequence(sequence));
}

function copySequence(sequence: Sequence): Sequence {
  return { ...sequence, taskIds: [...sequence.taskIds] };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
