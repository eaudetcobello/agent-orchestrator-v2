import type { JSX } from 'react';
import {
  ArrowRightIcon,
  ChevronDownIcon,
  CircleDashedIcon,
  CircleDotIcon,
  ListTreeIcon,
} from 'lucide-react';
import { TaskStatus, type BacklogTask } from '../shared/types';

type PrerequisitesProps = {
  tasks: BacklogTask[];
  saving: boolean;
  onOpen(taskId: string): void;
};

export function Prerequisites({ tasks, saving, onOpen }: PrerequisitesProps): JSX.Element | null {
  if (tasks.length === 0) {
    return null;
  }

  function renderTask(task: BacklogTask): JSX.Element {
    const inProgress = task.status === TaskStatus.IN_PROGRESS;

    return (
      <li key={task.id}>
        <button
          type="button"
          className="group flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-50"
          disabled={saving}
          onClick={() => onOpen(task.id)}
        >
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span className="font-mono">{task.id}</span>
              <span className="inline-flex items-center gap-1">
                {inProgress ? (
                  <CircleDotIcon aria-hidden className="size-3 text-primary" />
                ) : (
                  <CircleDashedIcon aria-hidden className="size-3" />
                )}
                {task.status}
              </span>
            </span>
            <span className="mt-0.5 block font-medium wrap-anywhere">{task.title}</span>
          </span>
          <ArrowRightIcon
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground"
          />
        </button>
      </li>
    );
  }

  return (
    <details className="group/card mb-4 overflow-hidden rounded-lg border">
      <summary className="flex cursor-pointer list-none items-center gap-2 bg-muted/50 px-3 py-2.5 font-medium transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
        <ListTreeIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        Unfinished prerequisites
        <span className="rounded-full border bg-background px-1.5 text-xs tabular-nums">
          {tasks.length}
        </span>
        <ChevronDownIcon
          aria-hidden
          className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-open/card:rotate-180"
        />
      </summary>
      <ul className="divide-y border-t">{tasks.map(renderTask)}</ul>
    </details>
  );
}
