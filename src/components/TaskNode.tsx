import { Handle, type Node, type NodeProps, Position } from '@xyflow/react';
import { type CSSProperties, type JSX, type MouseEvent, useContext, type ReactNode } from 'react';
import {
  ArchiveIcon,
  CheckCheckIcon,
  CircleCheckIcon,
  ClipboardCheckIcon,
  CpuIcon,
  EllipsisIcon,
  EyeIcon,
  EyeOffIcon,
  FileSearchIcon,
  FlagIcon,
  FocusIcon,
  FolderLockIcon,
  GitCompareIcon,
  GitMergeIcon,
  HistoryIcon,
  LoaderCircleIcon,
  MessageCircleQuestionIcon,
  MessageSquareIcon,
  OctagonX,
  PlayIcon,
  TriangleAlertIcon,
  XIcon,
} from 'lucide-react';
import {
  isDone,
  type BacklogTask,
  type Model,
  type ModelKind,
  MODELS,
  type Run,
  type TaskModels,
  TaskStatus,
} from '../shared/types';
import { milestoneBranch } from '../shared/branches';
import { askTitle, FolderAnswerButtons, folderName } from './Ask';
import { askSummary } from '../shared/asks';
import {
  pendingBranch,
  primaryAction,
  type Readiness,
  type Refusal,
  type TaskChats,
  taskReadiness,
} from '../shared/readiness';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './ui/tooltip';
import { Card } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { TaskActionsContext } from '@/TaskActionsContext';

/** The data of a task node. Everything but `task` is added by the task graph. */
export type TaskNodeData = {
  task: BacklogTask;
  run?: Run;
  chats?: TaskChats;
  models?: TaskModels;
  /** True when another task depends on this one. */
  hasDependents?: boolean;
  /** The number of tasks hidden by folding this one, 0 when it is not folded. */
  hiddenCount?: number;
  /** The border color of the task's milestone when Color by milestone is on. */
  milestoneColor?: string;
  /** True when a task of the same milestone is hovered: the border turns blue and glows. */
  focused?: boolean;
  /** True while an agent works on the task: a running run or an answering chat about it. The border turns blue and a light runs along it. */
  active?: boolean;
};

export type TaskNodeType = Node<TaskNodeData, 'task'>;

// Fixed card size; dagre spaces the cards on the board with these same numbers.
export const NODE_WIDTH = 320;
export const NODE_HEIGHT = 136;

const MODEL_NAMES: Record<Model, string> = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };
const KIND_NAMES: Record<ModelKind, string> = { research: 'Research', work: 'Work' };
const RUN_NAMES: Record<Run['kind'], string> = { research: 'Research', work: 'Work' };
const DEFAULT_VALUE = 'default';

function modelName(model: Model | null): string {
  return model ? MODEL_NAMES[model] : 'Default';
}

function stopPropagation(event: MouseEvent): void {
  event.stopPropagation();
}

type TaskButtonProps = {
  label: string;
  refusal: Refusal | null;
  className: string;
  children: ReactNode;
  onClick(event: MouseEvent): void;
};

function TaskButton({
  label,
  refusal,
  className,
  children,
  onClick,
}: TaskButtonProps): JSX.Element {
  const button = (
    <Button
      variant="outline"
      size="xs"
      className={className}
      disabled={refusal !== null}
      onClick={onClick}
    >
      {children}
      {label}
    </Button>
  );

  if (!refusal) {
    return button;
  }

  // Disabled buttons receive neither pointer events nor keyboard focus.
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="group"
          aria-label={label}
          tabIndex={0}
          className="inline-flex rounded-md focus-visible:ring-2 focus-visible:ring-ring"
        >
          {button}
        </span>
      </TooltipTrigger>
      <TooltipContent sideOffset={6}>{refusal.message}</TooltipContent>
    </Tooltip>
  );
}

type RunStatusProps = {
  task: BacklogTask;
  run: Run;
  showChangesOnly: boolean;
};

