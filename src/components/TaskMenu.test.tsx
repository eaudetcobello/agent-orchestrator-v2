import type { PropsWithChildren, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { taskReadiness } from '../shared/readiness';
import type { BacklogTask } from '../shared/types';
import { TaskMenu } from './TaskNode';

vi.mock('./ui/dropdown-menu', async () => {
  const { createElement } = await import('react');

  function Container({ children }: PropsWithChildren): ReactNode {
    return children;
  }

  function Content({ children }: PropsWithChildren): ReactNode {
    return createElement('div', null, children);
  }

  function Item({ children, disabled }: PropsWithChildren<{ disabled?: boolean }>): ReactNode {
    return createElement('button', { disabled }, children);
  }

  function Separator(): ReactNode {
    return createElement('hr');
  }

  return {
    DropdownMenu: Container,
    DropdownMenuTrigger: Container,
    DropdownMenuContent: Content,
    DropdownMenuItem: Item,
    DropdownMenuRadioGroup: Container,
    DropdownMenuRadioItem: Item,
    DropdownMenuSeparator: Separator,
    DropdownMenuSub: Container,
    DropdownMenuSubContent: Content,
    DropdownMenuSubTrigger: Container,
  };
});

const task: BacklogTask = {
  id: 'TASK-1',
  title: 'A task',
  status: 'In Progress',
  dependencies: [],
  parentTaskId: null,
  isReady: true,
  hasPlan: true,
  planApproved: true,
  planDisapproved: false,
  milestone: null,
};

function renderMenu(value: BacklogTask): string {
  return renderToStaticMarkup(
    <TaskMenu
      task={value}
      models={{ research: null, work: 'opus' }}
      readiness={taskReadiness(value, null)}
    />,
  );
}

describe('TaskMenu', () => {
  it('offers the task actions and both model menus from a visible overflow trigger', () => {
    const html = renderMenu(task);

    expect(html).toContain('aria-label="More actions"');
    expect(html).toContain('Research again');
    expect(html).toContain('Review plan');
    expect(html).toContain('Start work');
    expect(html).toContain('Research model: Default');
    expect(html).toContain('Work model: Opus');
    expect(html).toContain('Sonnet');
    expect(html).toContain('Haiku');
  });

  it('disables unavailable task actions', () => {
    const withoutPlan = renderMenu({ ...task, hasPlan: false, planApproved: false });

    expect(withoutPlan).toContain('Create plan');
    expect(withoutPlan.match(/<button disabled="">/g)).toHaveLength(2);
    expect(renderMenu(task)).not.toContain('<button disabled="">');
  });
});
