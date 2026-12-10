import { type JSX, useEffect, useRef, useState } from 'react';
import {
  CheckIcon,
  CopyIcon,
  GitCompareIcon,
  LoaderCircleIcon,
  RefreshCwIcon,
  SparklesIcon,
  TriangleAlertIcon,
  XIcon,
} from 'lucide-react';
import Markdown from 'react-markdown';
import type { WorkLogEntry, WorkLogRecap } from '../shared/types';
import { errorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

type WorkLogDialogProps = {
  projectId: string;
  projectName: string;
  /** Opens the changes view of a recorded merge of a task. */
  onShowChanges(taskId: string, mergeCommit: string): void;
  /** True when the canvas can show the task or milestone. */
  canFocus(kind: FocusKind, id: string): boolean;
  /** Shows the task or milestone on the canvas. */
  onFocus(kind: FocusKind, id: string): void;
  /** True to ask for the daily recap as soon as the modal opens. */
  recapOnOpen?: boolean;
  onClose(): void;
};

type FocusKind = 'task' | 'milestone';

type WorkLogRowProps = {
  entry: WorkLogEntry;
  onShowChanges(taskId: string, mergeCommit: string): void;
  canFocus(kind: FocusKind, id: string): boolean;
  onFocus(kind: FocusKind, id: string): void;
};

type SubjectCellProps = {
  entry: WorkLogEntry;
  canFocus(kind: FocusKind, id: string): boolean;
  onFocus(kind: FocusKind, id: string): void;
};

// The task or milestone of an entry. It shows it on the canvas when clicked, unless the canvas no longer has it.
function SubjectCell({ entry, canFocus, onFocus }: SubjectCellProps): JSX.Element {
  const kind: FocusKind = entry.taskId !== null ? 'task' : 'milestone';
  const id = entry.taskId ?? entry.milestoneId;

  if (id === null) {
    return <span className="w-20 shrink-0" />;
  }
  if (!canFocus(kind, id)) {
    return (
      <span className="w-20 shrink-0 truncate font-medium" title={`${id} is not on the canvas`}>
        {id}
      </span>
    );
  }

  return (
    <button
      type="button"
      className="w-20 shrink-0 truncate text-left font-medium text-primary hover:underline"
      title={`Show ${id} on the canvas`}
      onClick={() => onFocus(kind, id)}
    >
      {id}
    </button>
  );
}

/** The merge commit a merge entry of the work log names: the newest recorded merge of its task made before the entry. Null when the app recorded none, for a merge older than its merge records. */
async function entryMergeCommit(entry: WorkLogEntry, taskId: string): Promise<string | null> {
  const history = await window.electronAPI.getTaskHistory(entry.projectId, taskId);
  // Merges come newest first, and ISO times compare as text.
  const merge = history.merges.find((candidate) => candidate.mergedAt <= entry.at);
  return merge?.commit ?? null;
}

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
function WorkLogRow({ entry, onShowChanges, canFocus, onFocus }: WorkLogRowProps): JSX.Element {
  const failed = entry.error !== null;
  const [finding, setFinding] = useState(false);
  const [changesError, setChangesError] = useState<string | null>(null);
  const taskId = entry.taskId;
  const showsChanges = entry.action === 'merge' && !failed && taskId !== null;

  async function showChanges(id: string): Promise<void> {
    setFinding(true);
    setChangesError(null);
    try {
      const commit = await entryMergeCommit(entry, id);
      if (commit === null) {
        setChangesError('The app did not record this merge, so its changes cannot be shown.');
        return;
      }
      onShowChanges(id, commit);
    } catch (error) {
      setChangesError(errorMessage(error));
    } finally {
      setFinding(false);
    }
  }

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
      <SubjectCell entry={entry} canFocus={canFocus} onFocus={onFocus} />
      <div className="min-w-0 flex-1">
        <p className="break-words">{entry.detail}</p>
        {failed && <p className="break-words text-destructive">{entry.error}</p>}
        {changesError && <p className="break-words text-destructive">{changesError}</p>}
      </div>
      {showsChanges && (
        <Button
          variant="outline"
          size="xs"
          className="shrink-0 gap-1"
          disabled={finding}
          onClick={() => void showChanges(taskId)}
        >
          <GitCompareIcon />
          View changes
        </Button>
      )}
    </li>
  );
}

/** What the recap panel shows: nothing, the wait for Claude, the recap, or the error. */
type RecapState =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'ready'; recap: WorkLogRecap }
  | { kind: 'failed'; error: string };

type RecapPanelProps = {
  state: RecapState;
  /** Asks Claude for a new recap in place of the stored one. */
  onRegenerate(): void;
  onClose(): void;
};

/** The day a recap starts, for example `Friday, Dec 5`. */
function formatDay(at: string): string {
  return new Date(at).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
}

