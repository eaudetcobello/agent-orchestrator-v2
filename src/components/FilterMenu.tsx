import { useReactFlow } from '@xyflow/react';
import { type JSX, useEffect, useRef } from 'react';
import { FilterIcon } from 'lucide-react';
import type { Milestone } from '../shared/types';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

// The radio value of All tasks. Milestone ids look like m-0, so it never matches one.
const ALL = '';

type FilterMenuProps = {
  milestones: Milestone[];
  /** The id of the milestone shown, null for all tasks. */
  milestone: string | null;
  onMilestone: (id: string | null) => void;
  colorByMilestone: boolean;
  onColorByMilestone: (on: boolean) => void;
};

/** The filter button of the canvas and its menu: all tasks or the tasks of one milestone, and Color by milestone. Renders inside ReactFlow: a change of milestone fits the view to the tasks shown. */
export function FilterMenu({
  milestones,
  milestone,
  onMilestone,
  colorByMilestone,
  onColorByMilestone,
}: FilterMenuProps): JSX.Element {
  const { fitView } = useReactFlow();
  const first = useRef(true);

  useEffect(() => {
    // The first fit comes from the fitView prop of ReactFlow.
    if (first.current) {
      first.current = false;
      return;
    }
    void fitView();
  }, [milestone, fitView]);

  const current = milestones.find((candidate) => candidate.id === milestone);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="bg-background shadow-sm">
          <FilterIcon />
          {current ? current.title : 'All tasks'}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-auto min-w-56">
        <DropdownMenuLabel>Milestone</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={milestone ?? ALL}
          onValueChange={(value) => onMilestone(value === ALL ? null : value)}
        >
          <DropdownMenuRadioItem value={ALL}>All tasks</DropdownMenuRadioItem>
          {milestones.map((candidate) => (
            <DropdownMenuRadioItem key={candidate.id} value={candidate.id}>
              {candidate.title}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {milestones.length === 0 && (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">No task has a milestone.</p>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          checked={colorByMilestone}
          onCheckedChange={(on) => onColorByMilestone(on === true)}
        >
          Color by milestone
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
