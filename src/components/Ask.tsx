import type { JSX, MouseEvent } from 'react';
import { FolderLockIcon } from 'lucide-react';
import type { Ask, AskAnswer, FolderAnswer, FolderAsk } from '../shared/types';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Sends the user's answer to the ask `askId`. */
export type AnswerAsk = (askId: string, answer: AskAnswer) => void;

/** The last part of a folder path, so it fits on a narrow line. */
export function folderName(path: string): string {
  return (
    path
      .split('/')
      .filter((part) => part !== '')
      .at(-1) ?? path
  );
}

/** The tooltip of an ask: the folder and the agent's reason, or each question. */
export function askTitle(ask: Ask): string {
  if (ask.kind === 'folder') {
    return `${ask.path}\n${ask.reason}`;
  }
  return ask.questions.map((question) => question.question).join('\n');
}

type FolderAnswerButtonsProps = {
  ask: FolderAsk;
  onAnswer: AnswerAsk;
  /** The size classes of each button. */
  buttonClassName?: string;
};

// Approve and Deny for a folder an agent asks for. A click does not reach the card under it.
export function FolderAnswerButtons({
  ask,
  onAnswer,
  buttonClassName,
}: FolderAnswerButtonsProps): JSX.Element {
  function answer(event: MouseEvent, choice: FolderAnswer): void {
    event.stopPropagation();
    onAnswer(ask.id, { kind: 'folder', answer: choice });
  }

  return (
    <>
      <Button
        size="xs"
        className={cn('shrink-0', buttonClassName)}
        title={`Let the agents of this project use ${ask.path}`}
        onClick={(event) => answer(event, 'approve')}
      >
        Approve
      </Button>
      <Button
        variant="outline"
        size="xs"
        className={cn('shrink-0', buttonClassName)}
        title="The agent stops and says what it needed"
        onClick={(event) => answer(event, 'deny')}
      >
        Deny
      </Button>
    </>
  );
}

type AskCardProps = {
  ask: FolderAsk;
  onAnswer: AnswerAsk;
};

// What an agent asks, with the controls that answer it: a folder with its reason and Approve and Deny.
export function AskCard({ ask, onAnswer }: AskCardProps): JSX.Element {
  return (
    <div className="flex flex-col gap-2 self-start rounded-lg border bg-muted/40 px-3 py-2">
      <p className="flex items-center gap-1.5 font-medium">
        <FolderLockIcon className="size-4 shrink-0 text-primary" />
        The agent asks to use a folder outside the project
      </p>
      <p className="font-mono text-xs break-all">{ask.path}</p>
      <p className="text-muted-foreground">{ask.reason}</p>
      <div className="flex gap-2">
        <FolderAnswerButtons ask={ask} onAnswer={onAnswer} />
      </div>
    </div>
  );
}
