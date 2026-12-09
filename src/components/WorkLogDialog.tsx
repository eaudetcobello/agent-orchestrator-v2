import { type JSX, useEffect, useState } from 'react';
import { CheckIcon, TriangleAlertIcon } from 'lucide-react';
import type { WorkLogEntry } from '../shared/types';
import { errorMessage } from '@/lib/errors';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

type WorkLogDialogProps = {
  projectId: string;
  projectName: string;
  onClose(): void;
};

type WorkLogRowProps = {
  entry: WorkLogEntry;
};

/** The time of an entry in the user's locale, for example `Dec 9, 14:05:31`. */
function formatTime(at: string): string {
  return new Date(at).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/** Adds entries to a newest-first list, skipping those it already holds. */
function addEntries(current: WorkLogEntry[], added: WorkLogEntry[]): WorkLogEntry[] {
  const known = new Set(current.map((entry) => entry.id));
  const fresh = added.filter((entry) => !known.has(entry.id));
  return [...fresh, ...current].sort((a, b) => b.id - a.id);
}

// One action: a check or a warning sign, the time, the task and what was done, with the error below when it failed.
function WorkLogRow({ entry }: WorkLogRowProps): JSX.Element {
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
      <span className="w-20 shrink-0 font-medium">{entry.taskId ?? ''}</span>
      <div className="min-w-0 flex-1">
        <p className="break-words">{entry.detail}</p>
        {failed && <p className="break-words text-destructive">{entry.error}</p>}
      </div>
    </li>
  );
}

/** A modal that lists the user's actions in a project, newest first, and adds new ones as they happen. */
export function WorkLogDialog({
  projectId,
  projectName,
  onClose,
}: WorkLogDialogProps): JSX.Element {
  const [entries, setEntries] = useState<WorkLogEntry[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Listens before loading, so an action that ends during the load is not missed.
  useEffect(() => {
    let ignore = false;

    const stopListening = window.electronAPI.onWorkLogEntry((entry) => {
      if (entry.projectId === projectId) {
        setEntries((current) => addEntries(current ?? [], [entry]));
      }
    });

    window.electronAPI.listWorkLog(projectId).then(
      (loaded) => {
        if (!ignore) {
          setEntries((current) => addEntries(current ?? [], loaded));
        }
      },
      (error: unknown) => {
        if (!ignore) {
          setLoadError(errorMessage(error));
        }
      },
    );

    return () => {
      ignore = true;
      stopListening();
    };
  }, [projectId]);

  function handleOpenChange(open: boolean): void {
    if (!open) {
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="flex h-[80vh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Work log</DialogTitle>
          <DialogDescription>Your actions in {projectName}, newest first.</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto text-sm">
          {loadError && <p className="text-destructive">Cannot load the work log: {loadError}</p>}
          {!loadError && entries === null && <p className="text-muted-foreground">Loading...</p>}
          {entries !== null && entries.length === 0 && (
            <p className="text-muted-foreground">No actions yet.</p>
          )}
          {entries !== null && entries.length > 0 && (
            <ul>
              {entries.map((entry) => (
                <WorkLogRow key={entry.id} entry={entry} />
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
