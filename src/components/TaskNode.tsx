import { Handle, type Node, type NodeProps, Position } from '@xyflow/react';
import { TaskStatus, type BacklogTask } from '../shared/types';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { ArchiveIcon, CheckCheckIcon, LoaderCircleIcon, OctagonX } from 'lucide-react';
import { useContext, useEffect, useState } from 'react';
import { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import {
  BashInput,
  FileReadInput,
  GlobInput,
  GrepInput,
} from '@anthropic-ai/claude-agent-sdk/sdk-tools';
import { ReviewContext } from '@/ReviewContext';

export type TaskNodeType = Node<{ task: BacklogTask }, 'task'>;

// Fixed card size; dagre spaces the cards on the board with these same numbers.
export const NODE_WIDTH = 320;
export const NODE_HEIGHT = 136;

function describeAgentMessage(message: SDKMessage): string | null {
  if (message.type !== 'assistant') {
    return null;
  }
  const toolCall = message.message.content.find((block) => block.type === 'tool_use');
  if (!toolCall) {
    return null;
  }
  switch (toolCall.name) {
    case 'Read':
      return `Read ${(toolCall.input as FileReadInput).file_path.split('/').pop()}`;
    case 'Glob':
      return `Glob ${(toolCall.input as GlobInput).pattern}`;
    case 'Grep':
      return `Grep ${(toolCall.input as GrepInput).pattern}`;
    case 'Bash':
      return (toolCall.input as BashInput).description ?? 'Bash';
    default:
      return toolCall.name;
  }
}

// Canvas card for one Backlog.md task: id, status, title and the agent buttons.
export function TaskNode({ data }: NodeProps<TaskNodeType>) {
  const { task } = data;
  const muted = task.status === TaskStatus.DONE || !task.isReady;

  const [isResearching, setIsResearching] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);
  const [researchSuccess, setResearchSuccess] = useState<boolean>(false);
  const [isCanceled, setIsCanceled] = useState<boolean>(false);

  const [lastActivity, setLastActivity] = useState<string | null>(null);

  const openReview = useContext(ReviewContext);

  useEffect(() => {
    function handleAgentMessage(messageTaskId: string, message: SDKMessage) {
      if (messageTaskId !== task.id) {
        return;
      }
      console.log(task.id, message);
      // Most messages (tool results, text) have no activity; keep the last one shown.
      const activity = describeAgentMessage(message);
      if (activity) {
        setLastActivity(activity);
      }
    }
    return window.electronAPI.onAgentMessage(handleAgentMessage);
  }, [task.id]);

  async function handleResearch(event: React.MouseEvent) {
    event.stopPropagation();
    setIsCanceled(false);
    setIsResearching(true);
    setResearchSuccess(false);
    setResearchError(null);
    setLastActivity(null);
    try {
      const result = await window.electronAPI.researchTask(task.id);
      if (result !== null) {
        setResearchSuccess(true);
      }
    } catch (error) {
      setResearchError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsResearching(false);
    }
  }

  function handleCancel(event: React.MouseEvent) {
    event.stopPropagation();
    setIsCanceled(true);
    window.electronAPI.cancelAgent(task.id);
  }

  function handleReview(event: React.MouseEvent) {
    event.stopPropagation();
    openReview(task.id);
  }

  function handleStart(event: React.MouseEvent) {
    event.stopPropagation();
    console.log('Start', task.id);
  }

  return (
    <>
      <Handle type="target" position={Position.Left} />
      <ContextMenu>
        <ContextMenuTrigger>
          <Card
            className={cn(
              'gap-1 rounded-md px-3 py-2 text-[13px] shadow-none',
              muted && 'opacity-45',
            )}
            style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}
          >
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <span className="font-semibold">{task.id}</span>
              <Select
                value={task.status}
                onValueChange={(status) =>
                  window.electronAPI.setTaskStatus(task.id, status as TaskStatus)
                }
              >
                <SelectTrigger
                  size="sm"
                  className="nodrag nopan ml-auto gap-1 px-1.5 text-[10px] data-[size=sm]:h-5 [&_svg:not([class*='size-'])]:size-3"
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
            <div className="line-clamp-2 leading-tight" title={task.title}>
              {task.title}
            </div>
            <div
              className="flex h-4 min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground"
              role="status"
            >
              {isResearching && (
                <>
                  <LoaderCircleIcon className="size-3 shrink-0 animate-spin text-primary" />
                  <span
                    className="shimmer min-w-0 flex-1 truncate"
                    title={lastActivity ?? undefined}
                  >
                    {lastActivity ?? 'Starting...'}
                  </span>
                  <Button
                    variant="outline"
                    className="nodrag nopan h-4 shrink-0 rounded-sm px-1.5 text-[10px]"
                    onClick={handleCancel}
                  >
                    Cancel
                  </Button>
                </>
              )}
              {!isResearching && researchError && (
                <span className="min-w-0 truncate text-destructive" title={researchError}>
                  {researchError}
                </span>
              )}
              {!isResearching && !researchError && researchSuccess && (
                <>
                  <CheckCheckIcon className="size-3 shrink-0 text-success" />
                  <span className="min-w-0 truncate text-success" title="Done">
                    Research done
                  </span>
                </>
              )}
              {!isResearching && isCanceled && (
                <>
                  <OctagonX className="size-3 shrink-0" />
                  <span className="min-w-0 truncate" title="Done">
                    Canceled
                  </span>
                </>
              )}
            </div>
            <div className="nodrag nopan mt-auto flex gap-1">
              <Button
                variant="outline"
                size="xs"
                className="h-6 px-2 text-[11px]"
                disabled={isResearching}
                onClick={handleResearch}
              >
                Research
              </Button>
              <Button
                variant="outline"
                size="xs"
                className="h-6 px-2 text-[11px]"
                disabled={isResearching}
                onClick={handleReview}
              >
                Review
              </Button>
              <Button
                variant="outline"
                size="xs"
                className="h-6 px-2 text-[11px]"
                disabled={isResearching}
                onClick={handleStart}
              >
                Start
              </Button>
            </div>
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