// The status line of a node: what a running agent asks, its last step, or how the last run ended.
export function RunStatus({ task, run, showChangesOnly }: RunStatusProps): JSX.Element {
  const actions = useContext(TaskActionsContext);
  const name = RUN_NAMES[run.kind];

  if (run.state === 'running' && run.ask?.kind === 'folder') {
    return (
      <>
        <FolderLockIcon className="size-3 shrink-0 text-primary" />
        <span className="min-w-0 flex-1 cursor-help truncate" title={askTitle(run.ask)}>
          Asks for {folderName(run.ask.path)}
        </span>
        <FolderAnswerButtons
          ask={run.ask}
          onAnswer={actions.answerAsk}
          buttonClassName="nodrag nopan h-4 rounded-sm px-1.5 text-[10px]"
        />
      </>
    );
  }

  if (run.state === 'running' && run.ask && run.ask.kind !== 'folder') {
    const asked = run.ask;
    return (
      <>
        <MessageCircleQuestionIcon className="size-3 shrink-0 text-primary" />
        <span className="min-w-0 flex-1 cursor-help truncate" title={askTitle(asked)}>
          {askSummary(asked)}
        </span>
        <Button
          size="xs"
          className="nodrag nopan h-4 shrink-0 rounded-sm px-1.5 text-[10px]"
          onClick={(event) => {
            event.stopPropagation();
            actions.openAsk(task.id);
          }}
        >
          Answer
        </Button>
      </>
    );
  }

  if (run.state === 'running' && run.stopRequested) {
    return (
      <>
        <LoaderCircleIcon className="size-3 shrink-0 animate-spin text-muted-foreground" />
        <span
          className="min-w-0 flex-1 truncate text-muted-foreground"
          title="The agent is ending. Changes made so far stay in place."
        >
          Stopping {name.toLowerCase()}...
        </span>
      </>
    );
  }

  if (run.state === 'running') {
    return (
      <>
        <LoaderCircleIcon className="size-3 shrink-0 animate-spin text-primary" />
        <span className="shimmer min-w-0 flex-1 truncate" title={runningTitle(run)}>
          {run.step || 'Starting...'}
        </span>
        <Button
          variant="outline"
          className="nodrag nopan h-4 shrink-0 rounded-sm px-1.5 text-[10px]"
          onClick={(event) => {
            event.stopPropagation();
            actions.stop(task.id, run.id);
          }}
        >
          Stop
        </Button>
      </>
    );
  }

  if (run.state === 'failed') {
    return (
      <>
        <TriangleAlertIcon className="size-3 shrink-0 text-destructive" />
        <span
          className="min-w-0 cursor-help truncate text-destructive"
          title={run.error ?? undefined}
        >
          {name} failed: {run.error}
        </span>
      </>
    );
  }

  if (run.state === 'stopped') {
    return (
      <>
        <OctagonX className="size-3 shrink-0" />
        <span className="min-w-0 truncate">{name} stopped</span>
      </>
    );
  }

  const branch = pendingBranch(run);
  return (
    <>
      <CheckCheckIcon className="size-3 shrink-0 text-success" />
      <span className="min-w-0 flex-1 truncate text-success">{name} done</span>
      {branch !== null && (
        <Button
          variant="outline"
          className="nodrag nopan h-4 shrink-0 gap-1 rounded-sm px-1.5 text-[10px]"
          title={
            showChangesOnly
              ? `Review the changes of ${branch}`
              : `Review the changes of ${branch}, then merge it into ${mergeTargetName(task)}`
          }
          onClick={(event) => {
            event.stopPropagation();
            actions.showChanges(task.id);
          }}
        >
          {showChangesOnly ? (
            <GitCompareIcon className="size-2.5" />
          ) : (
            <GitMergeIcon className="size-2.5" />
          )}
          {showChangesOnly ? 'View changes' : 'Merge'}
        </Button>
      )}
    </>
  );
}

/** The hover text of a running status line: when the run started, then its last step. */
function runningTitle(run: Run): string | undefined {
  const lines: string[] = [];
  if (run.startedAt !== null) {
    const time = new Date(run.startedAt).toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
    });
    lines.push(`${RUN_NAMES[run.kind]} started at ${time}`);
  }
  if (run.step !== '') {
    lines.push(run.step);
  }
  return lines.length === 0 ? undefined : lines.join('\n');
}

/** Where Merge brings a task: its milestone branch, otherwise the project's current branch. */
function mergeTargetName(task: BacklogTask): string {
  return task.milestone === null ? 'the current branch' : milestoneBranch(task.milestone);
}

type TaskMenuProps = {
  task: BacklogTask;
  models: TaskModels;
  readiness: Readiness;
};

