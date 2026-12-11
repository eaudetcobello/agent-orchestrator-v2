import {
  type JSX,
  type MouseEvent,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  computeNewLineNumber,
  computeOldLineNumber,
  Diff,
  getChangeKey,
  Hunk,
  isDelete,
  isInsert,
  parseDiff,
  type ChangeData,
  type ChangeEventArgs,
  type EventMap,
  type FileData,
  type HunkData,
  type ViewType,
} from 'react-diff-view';
import 'react-diff-view/style/index.css';
import {
  Columns2Icon,
  GitMergeIcon,
  MessageSquareTextIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  RowsIcon,
  XIcon,
} from 'lucide-react';
import { changesLabel } from '../shared/changes';
import type { ChangesPick, ChangesSource, LineRange, TaskChanges } from '../shared/types';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { errorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/button';
import { type ChangesAttachment, ChatPanel } from './ChatPanel';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

type ChangesViewDialogProps = {
  projectId: string;
  taskId: string;
  /** The task title for the header, null when it is not known. */
  title: string | null;
  /** The recorded merge to show. Null shows the changes Merge would bring, or the task's last merge. */
  mergeCommit: string | null;
  mergeRefusal: string | null;
  onClose(): void;
};

/** Lines picked by dragging in the margin of one file: indexes into the file's changes, from where the drag started to where it is now. */
type LineSelection = {
  fileKey: string;
  anchor: number;
  head: number;
};

type Load =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'changes'; changes: TaskChanges };

const FILE_TYPE_NAMES: Record<FileData['type'], string> = {
  add: 'Added',
  delete: 'Deleted',
  modify: 'Modified',
  rename: 'Renamed',
  copy: 'Copied',
};

/** The path a file has after the merge, or before it for a deleted file. */
function filePath(file: FileData): string {
  return file.type === 'delete' ? file.oldPath : file.newPath;
}

/** A key that names one file of the diff. */
function fileKey(file: FileData): string {
  return `${file.oldPath}:${file.newPath}`;
}

/** Every change of a file, hunk after hunk, in the order the diff shows them. */
function fileChanges(file: FileData): ChangeData[] {
  return file.hunks.flatMap((hunk) => hunk.changes);
}

/** The first and last index a selection covers, whichever way it was dragged. */
function selectionRange(selection: LineSelection): { start: number; end: number } {
  return {
    start: Math.min(selection.anchor, selection.head),
    end: Math.max(selection.anchor, selection.head),
  };
}

/** The first and last of some line numbers, skipping the -1 of a change with no line on that side. Null when none is left. */
function lineRange(numbers: number[]): LineRange | null {
  const lines = numbers.filter((line) => line >= 0);
  if (lines.length === 0) {
    return null;
  }
  return { first: Math.min(...lines), last: Math.max(...lines) };
}

/** What a selection picks for the chat: the file's path and the new and old line numbers of the selected changes. */
function selectionPick(file: FileData, selection: LineSelection): ChangesPick {
  const { start, end } = selectionRange(selection);
  const selected = fileChanges(file).slice(start, end + 1);

  return {
    kind: 'lines',
    path: filePath(file),
    newLines: lineRange(selected.map(computeNewLineNumber)),
    oldLines: lineRange(selected.map(computeOldLineNumber)),
  };
}

/** Which changes the view shows, as the chat names them: the unmerged branch or the merge. */
function changesSource(changes: TaskChanges): ChangesSource {
  if (changes.merge === null) {
    return { kind: 'branch' };
  }
  return { kind: 'merge', commit: changes.merge.commit };
}

/** A pick for the chat with its label. */
function changesAttachment(changes: TaskChanges, pick: ChangesPick): ChangesAttachment {
  return { label: changesLabel(pick, changes.branch), pick };
}

/** The number of added and removed lines of a file. */
function lineCounts(file: FileData): { added: number; removed: number } {
  let added = 0;
  let removed = 0;

  for (const hunk of file.hunks) {
    for (const change of hunk.changes) {
      if (isInsert(change)) {
        added += 1;
      } else if (isDelete(change)) {
        removed += 1;
      }
    }
  }

  return { added, removed };
}

function renderHunks(hunks: HunkData[]): JSX.Element[] {
  return hunks.map((hunk) => <Hunk key={hunk.content} hunk={hunk} />);
}

type FileDiffProps = {
  file: FileData;
  viewType: ViewType;
  /** The lines selected in this file, null when the selection is in another file or there is none. */
  selection: LineSelection | null;
  /** A press in the margin, on the change at `index` of the file. */
  onSelectStart(file: FileData, index: number): void;
  /** The pointer moved over the change at `index` of the file. */
  onSelectMove(file: FileData, index: number): void;
};

