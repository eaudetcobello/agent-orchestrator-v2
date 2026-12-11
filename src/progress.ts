import type { ChatTarget, ProgressItem, Run, Sequence } from './shared/types';

/** An answering chat whose dialog was closed, as the progress card follows it. */
export type LiveChat = {
  key: string;
  label: string;
  activity: string | null;
  target: ChatTarget;
  /** True while the agent waits for the user to answer what it asks. */
  asking: boolean;
};

/** What runs now in a project: its last sequence, its runs and its answering chats whose dialog was closed. */
export type LiveProgress = {
  sequence: Sequence | null;
  runs: Run[];
  chats: LiveChat[];
};

/** True while the line still runs: its run, sequence or chat answer. */
export function isBusy(item: ProgressItem): boolean {
  if (item.kind === 'run') {
    return item.run.state === 'running';
  }
  if (item.kind === 'sequence') {
    return item.sequence.state === 'running';
  }
  return item.answering;
}

/** The lines newest first. */
export function newestFirst(items: ProgressItem[]): ProgressItem[] {
  return items.toSorted((a, b) => b.order - a.order);
}

/** Drops the lines that no longer run. */
export function clearFinished(items: ProgressItem[]): ProgressItem[] {
  return items.filter(isBusy);
}

/**
 * Follows what runs now. A run, sequence or chat answer that starts adds a line on top. A line
 * already there takes the new state of its run, sequence or chat, and keeps its place. A chat
 * that left the live chats stops answering. Lines are only removed by `clearFinished`.
 */
export function followProgress(items: ProgressItem[], live: LiveProgress): ProgressItem[] {
  let next = items;

  if (live.sequence !== null) {
    next = followSequence(next, live.sequence);
  }
  for (const run of live.runs) {
    next = followRun(next, run);
  }
  for (const chat of live.chats) {
    next = followChat(next, chat);
  }
  next = endChats(next, live.chats);

  return next;
}

function followSequence(items: ProgressItem[], sequence: Sequence): ProgressItem[] {
  const latest = newestFirst(items).find((item) => item.kind === 'sequence');

  if (latest?.kind === 'sequence' && sameSequence(latest.sequence, sequence)) {
    // A sequence started again on the same tasks is a new line, not an update of the old one.
    const restarted = latest.sequence.state !== 'running' && sequence.state === 'running';
    if (!restarted) {
      return replace(items, { ...latest, sequence });
    }
  }

  if (sequence.state !== 'running') {
    return items;
  }
  const order = nextOrder(items);
  return [...items, { kind: 'sequence', key: `sequence:${order}`, order, sequence }];
}

function sameSequence(a: Sequence, b: Sequence): boolean {
  return a.kind === b.kind && a.taskIds.join(' ') === b.taskIds.join(' ');
}

function followRun(items: ProgressItem[], run: Run): ProgressItem[] {
  const key = `run:${run.taskId}`;
  const existing = items.find((item) => item.key === key);
  const started = run.state === 'running' && (existing?.kind !== 'run' || !isBusy(existing));

  if (started) {
    return addOnTop(items, { kind: 'run', key, order: 0, run });
  }
  if (existing?.kind === 'run' && existing.run !== run) {
    return replace(items, { ...existing, run });
  }
  return items;
}

function followChat(items: ProgressItem[], chat: LiveChat): ProgressItem[] {
  const key = `chat:${chat.key}`;
  const existing = items.find((item) => item.key === key);
  const line: ProgressItem = {
    kind: 'chat',
    key,
    order: 0,
    label: chat.label,
    activity: chat.activity,
    target: chat.target,
    answering: true,
    asking: chat.asking,
  };

  if (existing?.kind !== 'chat' || !existing.answering) {
    return addOnTop(items, line);
  }
  const changed =
    existing.activity !== chat.activity ||
    existing.label !== chat.label ||
    existing.asking !== chat.asking;
  if (changed) {
    return replace(items, { ...line, order: existing.order });
  }
  return items;
}

function endChats(items: ProgressItem[], chats: LiveChat[]): ProgressItem[] {
  const liveKeys = new Set(chats.map((chat) => `chat:${chat.key}`));
  const ended = items.some(
    (item) => item.kind === 'chat' && item.answering && !liveKeys.has(item.key),
  );
  if (!ended) {
    return items;
  }

  return items.map((item) => {
    if (item.kind === 'chat' && item.answering && !liveKeys.has(item.key)) {
      return { ...item, answering: false, activity: null, asking: false };
    }
    return item;
  });
}

// Puts the line on top, in place of the line with its key, if any.
function addOnTop(items: ProgressItem[], line: ProgressItem): ProgressItem[] {
  const order = nextOrder(items);
  const others = items.filter((item) => item.key !== line.key);
  return [...others, { ...line, order }];
}

function replace(items: ProgressItem[], line: ProgressItem): ProgressItem[] {
  return items.map((item) => (item.key === line.key ? line : item));
}

function nextOrder(items: ProgressItem[]): number {
  let highest = 0;
  for (const item of items) {
    highest = Math.max(highest, item.order);
  }
  return highest + 1;
}
