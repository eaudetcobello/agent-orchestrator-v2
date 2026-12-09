import type { JSX } from 'react';
import { LoaderCircleIcon } from 'lucide-react';
import type { Run, RunKind } from '../shared/types';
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

const DOING: Record<RunKind, string> = { research: 'Researching', work: 'Working on' };

type ProgressCardProps = {
  /** The line of the last sequence, null without one. */
  sequence: ProgressStatus | null;
  /** The running runs. */
  runs: Run[];
  onStop: (taskId: string) => void;
  /** Shows the task and its milestone on the canvas. */
  onGoToTask: (taskId: string) => void;
};

/** A floating card with everything in progress: the line of the last sequence, then one row per running run, whether a sequence or a task node started it. Clicking a line goes to its task on the canvas. Nothing renders when there is neither. */
export function ProgressCard({
  sequence,
  runs,
  onStop,
  onGoToTask,
}: ProgressCardProps): JSX.Element | null {
  if (!sequence && runs.length === 0) {
    return null;
  }

  const sequenceTaskId = sequence?.taskId;

  function goToSequenceTask(): void {
    if (sequenceTaskId !== undefined) {
      onGoToTask(sequenceTaskId);
    }
  }

  return (
    <section
      aria-label="Runs"
      className="flex w-[360px] max-w-[50vw] flex-col gap-1.5 rounded-lg border bg-background px-3 py-2 text-sm shadow-lg"
    >
      {sequence && (
        <div role="status" aria-label="Progress" className="flex items-center gap-2">
          {sequence.busy && <LoaderCircleIcon className="size-3.5 animate-spin text-primary" />}
          <button
            type="button"
            className={cn(
              'min-w-0 flex-1 truncate rounded-sm text-left enabled:cursor-pointer enabled:hover:underline',
              sequence.failed ? 'text-destructive' : 'text-muted-foreground',
            )}
            title={sequence.detail}
            disabled={sequenceTaskId === undefined}
            onClick={goToSequenceTask}
          >
            {sequence.text}
          </button>
          {sequence.onStop && (
            <Button variant="outline" size="sm" onClick={sequence.onStop}>
              Stop
            </Button>
          )}
        </div>
      )}

      {runs.length > 0 && (
        <ul
          aria-label="Running tasks"
          className={cn('flex flex-col gap-1', sequence && 'border-t pt-1.5')}
        >
          {runs.map((run) => (
            <li key={run.taskId} className="flex items-center gap-2 text-[13px]">
              <LoaderCircleIcon className="size-3 shrink-0 animate-spin text-primary" />
              <button
                type="button"
                className="min-w-0 flex-1 cursor-pointer truncate rounded-sm text-left hover:underline"
                title={run.step || undefined}
                onClick={() => onGoToTask(run.taskId)}
              >
                <span className="font-medium">
                  {DOING[run.kind]} {run.taskId}
                </span>
                <span className="text-muted-foreground"> · {run.step || 'Starting...'}</span>
              </button>
              <Button
                variant="ghost"
                size="xs"
                className="h-6 px-2 text-[11px]"
                aria-label={`Stop ${run.taskId}`}
                onClick={() => onStop(run.taskId)}
              >
                Stop
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