// One changed file: its path, how it changed and its line counts, then its diff. Dragging in the margin selects lines.
const FileDiff = memo(function FileDiff({
  file,
  viewType,
  selection,
  onSelectStart,
  onSelectMove,
}: FileDiffProps): JSX.Element {
  const { added, removed } = lineCounts(file);
  const renamed = file.type === 'rename' || file.type === 'copy';
  const changes = useMemo((): ChangeData[] => fileChanges(file), [file]);

  // The position of each change in the file, by its key.
  const indexes = useMemo((): Map<string, number> => {
    return new Map(changes.map((change, index) => [getChangeKey(change), index]));
  }, [changes]);

  const selectedChanges = useMemo((): string[] => {
    if (selection === null) {
      return [];
    }
    const { start, end } = selectionRange(selection);
    return changes.slice(start, end + 1).map(getChangeKey);
  }, [changes, selection]);

  const gutterEvents = useMemo((): EventMap => {
    function handleMouseDown({ change }: ChangeEventArgs, event: MouseEvent<HTMLElement>): void {
      if (change === null || event.button !== 0) {
        return;
      }
      // Keeps the browser from selecting the text under the drag.
      event.preventDefault();
      onSelectStart(file, indexes.get(getChangeKey(change)) ?? 0);
    }

    function handleMouseEnter({ change }: ChangeEventArgs): void {
      if (change !== null) {
        onSelectMove(file, indexes.get(getChangeKey(change)) ?? 0);
      }
    }

    return { onMouseDown: handleMouseDown, onMouseEnter: handleMouseEnter };
  }, [file, indexes, onSelectStart, onSelectMove]);

  // Moving over the code during a drag extends the selection too.
  const codeEvents = useMemo((): EventMap => {
    return { onMouseEnter: gutterEvents.onMouseEnter };
  }, [gutterEvents]);

  return (
    <section className="overflow-hidden rounded-md border [--diff-code-selected-background-color:#fef3c7] [--diff-gutter-selected-background-color:#fde68a]">
      <header className="flex items-center gap-2 border-b bg-muted px-3 py-1.5 font-mono text-xs">
        <span className="min-w-0 truncate" title={filePath(file)}>
          {filePath(file)}
        </span>
        {renamed && <span className="truncate text-muted-foreground">(from {file.oldPath})</span>}
        <span className="ml-auto shrink-0 text-muted-foreground">{FILE_TYPE_NAMES[file.type]}</span>
        <span className="shrink-0 text-success">+{added}</span>
        <span className="shrink-0 text-destructive">-{removed}</span>
      </header>

      {file.hunks.length > 0 ? (
        <Diff
          viewType={viewType}
          diffType={file.type}
          hunks={file.hunks}
          className="font-mono text-xs"
          selectedChanges={selectedChanges}
          gutterEvents={gutterEvents}
          codeEvents={codeEvents}
        >
          {renderHunks}
        </Diff>
      ) : (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          {file.isBinary ? 'Binary file.' : 'No line changes (mode or empty file).'}
        </p>
      )}
    </section>
  );
});

type ChangesContentProps = {
  changes: TaskChanges;
  files: FileData[];
  viewType: ViewType;
  selection: LineSelection | null;
  onSelectStart(file: FileData, index: number): void;
  onSelectMove(file: FileData, index: number): void;
};

// The commits of the branch, then the diff of each file it changes.
function ChangesContent({
  changes,
  files,
  viewType,
  selection,
  onSelectStart,
  onSelectMove,
}: ChangesContentProps): JSX.Element {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="mb-1 text-sm font-semibold">
          {changes.commits.length} {changes.commits.length === 1 ? 'commit' : 'commits'}
        </h3>
        <ul className="list-disc pl-5 text-sm">
          {changes.commits.map((subject, index) => (
            <li key={index}>{subject}</li>
          ))}
        </ul>
      </div>

      <h3 className="text-sm font-semibold">
        {files.length} {files.length === 1 ? 'file' : 'files'} changed
      </h3>
      {files.length === 0 && (
        <p className="text-sm text-muted-foreground">The branch changes no file.</p>
      )}
      {files.map((file) => (
        <FileDiff
          key={fileKey(file)}
          file={file}
          viewType={viewType}
          selection={selection?.fileKey === fileKey(file) ? selection : null}
          onSelectStart={onSelectStart}
          onSelectMove={onSelectMove}
        />
      ))}
    </div>
  );
}

/** The line under the title: which branch, and whether the changes are merged yet. */
function changesDescription(changes: TaskChanges | null): string {
  if (changes === null) {
    return 'Changes of the task branch';
  }
  if (changes.merge === null) {
    return `Changes of ${changes.branch} that Merge brings into ${changes.target}`;
  }

  const mergedAt = new Date(changes.merge.mergedAt).toLocaleString();
  return `Changes of ${changes.branch}, merged in ${changes.merge.commit.slice(0, 10)} on ${mergedAt}`;
}

