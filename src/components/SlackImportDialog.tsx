import { type SubmitEvent, type JSX, useState } from 'react';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Input } from './ui/input';

type SlackImportDialogProps = {
  onImport(threadUrl: string): void;
  onClose(): void;
};

// Asks for the link of the Slack thread to turn into a project.
export function SlackImportDialog({ onImport, onClose }: SlackImportDialogProps): JSX.Element {
  const [threadUrl, setThreadUrl] = useState('');

  function submit(event: SubmitEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (threadUrl.trim() === '') {
      return;
    }
    onImport(threadUrl.trim());
  }

  function handleOpenChange(open: boolean): void {
    if (!open) {
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Import from Slack</DialogTitle>
            <DialogDescription>
              Paste the link of a Slack thread (Copy link on its first message). Claude reads it,
              names the project and splits the work into small tasks. You then choose the folder to
              create the project in.
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            placeholder="https://your-team.slack.com/archives/C0123/p1700000000000000"
            value={threadUrl}
            onChange={(event) => setThreadUrl(event.target.value)}
          />
          <DialogFooter>
            <Button type="submit" disabled={threadUrl.trim() === ''}>
              Import
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
