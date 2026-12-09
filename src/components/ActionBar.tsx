import type { JSX, ReactNode } from 'react';
import { LoaderCircleIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** One button of the action bar. `title` is its tooltip, for example why it is disabled. */
export type BarAction = {
  id: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
};

/** The progress line of the bar. `busy` shows a spinner, `detail` is the tooltip of the text, and `onStop` adds a Stop button. */
export type BarStatus = {
  text: string;
  busy: boolean;
  failed?: boolean;
  detail?: string;
  onStop?: () => void;
};

type ActionBarProps = {
  title?: ReactNode;
  actions: BarAction[];
  status?: BarStatus | null;
};

/** A floating bar of actions with an optional title and progress line. It knows nothing about the view that fills it. */
export function ActionBar({ title, actions, status }: ActionBarProps): JSX.Element {
  return (
    <div
      role="toolbar"
      aria-label="Actions"
      className="flex max-w-[95vw] flex-wrap items-center gap-2 rounded-lg border bg-background px-3 py-2 text-sm shadow-lg"
    >
      {title && <span className="mr-1 font-medium">{title}</span>}

      {actions.map((action) => (
        <Button
          key={action.id}
          variant="outline"
          size="sm"
          disabled={action.disabled}
          title={action.title}
          onClick={action.onClick}
        >
          {action.icon}
          {action.label}
        </Button>
      ))}

      {status && (
        <div role="status" className="flex items-center gap-2 border-l pl-3">
          {status.busy && <LoaderCircleIcon className="size-3.5 animate-spin text-primary" />}
          <span
            className={cn(
              'max-w-[40ch] truncate',
              status.failed ? 'text-destructive' : 'text-muted-foreground',
            )}
            title={status.detail}
          >
            {status.text}
          </span>
          {status.onStop && (
            <Button variant="outline" size="sm" onClick={status.onStop}>
              Stop
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
