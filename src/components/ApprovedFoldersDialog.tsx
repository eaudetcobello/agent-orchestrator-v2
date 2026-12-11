import { type JSX, useEffect, useState } from 'react';
import { FolderIcon } from 'lucide-react';
import type { ApprovedFolder, ConnectorGrant, Project } from '../shared/types';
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

type ConnectorApprovalsProps = {
  grants: ConnectorGrant[];
  revoke(grant: ConnectorGrant): void;
};

export function ConnectorApprovals({ grants, revoke }: ConnectorApprovalsProps): JSX.Element {
  return (
    <>
      <h3 className="text-sm font-medium">Approved connector operations</h3>
      {grants.length === 0 && (
        <p className="text-sm text-muted-foreground">No remembered connector access.</p>
      )}
      {grants.map((grant) => (
        <div key={JSON.stringify(grant)} className="flex items-center gap-2 text-sm">
          <span className="min-w-0 flex-1 wrap-anywhere">
            {grant.connector} · {grant.operation}
            <br />
            <span className="text-xs text-muted-foreground">{grant.account}</span>
          </span>
          <Button size="xs" variant="outline" onClick={() => revoke(grant)}>
            Revoke
          </Button>
        </div>
      ))}
    </>
  );
}

// Remembered access across all tasks and chats in one project.
export function ApprovedFoldersDialog({
  project,
  onClose,
}: ApprovedFoldersDialogProps): JSX.Element {
  // Null while approvals load.
  const [grants, setGrants] = useState<ConnectorGrant[] | null>(null);
  const [folders, setFolders] = useState<ApprovedFolder[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.electronAPI
      .listConnectorGrants(project.id)
      .then(setGrants, (error: unknown) => setError(errorMessage(error)));
    window.electronAPI.listApprovedFolders(project.id).then(setFolders, (loadError: unknown) => {
      setError(errorMessage(loadError));
    });
  }, [project.id]);

  async function revoke(grant: ConnectorGrant): Promise<void> {
    try {
      setError(null);
      setGrants(await window.electronAPI.revokeConnector(project.id, grant));
    } catch (error) {
      setError(errorMessage(error));
    }
  }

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
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Access for {project.name}</DialogTitle>
          <DialogDescription>Remove an approval to ask again next time.</DialogDescription>
        </DialogHeader>

        {grants && <ConnectorApprovals grants={grants} revoke={revoke} />}

        <h3 className="text-sm font-medium">Approved folders</h3>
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
