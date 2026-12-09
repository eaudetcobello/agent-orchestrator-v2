import type { JSX, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

/** One icon button of the action bar. Its tooltip shows `label`, then `title` below it, for example why it is disabled. */
export type BarAction = {
  id: string;
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
};

type ActionBarProps = {
  title?: ReactNode;
  actions: BarAction[];
};

/** A floating bar with an optional title on the left and icon buttons on the right. It knows nothing about the view that fills it. */
export function ActionBar({ title, actions }: ActionBarProps): JSX.Element {
  return (
    <TooltipProvider delayDuration={200}>
      <div
        role="toolbar"
        aria-label="Actions"
        className="flex min-h-11 min-w-72 items-center gap-4 rounded-lg border bg-background px-3 py-2 text-sm shadow-lg"
      >
        {title && <span className="min-w-0 truncate font-medium">{title}</span>}

        <div className="ml-auto flex shrink-0 items-center gap-1">
          {actions.map((action) => (
            <ActionButton key={action.id} action={action} />
          ))}
        </div>
      </div>
    </TooltipProvider>
  );
}

function ActionButton({ action }: { action: BarAction }): JSX.Element {
  return (
    <Tooltip>
      {/* A disabled button gets no pointer events, so the span carries the hover for its tooltip. */}
      <TooltipTrigger asChild>
        <span tabIndex={action.disabled ? 0 : -1} className="inline-flex">
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={action.label}
            disabled={action.disabled}
            onClick={action.onClick}
          >
            {action.icon}
          </Button>
        </span>
      </TooltipTrigger>

      <TooltipContent side="top" sideOffset={6} className="flex-col items-start gap-0.5">
        <span className="font-medium">{action.label}</span>
        {action.title && action.title !== action.label && (
          <span className="opacity-80">{action.title}</span>
        )}
      </TooltipContent>
    </Tooltip>
  );
}
