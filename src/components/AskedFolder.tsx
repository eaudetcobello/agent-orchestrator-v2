import type { JSX, MouseEvent } from 'react';
import type { AskedFolder, FolderAnswer } from '../shared/types';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type FolderAnswerButtonsProps = {
  asked: AskedFolder;
  onAnswer(requestId: string, answer: FolderAnswer): void;
  /** The size classes of each button. */
  buttonClassName?: string;
};

/** The last part of a folder path, so it fits on a narrow line. */
export function folderName(path: string): string {
  return (
    path
      .split('/')
      .filter((part) => part !== '')
      .at(-1) ?? path
  );
}

/** The tooltip of a folder request: the folder, then the agent's reason. */
export function askedFolderTitle(asked: AskedFolder): string {
  return `${asked.path}\n${asked.reason}`;
}

// Approve and Deny for a folder an agent asks for. A click does not reach the card under it.
export function FolderAnswerButtons({
  asked,
  onAnswer,
  buttonClassName,
}: FolderAnswerButtonsProps): JSX.Element {
  function answer(event: MouseEvent, choice: FolderAnswer): void {
    event.stopPropagation();
    onAnswer(asked.id, choice);
  }

  return (
    <>
      <Button
        size="xs"
        className={cn('shrink-0', buttonClassName)}
        title={`Let the agents of this project use ${asked.path}`}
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
