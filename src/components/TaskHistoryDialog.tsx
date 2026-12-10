import { type JSX, useEffect, useState } from 'react';
import { CheckIcon, GitCompareIcon, TriangleAlertIcon } from 'lucide-react';
import type { WorkLogEntry } from '../shared/types';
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

type Load =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'history'; entries: WorkLogEntry[] };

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

type EntryRowProps = {
  entry: WorkLogEntry;
  onShowChanges(mergeCommit: string): void;
};

// An entry of the work log: a check or a warning sign, the time and what was done, with the error below when it failed.
// A merge with a recorded commit has a button to read the changes it brought.
function EntryRow({ entry, onShowChanges }: EntryRowProps): JSX.Element {
  const failed = entry.error !== null;
  const commit = entry.action === 'merge' ? entry.commit : null;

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
        {failed && (
          <p className="break-words whitespace-pre-line text-destructive">{entry.error}</p>
        )}
      </div>
      {commit !== null && (
        <Button
          variant="outline"
          size="xs"
          className="shrink-0 gap-1"
          onClick={() => onShowChanges(commit)}
        >
          <GitCompareIcon />
          View changes
        </Button>
      )}
    </li>
  );
}

// Lists what happened to a task, newest first: its work log entries, whoever caused them. The changes of a merge open from its line.
// Reloads when a new entry of the task is logged, so a merge shows while the history is open.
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
        (entries) => {
          if (!ignore) {
            setLoad({ kind: 'history', entries });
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
    loadHistory();

    return () => {
      ignore = true;
      stopActions();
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
            What happened to the task, newest first, from your actions or a sequence.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto text-sm">
          {load.kind === 'loading' && <p className="text-muted-foreground">Loading...</p>}
          {load.kind === 'error' && (
            <p className="text-destructive">Cannot load the history: {load.message}</p>
          )}
          {load.kind === 'history' && load.entries.length === 0 && (
            <p className="text-muted-foreground">Nothing happened to this task yet.</p>
          )}
          {load.kind === 'history' && load.entries.length > 0 && (
            <ul>
              {load.entries.map((entry) => (
                <EntryRow key={entry.id} entry={entry} onShowChanges={onShowChanges} />
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
