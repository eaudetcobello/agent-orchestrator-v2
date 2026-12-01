import { Handle, type Node, type NodeProps, Position } from '@xyflow/react';
import { TaskStatus, type Task } from '../shared/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { ArchiveIcon } from 'lucide-react';

export type TaskNodeType = Node<{ task: Task }, 'task'>;

const ACTIONS = ['Research', 'Review', 'Start'] as const;

// Canvas card for one Backlog.md task: id, status, title and the agent buttons.
export function TaskNode({ data }: NodeProps<TaskNodeType>) {
  const { task } = data;
  // Done tasks and tasks with an unfinished dependency are muted.
  const muted = task.status === 'Done' || !task.isReady;

  return (
    <>
      <Handle type="target" position={Position.Left} />
      <ContextMenu>
        <ContextMenuTrigger>
          <Card
            size="sm"
            className={cn('h-[120px] w-[260px] gap-2', muted && 'opacity-50')}
          >
            <CardContent className="flex h-full flex-col gap-2">
              <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                <span>{task.id}</span>
                <Select
                  value={task.status}
                  onValueChange={(status) =>
                    window.electronAPI.setTaskStatus(
                      task.id,
                      status as TaskStatus,
                    )
                  }
                >
                  <SelectTrigger
                    size="sm"
                    className="nodrag text-xs"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  {/* The portal still bubbles React events up to the node. */}
                  <SelectContent onClick={(event) => event.stopPropagation()}>
                    {Object.values(TaskStatus).map((status) => (
                      <SelectItem key={status} value={status}>
                        {status}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex-1 truncate font-medium">{task.title}</div>
              <div className="flex gap-2">
                {ACTIONS.map((action) => (
                  <Button
                    key={action}
                    size="xs"
                    variant={action === 'Start' ? 'default' : 'outline'}
                    className="nodrag"
                    onClick={(event) => {
                      event.stopPropagation();
                      console.log(action, task.id);
                    }}
                  >
                    {action}
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuGroup>
            <ContextMenuItem
              variant="destructive"
              onClick={(event) => {
                event.stopPropagation();
                window.electronAPI.archiveTask(task.id);
              }}
            >
              <ArchiveIcon />
              Archive
            </ContextMenuItem>
          </ContextMenuGroup>
        </ContextMenuContent>
      </ContextMenu>
      <Handle type="source" position={Position.Right} />
    </>
  );
}
