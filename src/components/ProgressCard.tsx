import type { JSX } from 'react';
import {
  CheckIcon,
  CircleSlashIcon,
  LoaderCircleIcon,
  MessageCircleQuestionIcon,
  MessageSquareIcon,
  XIcon,
} from 'lucide-react';
import type { ChatTarget, ProgressItem, Run, RunKind, RunState } from '../shared/types';
import { type AnswerAsk, askTitle, FolderAnswerButtons } from './Ask';
import { askSummary } from '../shared/asks';
import { isBusy, newestFirst } from '../progress';
import { sequenceStatus } from './milestoneActions';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** The progress of a sequence. `busy` shows a spinner, `detail` is the tooltip of the text, `taskId` is the task that clicking the text goes to, and `onStop` adds a Stop button. */
export type ProgressStatus = {
  text: string;
  busy: boolean;
  failed?: boolean;
  detail?: string;
  taskId?: string;
  onStop?: () => void;
};

/** A chat whose dialog was closed while its agent answers. */
export type ChatProgress = {
  key: string;
  label: string;
  /** What the agent is doing, such as "Read chat.ts", null when it is thinking or writing. */
  activity: string | null;
  /** The task the chat is about, for a task, plan or changes chat. Its node shows as in progress. */
  taskId?: string;
};

const DOING: Record<RunKind, string> = { research: 'Researching', work: 'Working on' };
const DID: Record<RunKind, string> = { research: 'Researched', work: 'Worked on' };
const ENDED: Record<Exclude<RunState, 'running'>, string> = {
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
};

// The oldest line keeps this much opacity.
const MIN_OPACITY = 0.25;

type ProgressCardProps = {
  /** The lines, in any order. */
  items: ProgressItem[];
  onStopRun: (taskId: string, runId: string) => void;
  /** Answers what a running agent asks. */
  onAnswerAsk: AnswerAsk;
  /** Opens the dialog that answers what the running agent of the task asks. */
  onOpenAsk: (taskId: string) => void;
  onStopSequence: () => void;
  /** Shows the task and its milestone on the canvas. */
  onGoToTask: (taskId: string) => void;
  onOpenChat: (target: ChatTarget) => void;
  /** Drops the lines that no longer run. */
  onClear: () => void;
};

