import { type JSX, useEffect, useMemo, useState } from 'react';
import {
  Diff,
  Hunk,
  isDelete,
  isInsert,
  parseDiff,
  type FileData,
  type HunkData,
  type ViewType,
} from 'react-diff-view';
import 'react-diff-view/style/index.css';
import { Columns2Icon, GitMergeIcon, RowsIcon } from 'lucide-react';
import type { TaskChanges } from '../shared/types';
import { errorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

type ChangesViewDialogProps = {
  projectId: string;
  taskId: string;
  /** The task title for the header, null when it is not known. */
  title: string | null;
  /** The recorded merge to show. Null shows the changes Merge would bring, or the task's last merge. */
  mergeCommit: string | null;
  onClose(): void;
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
};

// One changed file: its path, how it changed and its line counts, then its diff.
function FileDiff({ file, viewType }: FileDiffProps): JSX.Element {
  const { added, removed } = lineCounts(file);
  const renamed = file.type === 'rename' || file.type === 'copy';

  return (
    <section className="overflow-hidden rounded-md border">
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
}

type ChangesContentProps = {
  changes: TaskChanges;
  viewType: ViewType;
};

// The commits of the branch, then the diff of each file it changes.
function ChangesContent({ changes, viewType }: ChangesContentProps): JSX.Element {
  const files = useMemo((): FileData[] => {
    return parseDiff(changes.diff, { nearbySequences: 'zip' });
  }, [changes.diff]);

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
        <FileDiff key={`${file.oldPath}:${file.newPath}`} file={file} viewType={viewType} />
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
    return `Changes of ${changes.branch} that Merge brings into the current branch`;
  }

  const mergedAt = new Date(changes.merge.mergedAt).toLocaleString();
  return `Changes of ${changes.branch}, merged in ${changes.merge.commit.slice(0, 10)} on ${mergedAt}`;
}

// Shows what merging a task branch brings: its commits and the diff of every file. Merge merges it and closes the view. A merged task shows what its last merge brought, without Merge.
export function ChangesViewDialog({
  projectId,
  taskId,
  title,
  mergeCommit,
  onClose,
}: ChangesViewDialogProps): JSX.Element {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [viewType, setViewType] = useState<ViewType>('split');
  const [merging, setMerging] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);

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

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-6xl">
        <DialogHeader>
          <div className="flex items-start justify-between gap-3 pr-8">
            <DialogTitle>
              {taskId} {title}
            </DialogTitle>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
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
          </div>
          <DialogDescription>{changesDescription(changes)}</DialogDescription>
        </DialogHeader>

        <div className="flex h-[70vh] flex-col gap-3">
          {/* The buttons sit under the scrolling diff, so they never cover it. */}
          <div className="min-h-0 flex-1 overflow-y-auto pr-2">
            {load.kind === 'loading' && (
              <p className="text-sm text-muted-foreground">Loading the changes...</p>
            )}
            {load.kind === 'error' && (
              <p className="text-sm text-destructive">Cannot load the changes: {load.message}</p>
            )}
            {changes && <ChangesContent changes={changes} viewType={viewType} />}
          </div>

          {/* A merged task's changes are only read: there is nothing left to merge. */}
          {changes?.merge === null && (
            <div className="flex shrink-0 items-center gap-2 border-t pt-3">
              <span
                className={
                  mergeError ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'
                }
              >
                {mergeError ??
                  'Merge brings these changes into the current branch, then removes the worktree.'}
              </span>
              <Button size="sm" className="ml-auto" disabled={merging} onClick={() => void merge()}>
                <GitMergeIcon />
                {merging ? 'Merging...' : 'Merge'}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
