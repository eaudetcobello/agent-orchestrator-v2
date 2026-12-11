import { type FormEvent, type JSX, type MouseEvent, useState } from 'react';
import { FolderLockIcon, MessageCircleQuestionIcon } from 'lucide-react';
import type {
  Ask,
  AskAnswer,
  AskQuestion,
  FolderAnswer,
  FolderAsk,
  QuestionsAsk,
} from '../shared/types';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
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
  if (ask.kind === 'connector') {
    return `${ask.connector} · ${ask.operation}\n${ask.reason}`;
  }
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

/** What the user picked or typed for one question. A typed answer wins over the picked labels. */
type Reply = { picked: string[]; typed: string };

const NO_REPLY: Reply = { picked: [], typed: '' };

/** The answer the agent reads for one question, empty when the user gave none. */
function replyText(reply: Reply): string {
  const typed = reply.typed.trim();
  return typed === '' ? reply.picked.join(', ') : typed;
}

type QuestionFieldProps = {
  question: AskQuestion;
  reply: Reply;
  onReply(reply: Reply): void;
};

// One question: its options as toggles, one at a time unless it is multi select, and a field for another answer.
function QuestionField({ question, reply, onReply }: QuestionFieldProps): JSX.Element {
  function toggle(label: string): void {
    const picked = reply.picked.includes(label);
    if (question.multiSelect) {
      const next = picked
        ? reply.picked.filter((other) => other !== label)
        : [...reply.picked, label];
      onReply({ picked: next, typed: '' });
      return;
    }
    onReply({ picked: picked ? [] : [label], typed: '' });
  }

  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 flex items-baseline gap-2">
        {question.header && (
          <span className="shrink-0 rounded-sm bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
            {question.header}
          </span>
        )}
        <span className="font-medium">{question.question}</span>
      </legend>
      {question.options.map((option) => (
        <button
          key={option.label}
          type="button"
          aria-pressed={reply.picked.includes(option.label)}
          className={cn(
            'flex cursor-pointer flex-col items-start rounded-md border px-2.5 py-1.5 text-left hover:bg-muted',
            reply.picked.includes(option.label) && 'border-primary bg-primary/5',
          )}
          onClick={() => toggle(option.label)}
        >
          <span className="font-medium">{option.label}</span>
          {option.description && (
            <span className="text-xs text-muted-foreground">{option.description}</span>
          )}
        </button>
      ))}
      <Input
        placeholder="Or type another answer"
        value={reply.typed}
        onChange={(event) => onReply({ picked: [], typed: event.target.value })}
      />
    </fieldset>
  );
}

type QuestionsFormProps = {
  ask: QuestionsAsk;
  onAnswer: AnswerAsk;
};

// The questions of an AskUserQuestion call. Send is enabled once every question has an answer.
function QuestionsForm({ ask, onAnswer }: QuestionsFormProps): JSX.Element {
  const [replies, setReplies] = useState<Reply[]>(() => ask.questions.map(() => NO_REPLY));
  const complete = replies.every((reply) => replyText(reply) !== '');

  function setReply(index: number, reply: Reply): void {
    setReplies((current) => current.with(index, reply));
  }

  function send(event: FormEvent): void {
    event.preventDefault();
    const answers: Record<string, string> = {};
    ask.questions.forEach((question, index) => {
      answers[question.question] = replyText(replies[index] ?? NO_REPLY);
    });
    onAnswer(ask.id, { kind: 'questions', answers });
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={send}>
      {ask.questions.map((question, index) => (
        <QuestionField
          key={question.question}
          question={question}
          reply={replies[index] ?? NO_REPLY}
          onReply={(reply) => setReply(index, reply)}
        />
      ))}
      <Button type="submit" size="sm" className="self-end" disabled={!complete}>
        Send
      </Button>
    </form>
  );
}

type AskCardProps = {
  ask: Ask;
  onAnswer: AnswerAsk;
};

// What an agent asks, with the controls that answer it: a folder with its reason and Approve and Deny, or questions with their options.
export function AskCard({ ask, onAnswer }: AskCardProps): JSX.Element {
  if (ask.kind === 'connector') {
    return (
      <div className="grid min-w-0 gap-2 rounded-lg border bg-muted/40 p-3 text-sm wrap-anywhere">
        <p className="font-medium">
          {ask.connector} · {ask.operation}
        </p>
        <p>{ask.reason}</p>
        <p className="text-xs text-muted-foreground">
          {ask.account ?? 'Account unverified. Approval applies once.'}
        </p>
        <pre className="max-h-40 overflow-auto whitespace-pre-wrap text-xs">{ask.parameters}</pre>
        <div className="flex flex-wrap gap-2">
          <Button size="xs" onClick={() => onAnswer(ask.id, { kind: 'connector', answer: 'once' })}>
            Allow once
          </Button>
          {ask.account && (
            <Button
              size="xs"
              variant="outline"
              title="Allow this operation with any arguments across this project"
              onClick={() => onAnswer(ask.id, { kind: 'connector', answer: 'project' })}
            >
              Always allow for this project
            </Button>
          )}
          <Button
            size="xs"
            variant="outline"
            onClick={() => onAnswer(ask.id, { kind: 'connector', answer: 'deny' })}
          >
            Deny
          </Button>
        </div>
      </div>
    );
  }

  if (ask.kind === 'questions') {
    return (
      <div className="flex flex-col gap-2 self-stretch rounded-lg border bg-muted/40 px-3 py-2">
        <p className="flex items-center gap-1.5 font-medium">
          <MessageCircleQuestionIcon className="size-4 shrink-0 text-primary" />
          The agent asks you
        </p>
        {/* A new ask starts with empty replies. */}
        <QuestionsForm key={ask.id} ask={ask} onAnswer={onAnswer} />
      </div>
    );
  }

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

type AskDialogProps = {
  /** The task whose run asks. */
  taskId: string;
  ask: Ask;
  onAnswer: AnswerAsk;
  onClose(): void;
};

// The ask of a run in a dialog, for the asks that do not fit on its task node.
export function AskDialog({ taskId, ask, onAnswer, onClose }: AskDialogProps): JSX.Element {
  function handleOpenChange(open: boolean): void {
    if (!open) {
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>The agent of {taskId} asks you</DialogTitle>
          <DialogDescription>
            The run waits for your answer. Stopping it cancels the question.
          </DialogDescription>
        </DialogHeader>
        <AskCard ask={ask} onAnswer={onAnswer} />
      </DialogContent>
    </Dialog>
  );
}
