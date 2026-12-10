import { type JSX, useEffect, useState } from 'react';
import { FolderIcon } from 'lucide-react';
import type { ApprovedFolder, Project } from '../shared/types';
import { errorMessage } from '@/lib/errors';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

type ApprovedFoldersDialogProps = {
  project: Project;
  onClose(): void;
};

/** The date of an approval, in the user's locale. */
function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString();
}

// The settings of one project: the folders outside it that its agents may use, each with Remove.
export function ApprovedFoldersDialog({
  project,
  onClose,
}: ApprovedFoldersDialogProps): JSX.Element {
  // Null while the folders load.
  const [folders, setFolders] = useState<ApprovedFolder[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.electronAPI.listApprovedFolders(project.id).then(setFolders, (loadError: unknown) => {
      setError(errorMessage(loadError));
    });
  }, [project.id]);

  function remove(path: string): void {
    setError(null);
    window.electronAPI
      .removeApprovedFolder(project.id, path)
      .then(setFolders, (removeError: unknown) => {
        setError(errorMessage(removeError));
      });
  }

  function handleOpenChange(open: boolean): void {
    if (!open) {
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Settings of {project.name}</DialogTitle>
          <DialogDescription>
            The folders outside the project that you let its agents use. An agent asks before it
            uses another one. Remove a folder to be asked again.
          </DialogDescription>
        </DialogHeader>

        {folders !== null && folders.length === 0 && (
          <p className="text-sm text-muted-foreground">No folder is approved.</p>
        )}

        {folders !== null && folders.length > 0 && (
          <ul aria-label="Approved folders" className="flex flex-col gap-2">
            {folders.map((folder) => (
              <li key={folder.path} className="flex items-center gap-2 text-sm">
                <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-mono text-xs" title={folder.path}>
                  {folder.path}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {shortDate(folder.addedAt)}
                </span>
                <Button size="xs" variant="outline" onClick={() => remove(folder.path)}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}

        {error && <p className="text-xs text-destructive">{error}</p>}
      </DialogContent>
    </Dialog>
  );
}