type SelectionToastProps = {
  label: string;
  onChat(): void;
  onDismiss(): void;
};

// The floating bar shown under a selection of lines: chat about them, or drop the selection.
function SelectionToast({ label, onChat, onDismiss }: SelectionToastProps): JSX.Element {
  return (
    <div
      role="status"
      className="absolute bottom-3 left-1/2 z-10 flex max-w-[90%] -translate-x-1/2 items-center gap-2 rounded-lg border bg-popover py-1.5 pr-1.5 pl-3 text-sm text-popover-foreground shadow-lg"
    >
      <span className="min-w-0 truncate text-muted-foreground" title={label}>
        {label}
      </span>
      <Button size="sm" className="shrink-0" onClick={onChat}>
        <MessageSquareTextIcon />
        Chat about these changes
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Clear the selection"
        title="Clear the selection"
        className="shrink-0"
        onClick={onDismiss}
      >
        <XIcon />
      </Button>
    </div>
  );
}

// Shows what merging a task branch brings: its commits and the diff of every file. Merge merges it and closes the view. A merged task shows what its last merge brought, without Merge. Lines dragged in the margin, or all the changes, can be sent to the changes chat in the sidebar. On an unmerged branch the diff is read again after each tool call of the changes chat and when its answer ends, so its edits show.
export function ChangesViewDialog({
  projectId,
  taskId,
  title,
  mergeCommit,
  mergeRefusal,
  onClose,
}: ChangesViewDialogProps): JSX.Element {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [viewType, setViewType] = useState<ViewType>('split');
  const [merging, setMerging] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [selection, setSelection] = useState<LineSelection | null>(null);
  const [dragging, setDragging] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [attachment, setAttachment] = useState<ChangesAttachment | null>(null);
  const chatInput = useRef<HTMLTextAreaElement>(null);

  // Bumped by the changes chat, so the diff is read again while its agent edits the branch.
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    return window.electronAPI.onChatEvent((event) => {
      const fromThisChat =
        event.projectId === projectId &&
        event.subject.kind === 'changes' &&
        event.subject.id === taskId;
      // A tool call can commit an edit, and the end of the answer follows its last one.
      if (fromThisChat && (event.kind === 'activity' || event.kind === 'end')) {
        setRevision((count) => count + 1);
      }
    });
  }, [projectId, taskId]);

  // A reload swaps the diff in place, without the loading text, and keeps the last diff when it fails.
  const unmerged = load.kind === 'changes' && load.changes.merge === null;
  useEffect(() => {
    if (revision === 0 || !unmerged) {
      return;
    }

    let ignore = false;
    function showChanges(changes: TaskChanges): void {
      if (!ignore) {
        setLoad({ kind: 'changes', changes });
      }
    }
    window.electronAPI.getTaskChanges(projectId, taskId, mergeCommit).then(showChanges, () => {});

    return () => {
      ignore = true;
    };
  }, [projectId, taskId, mergeCommit, unmerged, revision]);

  useEffect(() => {
    let ignore = false;
    setLoad({ kind: 'loading' });
    setMergeError(null);

    window.electronAPI.getTaskChanges(projectId, taskId, mergeCommit).then(
      (changes) => {
        if (!ignore) {
          setLoad({ kind: 'changes', changes });
        }
      },
      (error: unknown) => {
        if (!ignore) {
          setLoad({ kind: 'error', message: errorMessage(error) });
        }
      },
    );

    return () => {
      ignore = true;
    };
  }, [projectId, taskId, mergeCommit]);

  function handleOpenChange(open: boolean): void {
    if (!open && !merging) {
      onClose();
    }
  }

  // The run event of the merge hides the Merge button of the node.
  async function merge(): Promise<void> {
    setMerging(true);
    setMergeError(null);
    try {
      await window.electronAPI.mergeTask(projectId, taskId);
    } catch (error) {
      setMergeError(errorMessage(error));
      return;
    } finally {
      setMerging(false);
    }
    onClose();
  }

  const changes = load.kind === 'changes' ? load.changes : null;
  const split = viewType === 'split';

  const diffText = changes?.diff ?? '';
  const files = useMemo((): FileData[] => {
    return parseDiff(diffText, { nearbySequences: 'zip' });
  }, [diffText]);

  // A new diff moves the lines a selection points at, so it is dropped.
  useEffect(() => {
    setSelection(null);
  }, [diffText]);

  const startSelection = useCallback((file: FileData, index: number): void => {
    setSelection({ fileKey: fileKey(file), anchor: index, head: index });
    setDragging(true);
  }, []);

  // Only a drag in progress moves the selection, and only within the file it started in.
  const moveSelection = useCallback(
    (file: FileData, index: number): void => {
      if (!dragging) {
        return;
      }
      setSelection((current) => {
        if (current === null || current.fileKey !== fileKey(file) || current.head === index) {
          return current;
        }
        return { ...current, head: index };
      });
    },
    [dragging],
  );

  // A drag ends wherever the button is released, inside the diff or not.
  useEffect(() => {
    if (!dragging) {
      return;
    }
    function endDrag(): void {
      setDragging(false);
    }
    window.addEventListener('mouseup', endDrag);
    return () => window.removeEventListener('mouseup', endDrag);
  }, [dragging]);

  const selectedFile =
    selection === null ? null : (files.find((file) => fileKey(file) === selection.fileKey) ?? null);
  const selectedAttachment =
    changes && selectedFile && selection
      ? changesAttachment(changes, selectionPick(selectedFile, selection))
      : null;

  /** Opens the chat sidebar with an attachment for the next message, and puts the cursor in it. */
  function openChatWith(next: ChangesAttachment): void {
    setAttachment(next);
    setChatOpen(true);
    requestAnimationFrame(() => chatInput.current?.focus());
  }

  function chatAboutSelection(): void {
    if (selectedAttachment) {
      openChatWith(selectedAttachment);
      setSelection(null);
    }
  }

  function chatAboutAllChanges(): void {
    if (changes) {
      openChatWith(changesAttachment(changes, { kind: 'all' }));
    }
  }

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className={chatOpen ? 'sm:max-w-7xl' : 'sm:max-w-6xl'}>
        <DialogHeader>
          <div className="flex items-start justify-between gap-3 pr-8">
            <DialogTitle>
              {taskId} {title}
            </DialogTitle>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                title={
                  split
                    ? 'Show the old and new lines in one column'
                    : 'Show the old and new lines side by side'
                }
                onClick={() => setViewType(split ? 'unified' : 'split')}
              >
                {split ? <RowsIcon /> : <Columns2Icon />}
                {split ? 'Unified' : 'Split'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={changes === null}
                title="Ask the agent about all the changes of the branch"
                onClick={chatAboutAllChanges}
              >
                <MessageSquareTextIcon />
                Chat about these changes
              </Button>
              <Button
                variant="outline"
                size="sm"
                aria-pressed={chatOpen}
                title={chatOpen ? 'Hide the chat' : 'Show the chat'}
                onClick={() => setChatOpen((open) => !open)}
              >
                {chatOpen ? <PanelRightCloseIcon /> : <PanelRightOpenIcon />}
                Chat
              </Button>
            </div>
          </div>
          <DialogDescription>{changesDescription(changes)}</DialogDescription>
        </DialogHeader>

        <div className="flex h-[70vh] gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            {/* The buttons sit under the scrolling diff, so they never cover it. */}
            <div className="relative min-h-0 flex-1">
              <div className="h-full overflow-y-auto pr-2">
                {load.kind === 'loading' && (
                  <p className="text-sm text-muted-foreground">Loading the changes...</p>
                )}
                {load.kind === 'error' && (
                  <p className="text-sm text-destructive">
                    Cannot load the changes: {load.message}
                  </p>
                )}
                {changes && (
                  <ChangesContent
                    changes={changes}
                    files={files}
                    viewType={viewType}
                    selection={selection}
                    onSelectStart={startSelection}
                    onSelectMove={moveSelection}
                  />
                )}
              </div>

              {selectedAttachment && !dragging && (
                <SelectionToast
                  label={selectedAttachment.label}
                  onChat={chatAboutSelection}
                  onDismiss={() => setSelection(null)}
                />
              )}
            </div>

            {/* A merged task's changes are only read: there is nothing left to merge. */}
            {changes?.merge === null && (
              <div className="flex shrink-0 items-center gap-2 border-t pt-3">
                <span
                  className={
                    mergeError && !mergeRefusal
                      ? 'text-sm text-destructive'
                      : 'text-sm text-muted-foreground'
                  }
                >
                  {mergeRefusal ??
                    mergeError ??
                    `Merge brings these changes into ${changes.target}, then removes the worktree.`}
                </span>
                <TooltipProvider delayDuration={200}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        size="sm"
                        className="ml-auto"
                        disabled={merging || mergeRefusal !== null}
                        onClick={() => void merge()}
                      >
                        <GitMergeIcon />
                        {merging ? 'Merging...' : 'Merge'}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={6}>
                      Merges into {changes.target}
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
            )}
          </div>

          {/* A hidden chat stays mounted, so it keeps its conversation and its attachment. */}
          <div className={chatOpen ? 'w-96 shrink-0 border-l pl-4' : 'hidden'}>
            <ChatPanel
              key={taskId}
              projectId={projectId}
              subject={{ kind: 'changes', id: taskId }}
              inputRef={chatInput}
              changes={changes === null ? null : changesSource(changes)}
              attachment={attachment}
              onAttachmentChange={setAttachment}
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