// The AI daily recap above the list: a spinner while Claude writes it, then the recap with a copy button, or the error.
function RecapPanel({ state, onRegenerate, onClose }: RecapPanelProps): JSX.Element | null {
  const [copied, setCopied] = useState(false);

  if (state.kind === 'hidden') {
    return null;
  }

  async function copy(markdown: string): Promise<void> {
    await navigator.clipboard.writeText(markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const markdown = state.kind === 'ready' ? state.recap.markdown : null;

  return (
    <section className="max-h-[45%] shrink-0 overflow-y-auto rounded-lg border bg-muted/40 p-3 text-sm">
      <div className="mb-2 flex items-center gap-2">
        <SparklesIcon className="size-4 text-primary" />
        <span className="font-medium">Daily recap</span>
        {state.kind === 'ready' && (
          <span className="text-muted-foreground">
            since {formatDay(state.recap.from)}, {state.recap.entryCount} actions, written{' '}
            {formatTime(state.recap.generatedAt)}
          </span>
        )}
        <span className="ml-auto flex gap-1">
          {markdown !== null && (
            <Button variant="ghost" size="xs" className="gap-1" onClick={() => void copy(markdown)}>
              {copied ? <CheckIcon /> : <CopyIcon />}
              {copied ? 'Copied' : 'Copy'}
            </Button>
          )}
          {(state.kind === 'ready' || state.kind === 'failed') && (
            <Button
              variant="ghost"
              size="xs"
              className="gap-1"
              title="Ask Claude for a new recap"
              onClick={onRegenerate}
            >
              <RefreshCwIcon />
              Regenerate
            </Button>
          )}
          <Button variant="ghost" size="icon-xs" title="Close the recap" onClick={onClose}>
            <XIcon />
          </Button>
        </span>
      </div>

      {state.kind === 'loading' && (
        <p className="flex items-center gap-2 text-muted-foreground">
          <LoaderCircleIcon className="size-3.5 animate-spin" />
          Summarizing your work...
        </p>
      )}
      {state.kind === 'failed' && (
        <p className="text-destructive">Cannot write the recap: {state.error}</p>
      )}
      {state.kind === 'ready' && markdown === null && (
        <p className="text-muted-foreground">No actions today or on your last working day.</p>
      )}
      {markdown !== null && (
        <div className="prose prose-sm prose-neutral max-w-none">
          <Markdown>{markdown}</Markdown>
        </div>
      )}
    </section>
  );
}

/** A modal that lists the user's actions in a project, newest first, and adds new ones as they happen. */
export function WorkLogDialog({
  projectId,
  projectName,
  onShowChanges,
  canFocus,
  onFocus,
  recapOnOpen = false,
  onClose,
}: WorkLogDialogProps): JSX.Element {
  const [entries, setEntries] = useState<WorkLogEntry[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [recap, setRecap] = useState<RecapState>({ kind: 'hidden' });
  // Counts recap requests, so a recap closed while Claude writes it does not come back.
  const recapRequest = useRef(0);
  // True once the recap asked on open has started, so a remount in development does not ask twice.
  const recapAskedOnOpen = useRef(false);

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

  /** Shows today's stored recap, or a new one from Claude when there is none or `regenerate` is true. */
  async function summarize(regenerate: boolean): Promise<void> {
    const request = ++recapRequest.current;
    setRecap({ kind: 'loading' });

    try {
      const result = await window.electronAPI.summarizeWorkLog(projectId, regenerate);
      if (request === recapRequest.current) {
        setRecap({ kind: 'ready', recap: result });
      }
    } catch (error) {
      if (request === recapRequest.current) {
        setRecap({ kind: 'failed', error: errorMessage(error) });
      }
    }
  }

  useEffect(() => {
    if (recapOnOpen && !recapAskedOnOpen.current) {
      recapAskedOnOpen.current = true;
      void summarize(false);
    }
    // Runs once on open: summarize reads the project of this modal, which never changes while it is open.
  }, []);

  function closeRecap(): void {
    recapRequest.current += 1;
    setRecap({ kind: 'hidden' });
  }

  function handleOpenChange(open: boolean): void {
    if (!open) {
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="flex h-[80vh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            Work log
            <Button
              variant="ghost"
              size="icon-xs"
              title="Summarize your work for the daily"
              disabled={recap.kind === 'loading'}
              onClick={() => void summarize(false)}
            >
              <SparklesIcon className="text-primary" />
            </Button>
          </DialogTitle>
          <DialogDescription>Your actions in {projectName}, newest first.</DialogDescription>
        </DialogHeader>

        <RecapPanel state={recap} onRegenerate={() => void summarize(true)} onClose={closeRecap} />

        <div className="min-h-0 flex-1 overflow-y-auto text-sm">
          {loadError && <p className="text-destructive">Cannot load the work log: {loadError}</p>}
          {!loadError && entries === null && <p className="text-muted-foreground">Loading...</p>}
          {entries !== null && entries.length === 0 && (
            <p className="text-muted-foreground">No actions yet.</p>
          )}
          {entries !== null && entries.length > 0 && (
            <ul>
              {entries.map((entry) => (
                <WorkLogRow
                  key={entry.id}
                  entry={entry}
                  onShowChanges={onShowChanges}
                  canFocus={canFocus}
                  onFocus={onFocus}
                />
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