/** A floating card with the sequences, runs and answering chats whose dialog was closed, newest first. A line whose agent asks the user something shows a question icon and never fades: a run that asks for a folder shows it with the agent's reason, and Approve and Deny, and clicking a run with questions opens the dialog that answers them. Otherwise the newest line is fully opaque and each older line fades more, by its place in the list. A Clear button at the top drops the lines that no longer run. Clicking a run or sequence line goes to its task on the canvas; clicking a chat line opens its chat again. Nothing renders without lines. */
export function ProgressCard({
  items,
  onStopRun,
  onAnswerAsk,
  onOpenAsk,
  onStopSequence,
  onGoToTask,
  onOpenChat,
  onClear,
}: ProgressCardProps): JSX.Element | null {
  if (items.length === 0) {
    return null;
  }

  const lines = newestFirst(items);
  const finished = lines.some((item) => !isBusy(item));

  function opacity(item: ProgressItem, index: number): number {
    if (isAsking(item)) {
      return 1;
    }
    return 1 - (index / lines.length) * (1 - MIN_OPACITY);
  }

  function renderLine(item: ProgressItem): JSX.Element {
    if (item.kind === 'sequence') {
      return renderSequence(
        sequenceStatus(item.sequence, onStopSequence),
        item.sequence.state === 'stopped',
      );
    }
    if (item.kind === 'run') {
      return renderRun(item.run);
    }
    return renderChat(item.label, item.activity, item.answering, item.asking === true, item.target);
  }

  function renderSequence(status: ProgressStatus, stopped: boolean): JSX.Element {
    const taskId = status.taskId;

    function goToTask(): void {
      if (taskId !== undefined) {
        onGoToTask(taskId);
      }
    }

    return (
      <>
        {status.busy ? (
          <LoaderCircleIcon className="size-3 shrink-0 animate-spin text-primary" />
        ) : (
          <StateIcon failed={status.failed === true} stopped={stopped} />
        )}
        <button
          type="button"
          className={cn(
            'min-w-0 flex-1 truncate rounded-sm text-left enabled:cursor-pointer enabled:hover:underline',
            status.failed ? 'text-destructive' : 'text-muted-foreground',
          )}
          title={status.detail}
          disabled={taskId === undefined}
          onClick={goToTask}
        >
          {status.text}
        </button>
        {status.busy && status.onStop && (
          <StopButton label="Stop the sequence" onStop={status.onStop} />
        )}
      </>
    );
  }

  function renderRun(run: Run): JSX.Element {
    const running = run.state === 'running';
    const failed = run.state === 'failed';
    const asked = running ? run.ask : null;
    let outcome = run.state === 'running' ? run.step || 'Starting...' : ENDED[run.state];
    if (running && run.stopRequested) {
      outcome = 'Stopping...';
    } else if (asked) {
      outcome = askSummary(asked);
    }

    // Questions do not fit on the line: clicking it opens their dialog.
    function open(): void {
      if (asked && asked.kind !== 'folder') {
        onOpenAsk(run.taskId);
        return;
      }
      onGoToTask(run.taskId);
    }

    return (
      <>
        {asked ? (
          <MessageCircleQuestionIcon className="size-3 shrink-0 text-primary" />
        ) : running ? (
          <LoaderCircleIcon className="size-3 shrink-0 animate-spin text-primary" />
        ) : (
          <StateIcon failed={failed} stopped={run.state === 'stopped'} />
        )}
        <button
          type="button"
          className="min-w-0 flex-1 cursor-pointer truncate rounded-sm text-left hover:underline"
          title={(asked ? askTitle(asked) : failed ? run.error : run.step) || undefined}
          onClick={open}
        >
          <span className="font-medium">
            {running ? DOING[run.kind] : DID[run.kind]} {run.taskId}
          </span>
          <span className={failed ? 'text-destructive' : 'text-muted-foreground'}>
            {' '}
            · {outcome}
          </span>
        </button>
        {running && !run.stopRequested && (
          <StopButton label={`Stop ${run.taskId}`} onStop={() => onStopRun(run.taskId, run.id)} />
        )}
        {asked?.kind === 'folder' && (
          <div className="flex basis-full items-start gap-2 pl-5">
            <span className="min-w-0 flex-1 text-xs text-muted-foreground">{asked.reason}</span>
            <FolderAnswerButtons
              ask={asked}
              onAnswer={onAnswerAsk}
              buttonClassName="h-6 px-2 text-[11px]"
            />
          </div>
        )}
      </>
    );
  }

  function renderChat(
    label: string,
    activity: string | null,
    answering: boolean,
    asking: boolean,
    target: ChatTarget,
  ): JSX.Element {
    return (
      <>
        {answering && asking ? (
          <MessageCircleQuestionIcon className="size-3 shrink-0 text-primary" />
        ) : answering ? (
          <LoaderCircleIcon className="size-3 shrink-0 animate-spin text-primary" />
        ) : (
          <MessageSquareIcon className="size-3 shrink-0 text-muted-foreground" />
        )}
        <button
          type="button"
          className="min-w-0 flex-1 cursor-pointer truncate rounded-sm text-left hover:underline"
          title={activity ?? undefined}
          onClick={() => onOpenChat(target)}
        >
          <span className="font-medium">{label}</span>
          {answering && (
            <span className="text-muted-foreground"> · {activity ?? 'Thinking...'}</span>
          )}
        </button>
      </>
    );
  }

  return (
    <section
      aria-label="Progress"
      className="flex w-[360px] max-w-[50vw] flex-col gap-1.5 rounded-lg border bg-background px-3 py-2 text-sm shadow-lg"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">Progress</span>
        <Button
          variant="ghost"
          size="xs"
          className="h-6 px-2 text-[11px]"
          title="Remove the lines that no longer run"
          disabled={!finished}
          onClick={onClear}
        >
          Clear
        </Button>
      </div>

      <ul
        aria-label="Progress lines"
        className="flex max-h-[50vh] flex-col gap-1 overflow-y-auto border-t pt-1.5"
      >
        {lines.map((item, index) => (
          <li
            key={item.key}
            className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] transition-opacity"
            style={{ opacity: opacity(item, index) }}
          >
            {renderLine(item)}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** True while the agent of the line waits for the user to answer what it asks. */
function isAsking(item: ProgressItem): boolean {
  if (item.kind === 'run') {
    return item.run.state === 'running' && Boolean(item.run.ask);
  }
  if (item.kind === 'chat') {
    return item.answering && item.asking === true;
  }
  return false;
}

type StateIconProps = {
  failed: boolean;
  stopped?: boolean;
};

/** The icon of a line that no longer runs. */
function StateIcon({ failed, stopped = false }: StateIconProps): JSX.Element {
  if (failed) {
    return <XIcon className="size-3 shrink-0 text-destructive" />;
  }
  if (stopped) {
    return <CircleSlashIcon className="size-3 shrink-0 text-muted-foreground" />;
  }
  return <CheckIcon className="size-3 shrink-0 text-muted-foreground" />;
}

type StopButtonProps = {
  label: string;
  onStop: () => void;
};

function StopButton({ label, onStop }: StopButtonProps): JSX.Element {
  return (
    <Button
      variant="ghost"
      size="xs"
      className="h-6 px-2 text-[11px]"
      aria-label={label}
      onClick={onStop}
    >
      Stop
    </Button>
  );
}
