import { type JSX, useEffect, useState } from 'react';
import { CheckIcon, GitCompareIcon, GitMergeIcon, TriangleAlertIcon } from 'lucide-react';
import type { TaskHistory, TaskMerge, WorkLogEntry } from '../shared/types';
import { errorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

type TaskHistoryDialogProps = {
  projectId: string;
  taskId: string;
  /** The task title for the header, null when it is not known. */
  title: string | null;
  /** Opens the changes view of one merge of the task. */
  onShowChanges(mergeCommit: string): void;
  onClose(): void;
};

/** One line of the history: an action of the work log or a merge of the task branch. */
type HistoryItem =
  | { kind: 'action'; at: string; entry: WorkLogEntry }
  | { kind: 'merge'; at: string; merge: TaskMerge };

type Load =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'history'; items: HistoryItem[] };

/** The time of a line in the user's locale, for example `Dec 9, 14:05:31`. */
function formatTime(at: string): string {
  return new Date(at).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/**
 * The actions and merges of a task in one list, newest first. A merge that succeeded shows as its merge line only:
 * the merge records also hold the merges of sequences, which the work log does not name per task.
 */
function historyItems(history: TaskHistory): HistoryItem[] {
  const items: HistoryItem[] = [];

  for (const entry of history.actions) {
    if (entry.action !== 'merge' || entry.error !== null) {
      items.push({ kind: 'action', at: entry.at, entry });
    }
  }
  for (const merge of history.merges) {
    items.push({ kind: 'merge', at: merge.mergedAt, merge });
  }

  return items.sort((a, b) => b.at.localeCompare(a.at));
}

type ActionRowProps = {
  entry: WorkLogEntry;
};

// An action of the user: a check or a warning sign, the time and what was done, with the error below when it failed.
function ActionRow({ entry }: ActionRowProps): JSX.Element {
  const failed = entry.error !== null;

  return (
    <li className="flex items-start gap-3 border-b py-2 last:border-b-0">
      {failed ? (
        <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
      ) : (
        <CheckIcon className="mt-0.5 size-4 shrink-0 text-success" />
      )}
      <span className="w-32 shrink-0 text-muted-foreground tabular-nums">
        {formatTime(entry.at)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="break-words">{entry.detail}</p>
        {failed && <p className="break-words text-destructive">{entry.error}</p>}
      </div>
    </li>
  );
}

type MergeRowProps = {
  merge: TaskMerge;
  onShowChanges(mergeCommit: string): void;
};

// A merge of the task branch, with a button to read the changes it brought.
function MergeRow({ merge, onShowChanges }: MergeRowProps): JSX.Element {
  return (
    <li className="flex items-center gap-3 border-b py-2 last:border-b-0">
      <GitMergeIcon className="size-4 shrink-0 text-primary" />
      <span className="w-32 shrink-0 text-muted-foreground tabular-nums">
        {formatTime(merge.mergedAt)}
      </span>
      <p className="min-w-0 flex-1 break-words">
        Merged {merge.branch} in <span className="font-mono">{merge.commit.slice(0, 10)}</span>
      </p>
      <Button
        variant="outline"
        size="xs"
        className="shrink-0 gap-1"
        onClick={() => onShowChanges(merge.commit)}
      >
        <GitCompareIcon />
        View changes
      </Button>
    </li>
  );
}

// Lists what happened to a task, newest first: the user's actions on it and each merge, whose changes open from its line.
// Reloads when an action on the task ends or its run changes, so a merge shows while the history is open.
export function TaskHistoryDialog({
  projectId,
  taskId,
  title,
  onShowChanges,
  onClose,
}: TaskHistoryDialogProps): JSX.Element {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  useEffect(() => {
    let ignore = false;
    setLoad({ kind: 'loading' });

    function loadHistory(): void {
      window.electronAPI.getTaskHistory(projectId, taskId).then(
        (history) => {
          if (!ignore) {
            setLoad({ kind: 'history', items: historyItems(history) });
          }
        },
        (error: unknown) => {
          if (!ignore) {
            setLoad({ kind: 'error', message: errorMessage(error) });
          }
        },
      );
    }

    // Listens before loading, so an action that ends during the load is not missed.
    const stopActions = window.electronAPI.onWorkLogEntry((entry) => {
      if (entry.projectId === projectId && entry.taskId?.toUpperCase() === taskId.toUpperCase()) {
        loadHistory();
      }
    });
    const stopRuns = window.electronAPI.onRunChanged((run) => {
      if (run.projectId === projectId && run.taskId === taskId) {
        loadHistory();
      }
    });
    loadHistory();

    return () => {
      ignore = true;
      stopActions();
      stopRuns();
    };
  }, [projectId, taskId]);

  function handleOpenChange(open: boolean): void {
    if (!open) {
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="flex h-[80vh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            History of {taskId} {title}
          </DialogTitle>
          <DialogDescription>
            Your actions on the task and the merges of its branch, newest first.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto text-sm">
          {load.kind === 'loading' && <p className="text-muted-foreground">Loading...</p>}
          {load.kind === 'error' && (
            <p className="text-destructive">Cannot load the history: {load.message}</p>
          )}
          {load.kind === 'history' && load.items.length === 0 && (
            <p className="text-muted-foreground">Nothing happened to this task yet.</p>
          )}
          {load.kind === 'history' && load.items.length > 0 && (
            <ul>
              {load.items.map((item) =>
                item.kind === 'action' ? (
                  <ActionRow key={`action-${item.entry.id}`} entry={item.entry} />
                ) : (
                  <MergeRow
                    key={`merge-${item.merge.commit}`}
                    merge={item.merge}
                    onShowChanges={onShowChanges}
                  />
                ),
              )}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