// The overflow menu of a node: every agent action, available or not, and the research and work models.
export function TaskMenu({ task, models, readiness }: TaskMenuProps): JSX.Element {
  const actions = useContext(TaskActionsContext);
  const kinds: ModelKind[] = ['research', 'work'];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          className="nodrag nopan ml-auto text-muted-foreground"
          aria-label="More actions"
          title="More actions"
          onClick={stopPropagation}
        >
          <EllipsisIcon />
        </Button>
      </DropdownMenuTrigger>
      {/* The portal still bubbles React events up to the node. */}
      <DropdownMenuContent align="end" className="min-w-44" onClick={stopPropagation}>
        <DropdownMenuItem
          disabled={readiness.research !== null}
          onSelect={() => actions.research(task.id)}
        >
          <FileSearchIcon />
          {task.hasPlan ? 'Research again' : 'Create plan'}
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={readiness.review !== null}
          onSelect={() => actions.review(task.id)}
        >
          <ClipboardCheckIcon />
          Review plan
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={readiness.start !== null}
          onSelect={() => actions.start(task.id)}
        >
          <PlayIcon />
          Start work
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {kinds.map((kind) => (
          <DropdownMenuSub key={kind}>
            <DropdownMenuSubTrigger>
              <CpuIcon />
              {KIND_NAMES[kind]} model: {modelName(models[kind])}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent onClick={stopPropagation}>
              {/* Stays enabled during a run: a change applies to the next run. */}
              <DropdownMenuRadioGroup
                value={models[kind] ?? DEFAULT_VALUE}
                onValueChange={(value) => {
                  const model = value === DEFAULT_VALUE ? null : (value as Model);
                  actions.setModel(task.id, kind, model);
                }}
              >
                <DropdownMenuRadioItem value={DEFAULT_VALUE}>Default</DropdownMenuRadioItem>
                {MODELS.map((model) => (
                  <DropdownMenuRadioItem key={model} value={model}>
                    {MODEL_NAMES[model]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Canvas card for one Backlog.md task: id, status, title, the state of its agent run and the agent buttons.
export function TaskNode({ data }: NodeProps<TaskNodeType>): JSX.Element {
  const {
    task,
    run,
    hasDependents = false,
    hiddenCount = 0,
    milestoneColor,
    focused,
    active,
  } = data;
  const models = data.models ?? { research: null, work: null };
  const done = isDone(task.status);
  const readiness = taskReadiness(task, run, data.chats);
  const primary = primaryAction(task, run);
  const unmerged = pendingBranch(run) !== null;
  const folded = hiddenCount > 0;

  const actions = useContext(TaskActionsContext);

  function handleResearch(event: MouseEvent): void {
    event.stopPropagation();
    actions.research(task.id);
  }

  function handleReview(event: MouseEvent): void {
    event.stopPropagation();
    actions.review(task.id);
  }

  function handleFocusMilestone(): void {
    if (task.milestone) {
      actions.focusMilestone?.(task.milestone.id);
    }
  }

  function handleStart(event: MouseEvent): void {
    event.stopPropagation();
    actions.start(task.id);
  }

  // The Card draws its border with a ring, so the milestone color goes in the ring color variable.
  // The focus and active borders win over it.
  const milestoneStyle =
    milestoneColor && !focused && !active
      ? ({ '--tw-ring-color': milestoneColor } as CSSProperties)
      : undefined;

  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <ContextMenu>
        <ContextMenuTrigger>
          <Card
            className={cn(
              'cursor-pointer gap-1 rounded-md px-3 py-2 text-[13px] shadow-none',
              milestoneColor && 'ring-2',
              active && 'task-node--active ring-2 ring-blue-500',
              focused && 'task-node--focused ring-2 ring-blue-500',
            )}
            style={{ width: NODE_WIDTH, height: NODE_HEIGHT, ...milestoneStyle }}
          >
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
              {done && <CircleCheckIcon className="size-4 text-success" aria-label="Completed" />}
              <span className="font-semibold">{task.id}</span>
              {folded && (
                <span
                  className="rounded-sm border px-1 text-[10px]"
                  title={`${hiddenCount} tasks to the right are hidden`}
                >
                  {hiddenCount} hidden
                </span>
              )}
              <Select
                value={task.status}
                onValueChange={(status) => actions.setStatus(task.id, status as TaskStatus)}
              >
                <SelectTrigger
                  size="sm"
                  className="nodrag nopan ml-auto gap-1 px-1.5 text-[10px] data-[size=sm]:h-5 [&_svg:not([class*='size-'])]:size-3"
                  onClick={stopPropagation}
                >
                  <SelectValue />
                </SelectTrigger>
                {/* The portal still bubbles React events up to the node. */}
                <SelectContent onClick={stopPropagation}>
                  {Object.values(TaskStatus).map((status) => (
                    <SelectItem key={status} value={status}>
                      {status}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <button
              type="button"
              className="line-clamp-2 cursor-pointer text-left leading-4 font-medium wrap-anywhere hover:underline"
              title={task.title}
              onClick={handleReview}
            >
              {task.title}
            </button>
            {run && (
              <div
                className="flex h-4 min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground"
                role="status"
              >
                <RunStatus task={task} run={run} showChangesOnly={readiness.merge !== null} />
              </div>
            )}
            {/* Disabled buttons pass clicks through to this row. Keep them off the card. */}
            <div
              className="nodrag nopan mt-auto flex cursor-default gap-1"
              onClick={stopPropagation}
            >
              {/* Stop, Answer and the changes stay in the status line, so the row shows only the plan and work steps. */}
              <TooltipProvider delayDuration={200}>
                {primary === 'research' && (
                  <TaskButton
                    label="Create plan"
                    refusal={readiness.research}
                    className="h-6 gap-1 px-2 text-[11px]"
                    onClick={handleResearch}
                  >
                    <FileSearchIcon className="size-3" />
                  </TaskButton>
                )}
                {primary === 'review' && (
                  <TaskButton
                    label="Review plan"
                    refusal={readiness.review}
                    className="h-6 gap-1 px-2 text-[11px]"
                    onClick={handleReview}
                  >
                    {task.planDisapproved ? (
                      <XIcon className="size-3 text-destructive" aria-label="Disapproved" />
                    ) : (
                      <ClipboardCheckIcon className="size-3" />
                    )}
                  </TaskButton>
                )}
                {primary === 'start' && (
                  <TaskButton
                    label="Start work"
                    refusal={readiness.start}
                    className="h-6 gap-1 px-2 text-[11px]"
                    onClick={handleStart}
                  >
                    <PlayIcon className="size-3" />
                  </TaskButton>
                )}
              </TooltipProvider>
              <TaskMenu task={task} models={models} readiness={readiness} />
            </div>
          </Card>
        </ContextMenuTrigger>
        <ContextMenuContent onClick={stopPropagation}>
          <ContextMenuGroup>
            <ContextMenuItem
              disabled={task.milestone === null}
              onClick={(event) => {
                event.stopPropagation();
                actions.chatAboutMilestone(task);
              }}
            >
              <FlagIcon />
              {task.milestone ? 'Chat about this milestone' : 'Chat about this milestone (none)'}
            </ContextMenuItem>
            <ContextMenuItem
              onClick={(event) => {
                event.stopPropagation();
                actions.chatAboutTask(task);
              }}
            >
              <MessageSquareIcon />
              Chat about this task
            </ContextMenuItem>
          </ContextMenuGroup>
          <ContextMenuSeparator />
          <ContextMenuGroup>
            {/* A Done task may have a recorded merge. The view says so when it has none. */}
            <ContextMenuItem
              disabled={!done && !unmerged}
              onClick={(event) => {
                event.stopPropagation();
                actions.showChanges(task.id);
              }}
            >
              <GitCompareIcon />
              Show changes
            </ContextMenuItem>
            <ContextMenuItem
              onClick={(event) => {
                event.stopPropagation();
                actions.showHistory(task.id);
              }}
            >
              <HistoryIcon />
              View history
            </ContextMenuItem>
          </ContextMenuGroup>
          <ContextMenuSeparator />
          <ContextMenuGroup>
            {task.milestone && actions.focusMilestone && (
              <ContextMenuItem onSelect={handleFocusMilestone}>
                <FocusIcon />
                Focus milestone
              </ContextMenuItem>
            )}
            {folded ? (
              <ContextMenuItem
                onClick={(event) => {
                  event.stopPropagation();
                  actions.showDependents(task.id);
                }}
              >
                <EyeIcon />
                Show hidden tasks
              </ContextMenuItem>
            ) : (
              <ContextMenuItem
                disabled={!hasDependents}
                onClick={(event) => {
                  event.stopPropagation();
                  actions.hideDependents(task.id);
                }}
              >
                <EyeOffIcon />
                Hide all tasks to the right
              </ContextMenuItem>
            )}
          </ContextMenuGroup>
          <ContextMenuSeparator />
          <ContextMenuGroup>
            <ContextMenuItem
              variant="destructive"
              onClick={(event) => {
                event.stopPropagation();
                actions.archive(task.id);
              }}
            >
              <ArchiveIcon />
              Archive
            </ContextMenuItem>
          </ContextMenuGroup>
        </ContextMenuContent>
      </ContextMenu>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </>
  );
}
