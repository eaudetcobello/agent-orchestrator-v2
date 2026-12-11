import {
  ClipboardCheckIcon,
  GitMergeIcon,
  MessageSquareIcon,
  PlayIcon,
  SearchIcon,
} from 'lucide-react';
import { isDone } from '../shared/types';
import type { BacklogTask, Milestone, Run, RunKind, Sequence } from '../shared/types';
import { pendingBranch, taskReadiness } from '../shared/readiness';
import type { TaskChats } from '../shared/readiness';
import { inDependencyOrder } from '../order';
import type { BarAction } from './ActionBar';
import type { ProgressStatus } from './ProgressCard';

/** What the action bar can ask the app to do. */
export type BarHandlers = {
  /** Starts runs of one kind on the tasks, in this order. */
  onSequence: (kind: RunKind, taskIds: string[]) => void;
  /** Opens the plan view of each task in turn, in this order. */
  onReviewAll: (taskIds: string[]) => void;
  /** Opens the chat about the milestone. */
  onChat: (milestone: Milestone) => void;
  /** Asks the milestone chat to open the pull request of the milestone branch, and opens that chat. */
  onOpenPr: (milestone: Milestone) => void;
};

const BUSY = 'Another sequence is running';

function list(ids: string[]): string {
  return ids.join(', ');
}

/** Why the tasks refuse an action, each refusal after the tasks that give it, or null when every task allows it. */
function refusals(
  ids: string[],
  action: 'research' | 'start',
  tasks: Map<string, BacklogTask>,
  runs: Record<string, Run>,
  chats: Record<string, TaskChats>,
): string | null {
  const byReason = new Map<string, string[]>();
  for (const id of ids) {
    const task = tasks.get(id);
    if (!task) {
      continue;
    }
    // A sequence merges pending work without starting another run.
    const step = action === 'start' && pendingBranch(runs[id]) !== null ? 'merge' : action;
    const refusal = taskReadiness(task, runs[id], chats[id])[step];
    if (refusal !== null) {
      const reason = refusal.message;
      byReason.set(reason, [...(byReason.get(reason) ?? []), id]);
    }
  }
  if (byReason.size === 0) {
    return null;
  }

  const parts: string[] = [];
  for (const [reason, reasonIds] of byReason) {
    parts.push(`${list(reasonIds)}: ${reason}`);
  }
  return parts.join(' ');
}

/** The bar actions of a milestone: Chat about it, then Research, Review and Work on its tasks that are not Done, in dependency order, then Open its PR. Research takes the tasks without a plan, Review the tasks with one, Work all of them. Research and Work are disabled while a task's readiness refuses them. Open PR is disabled until a task of the milestone is Done, so merged into the milestone branch. */
export function milestoneActions(
  tasks: BacklogTask[],
  runs: Record<string, Run>,
  chats: Record<string, TaskChats>,
  milestone: Milestone,
  sequence: Sequence | null,
  handlers: BarHandlers,
): BarAction[] {
  const open = tasks.filter((task) => task.milestone?.id === milestone.id && !isDone(task.status));
  const byId = new Map(open.map((task) => [task.id, task]));
  const ids = inDependencyOrder(tasks, byId.keys());
  const unplanned = ids.filter((id) => !byId.get(id)?.hasPlan);
  const planned = ids.filter((id) => byId.get(id)?.hasPlan);
  const busy = sequence?.state === 'running';
  const merged = tasks.some((task) => task.milestone?.id === milestone.id && isDone(task.status));

  const researchRefusal = refusals(unplanned, 'research', byId, runs, chats);
  let researchTitle = `Plans ${list(unplanned)} one after another`;
  if (busy) {
    researchTitle = BUSY;
  } else if (unplanned.length === 0) {
    researchTitle = 'Every open task of the milestone has a plan';
  } else if (researchRefusal !== null) {
    researchTitle = researchRefusal;
  }

  const workRefusal = refusals(ids, 'start', byId, runs, chats);
  let workTitle = `Works on ${list(ids)} one after another and merges each one`;
  if (busy) {
    workTitle = BUSY;
  } else if (ids.length === 0) {
    workTitle = 'Every task of the milestone is Done';
  } else if (workRefusal !== null) {
    workTitle = workRefusal;
  }

  return [
    {
      id: 'chat',
      label: 'Chat about this milestone',
      icon: <MessageSquareIcon />,
      title: 'Opens a chat with an agent about the milestone and its tasks',
      onClick: () => handlers.onChat(milestone),
    },
    {
      id: 'research',
      label: 'Research this milestone',
      icon: <SearchIcon />,
      disabled: busy || unplanned.length === 0 || researchRefusal !== null,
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
      disabled: busy || ids.length === 0 || workRefusal !== null,
      title: workTitle,
      onClick: () => handlers.onSequence('work', ids),
    },
    {
      id: 'pr',
      label: 'Open milestone PR',
      icon: <GitMergeIcon />,
      disabled: !merged,
      title: merged
        ? 'Pushes the milestone branch and opens its pull request with a Why, What, How description'
        : 'No task of the milestone is merged into its branch yet',
      onClick: () => handlers.onOpenPr(milestone),
    },
  ];
}

const VERBS: Record<RunKind, { doing: string; noun: string }> = {
  research: { doing: 'Researching', noun: 'Research' },
  work: { doing: 'Working on', noun: 'Work' },
};

/** The progress line of a sequence: `Researching task 2/5 · TASK-3` while it runs, then how it ended. Clicking it goes to the current task, or the last one once done. */
export function sequenceStatus(sequence: Sequence, onStop: () => void): ProgressStatus {
  const { doing, noun } = VERBS[sequence.kind];
  const total = sequence.taskIds.length;
  const at = `task ${Math.min(sequence.index + 1, total)}/${total}`;
  const taskId = sequence.taskIds[sequence.index];
  // The task the line goes to: the current one, or the last one once the sequence is done.
  const goTo = sequence.taskIds[Math.min(sequence.index, total - 1)];

  switch (sequence.state) {
    case 'running':
      return { text: `${doing} ${at} · ${taskId}`, busy: true, taskId: goTo, onStop };
    case 'done':
      return {
        text: `${noun} done: ${total} ${total === 1 ? 'task' : 'tasks'}`,
        busy: false,
        taskId: goTo,
      };
    case 'stopped':
      return { text: `${noun} stopped at ${at} · ${taskId}`, busy: false, taskId: goTo };
    case 'failed':
      return {
        text: `${noun} failed at ${at}: ${sequence.error ?? ''}`,
        busy: false,
        failed: true,
        detail: sequence.error ?? undefined,
        taskId: goTo,
      };
  }
}
