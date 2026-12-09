import type { JSX } from 'react';
import { FlagIcon, FolderIcon, SquareCheckIcon } from 'lucide-react';
import type { ChatSubject } from '../shared/types';
import { ChatPanel } from './ChatPanel';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

/** What a chat dialog is about. `color` tints its kind badge, for example with the milestone's color. */
export type ChatTarget = {
  subject: ChatSubject;
  title: string;
  color?: string;
};

type ChatDialogProps = {
  projectId: string;
  target: ChatTarget;
  onClose(): void;
};

type KindBadgeProps = {
  subject: ChatSubject;
  color?: string;
};

const KINDS = {
  task: { label: 'Task chat', Icon: SquareCheckIcon },
  milestone: { label: 'Milestone chat', Icon: FlagIcon },
  project: { label: 'Project chat', Icon: FolderIcon },
};

// The pill that names the kind of chat, so a milestone or project chat never reads as a task chat.
function KindBadge({ subject, color }: KindBadgeProps): JSX.Element {
  const { label, Icon } = KINDS[subject.kind];

  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium"
      style={color ? { borderColor: color, color } : undefined}
    >
      <Icon className="size-3.5" />
      {label}
    </span>
  );
}

function describe(subject: ChatSubject): string {
  switch (subject.kind) {
    case 'task':
      return `The agent reads task ${subject.id} and its plan, and changes it when you ask.`;
    case 'milestone':
      return `The agent reads milestone ${subject.id} and its tasks, and changes them when you ask.`;
    case 'project':
      return 'The agent works in the root folder of the project. It edits files and runs commands without asking.';
  }
}

/** A modal chat about a task, a milestone or the project: a header that names what the chat is about, and the conversation in a centered column. */
export function ChatDialog({ projectId, target, onClose }: ChatDialogProps): JSX.Element {
  const { subject, title, color } = target;

  function handleOpenChange(open: boolean): void {
    if (!open) {
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="flex h-[80vh] flex-col gap-0 p-0 sm:max-w-4xl">
        <DialogHeader className="border-b px-5 py-4 pr-12">
          <div className="flex min-w-0 items-center gap-2">
            <KindBadge subject={subject} color={color} />
            <DialogTitle className="min-w-0 truncate">{title}</DialogTitle>
            {subject.kind !== 'project' && title !== subject.id && (
              <span className="shrink-0 text-sm text-muted-foreground">{subject.id}</span>
            )}
          </div>
          <DialogDescription>{describe(subject)}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 px-5 py-4">
          <div className="mx-auto h-full w-full max-w-2xl">
            <ChatPanel
              key={`${subject.kind}:${subject.id}`}
              projectId={projectId}
              subject={subject}
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
