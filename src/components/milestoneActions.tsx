import { ClipboardCheckIcon, PlayIcon, SearchIcon } from 'lucide-react';
import { isDone } from '../shared/types';
import type { BacklogTask, Milestone, RunKind, Sequence } from '../shared/types';
import { inDependencyOrder } from '../order';
import type { BarAction } from './ActionBar';
import type { ProgressStatus } from './ProgressCard';

/** What the action bar can ask the app to do. */
export type BarHandlers = {
  /** Starts runs of one kind on the tasks, in this order. */
  onSequence: (kind: RunKind, taskIds: string[]) => void;
  /** Opens the plan view of each task in turn, in this order. */
  onReviewAll: (taskIds: string[]) => void;
};

const BUSY = 'Another sequence is running';

function list(ids: string[]): string {
  return ids.join(', ');
}

/** The bar actions of a milestone: Research, Review and Work on its tasks that are not Done, in dependency order. Research takes the tasks without a plan, Review the tasks with one, Work all of them and needs a plan on each. */
export function milestoneActions(
  tasks: BacklogTask[],
  milestone: Milestone,
  sequence: Sequence | null,
  handlers: BarHandlers,
): BarAction[] {
  const open = tasks.filter((task) => task.milestone?.id === milestone.id && !isDone(task.status));
  const hasPlan = new Map(open.map((task) => [task.id, task.hasPlan]));
  const ids = inDependencyOrder(tasks, hasPlan.keys());
  const unplanned = ids.filter((id) => !hasPlan.get(id));
  const planned = ids.filter((id) => hasPlan.get(id));
  const busy = sequence?.state === 'running';

  let researchTitle = `Plans ${list(unplanned)} one after another`;
  if (busy) {
    researchTitle = BUSY;
  } else if (unplanned.length === 0) {
    researchTitle = 'Every open task of the milestone has a plan';
  }

  let workTitle = `Works on ${list(ids)} one after another and merges each one`;
  if (busy) {
    workTitle = BUSY;
  } else if (ids.length === 0) {
    workTitle = 'Every task of the milestone is Done';
  } else if (unplanned.length > 0) {
    workTitle = `${list(unplanned)} ${unplanned.length === 1 ? 'has' : 'have'} no plan`;
  }

  return [
    {
      id: 'research',
      label: 'Research this milestone',
      icon: <SearchIcon />,
      disabled: busy || unplanned.length === 0,
      title: researchTitle,
      onClick: () => handlers.onSequence('research', unplanned),
    },
    {
      id: 'review',
      label: 'Review this milestone',
      icon: <ClipboardCheckIcon />,
      disabled: planned.length === 0,
      title:
        planned.length === 0
          ? 'No open task of the milestone has a plan'
          : `Opens the plan of ${list(planned)} one after another`,
      onClick: () => handlers.onReviewAll(planned),
    },
    {
      id: 'work',
      label: 'Work on this milestone',
      icon: <PlayIcon />,
      disabled: busy || ids.length === 0 || unplanned.length > 0,
      title: workTitle,
      onClick: () => handlers.onSequence('work', ids),
    },
  ];
}

const PICK = 'Choose a milestone in the filter menu to run its tasks';

function doNothing(): void {}

/** The bar actions outside the milestone view: the same buttons, disabled, with a tooltip that says to choose a milestone. */
export function noMilestoneActions(): BarAction[] {
  return [
    {
      id: 'research',
      label: 'Research this milestone',
      icon: <SearchIcon />,
      disabled: true,
      title: PICK,
      onClick: doNothing,
    },
    {
      id: 'review',
      label: 'Review this milestone',
      icon: <ClipboardCheckIcon />,
      disabled: true,
      title: PICK,
      onClick: doNothing,
    },
    {
      id: 'work',
      label: 'Work on this milestone',
      icon: <PlayIcon />,
      disabled: true,
      title: PICK,
      onClick: doNothing,
    },
  ];
}

const VERBS: Record<RunKind, { doing: string; noun: string }> = {
  research: { doing: 'Researching', noun: 'Research' },
  work: { doing: 'Working on', noun: 'Work' },
};

/** The progress line of a sequence: `Researching task 2/5 · TASK-3` while it runs, then how it ended. */
export function sequenceStatus(sequence: Sequence, onStop: () => void): ProgressStatus {
  const { doing, noun } = VERBS[sequence.kind];
  const total = sequence.taskIds.length;
  const at = `task ${Math.min(sequence.index + 1, total)}/${total}`;
  const taskId = sequence.taskIds[sequence.index];

  switch (sequence.state) {
    case 'running':
      return { text: `${doing} ${at} · ${taskId}`, busy: true, onStop };
    case 'done':
      return { text: `${noun} done: ${total} ${total === 1 ? 'task' : 'tasks'}`, busy: false };
    case 'stopped':
      return { text: `${noun} stopped at ${at} · ${taskId}`, busy: false };
    case 'failed':
      return {
        text: `${noun} failed at ${at}: ${sequence.error ?? ''}`,
        busy: false,
        failed: true,
        detail: sequence.error ?? undefined,
      };
  }
}
