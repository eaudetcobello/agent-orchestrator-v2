import { type JSX, useState } from 'react';
import {
  ChevronDownIcon,
  ClipboardListIcon,
  FlagIcon,
  FileDiffIcon,
  FolderIcon,
  SquareCheckIcon,
} from 'lucide-react';
import type { ChatSubject } from '../shared/types';
import { ChatPanel } from './ChatPanel';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';

/** What a chat dialog is about. */
export type ChatTarget = {
  subject: ChatSubject;
  title: string;
  /** For a project chat, the milestone chat its badge menu switches to: the milestone shown on the canvas, if any. */
  milestone?: ChatTarget;
};

type ChatDialogProps = {
  projectId: string;
  /** The name of the project, the title of its project chat. */
  projectName: string;
  target: ChatTarget;
  onClose(): void;
};

type KindBadgeProps = {
  subject: ChatSubject;
};

type ModeMenuProps = {
  subject: ChatSubject;
  /** False when no milestone is shown on the canvas, so the Milestone chat item is disabled. */
  hasMilestone: boolean;
  onMode(mode: Mode): void;
};

/** The chat a milestone or project chat dialog shows: the milestone's own, or the project chat. */
type Mode = 'milestone' | 'project';

/** The label and icon of each kind of chat. */
export const CHAT_KINDS = {
  plan: { label: 'Plan chat', Icon: ClipboardListIcon },
  task: { label: 'Task chat', Icon: SquareCheckIcon },
  changes: { label: 'Changes chat', Icon: FileDiffIcon },
  milestone: { label: 'Milestone chat', Icon: FlagIcon },
  project: { label: 'Project chat', Icon: FolderIcon },
};

// The pill that names the kind of chat, so a milestone or project chat never reads as a task chat.
function KindBadge({ subject }: KindBadgeProps): JSX.Element {
  const { label, Icon } = CHAT_KINDS[subject.kind];

  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium">
      <Icon className="size-3.5" />
      {label}
    </span>
  );
}

function isMode(value: string): value is Mode {
  return value === 'milestone' || value === 'project';
}

// The kind badge of a milestone or project chat, as a menu that switches between the milestone chat and the project chat.
function ModeMenu({ subject, hasMilestone, onMode }: ModeMenuProps): JSX.Element {
  const { label, Icon } = CHAT_KINDS[subject.kind];

  function handleValueChange(value: string): void {
    if (isMode(value)) {
      onMode(value);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
        <Icon className="size-3.5" />
        {label}
        <ChevronDownIcon className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={subject.kind} onValueChange={handleValueChange}>
          <DropdownMenuRadioItem value="milestone" disabled={!hasMilestone}>
            <FlagIcon />
            {hasMilestone
              ? CHAT_KINDS.milestone.label
              : `${CHAT_KINDS.milestone.label} (filter on a milestone)`}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="project">
            <FolderIcon />
            {CHAT_KINDS.project.label}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function describe(subject: ChatSubject): string {
  switch (subject.kind) {
    case 'plan':
      return `The agent reads task ${subject.id} and its plan, and changes it when you ask.`;
    case 'task':
      return `The agent reads task ${subject.id} and changes it when you ask.`;
    case 'changes':
      return `The agent reads the changes of task ${subject.id}.`;
    case 'milestone':
      return `The agent reads milestone ${subject.id} and its tasks, and changes them when you ask.`;
    case 'project':
      return 'The agent works in the root folder of the project. It edits files and runs commands without asking.';
  }
}

/** Every chat a dialog opened on `target` can show: the plan, task or changes chat alone, or the milestone chat (if any) then the project chat. The project chat keeps the milestone chat, so reopening it can switch back. */
export function chatPanels(
  projectId: string,
  projectName: string,
  target: ChatTarget,
): ChatTarget[] {
  const { kind } = target.subject;
  if (kind !== 'milestone' && kind !== 'project') {
    return [target];
  }

  const milestoneTarget = kind === 'milestone' ? target : target.milestone;
  const projectTarget: ChatTarget =
    kind === 'project'
      ? target
      : { subject: { kind: 'project', id: projectId }, title: projectName, milestone: target };

  if (milestoneTarget === undefined) {
    return [projectTarget];
  }
  return [milestoneTarget, projectTarget];
}

/** A modal chat about a plan, a task, a milestone or the project: a header that names what the chat is about, and the conversation in a centered column. The badge of a milestone or project chat is a menu that switches between the two; both conversations stay mounted, so a switch is instant. */
export function ChatDialog({
  projectId,
  projectName,
  target,
  onClose,
}: ChatDialogProps): JSX.Element {
  const [mode, setMode] = useState<Mode>(
    target.subject.kind === 'milestone' ? 'milestone' : 'project',
  );

  const canSwitch = target.subject.kind === 'milestone' || target.subject.kind === 'project';
  const panels = chatPanels(projectId, projectName, target);
  const milestoneTarget = panels.find((panel) => panel.subject.kind === 'milestone');
  const projectTarget = panels.find((panel) => panel.subject.kind === 'project');

  let shown = panels[0];
  if (canSwitch) {
    shown = mode === 'milestone' && milestoneTarget ? milestoneTarget : (projectTarget ?? shown);
  }
  const { subject, title } = shown;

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
            {canSwitch ? (
              <ModeMenu
                subject={subject}
                hasMilestone={milestoneTarget !== undefined}
                onMode={setMode}
              />
            ) : (
              <KindBadge subject={subject} />
            )}
            <DialogTitle className="min-w-0 truncate">{title}</DialogTitle>
            {subject.kind !== 'project' && title !== subject.id && (
              <span className="shrink-0 text-sm text-muted-foreground">{subject.id}</span>
            )}
          </div>
          <DialogDescription>{describe(subject)}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 px-5 py-4">
          {panels.map((panel) => (
            <div
              key={`${panel.subject.kind}:${panel.subject.id}`}
              className={panel === shown ? 'mx-auto h-full w-full max-w-2xl' : 'hidden'}
            >
              <ChatPanel projectId={projectId} subject={panel.subject} />
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
