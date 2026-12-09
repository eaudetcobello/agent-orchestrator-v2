import type { JSX, ReactNode } from 'react';
import { Button } from '@/components/ui/button';

/** One button of the action bar. `title` is its tooltip, for example why it is disabled. */
export type BarAction = {
  id: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
};

type ActionBarProps = {
  title?: ReactNode;
  actions: BarAction[];
};

/** A floating bar of actions with an optional title. It knows nothing about the view that fills it. */
export function ActionBar({ title, actions }: ActionBarProps): JSX.Element {
  return (
    <div
      role="toolbar"
      aria-label="Actions"
      className="flex flex-wrap items-center gap-2 rounded-lg border bg-background px-3 py-2 text-sm shadow-lg"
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
    </div>
  );
}
