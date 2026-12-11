import { Handle, type Node, type NodeProps, Position } from '@xyflow/react';
import { type CSSProperties, type JSX, type MouseEvent, useContext, type ReactNode } from 'react';
import {
  ArchiveIcon,
  CheckCheckIcon,
  CheckIcon,
  CircleCheckIcon,
  CpuIcon,
  EyeIcon,
  EyeOffIcon,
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
import { pendingBranch, taskReadiness, type Refusal, type TaskChats } from '../shared/readiness';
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
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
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

// One letter per model on the button, a dash for the default.
function modelLetter(model: Model | null): string {
  return model ? MODEL_NAMES[model][0] : '–';
}

function stopPropagation(event: MouseEvent): void {
  event.stopPropagation();
}

// The hint of an allowed Review button: where the plan stands.
function reviewTitle(task: BacklogTask): string {
  if (task.planApproved) {
    return 'The plan is approved. Click to read it again.';
  }
  if (task.planDisapproved) {
    return 'The plan is disapproved. Click to read it again.';
  }
  return 'Read the plan, then approve it';
}

// The hint of an allowed Start button: whether the work is done, waiting for Merge, or not started.
function startTitle(task: BacklogTask, unmerged: boolean): string | undefined {
  if (isDone(task.status)) {
    return 'The task is Done. Click to work on it again.';
  }
  if (unmerged) {
    return 'The work is done. Merge it, or click to work on it again.';
  }
  return undefined;
}

type TaskButtonProps = {
  label: string;
  refusal: Refusal | null;
  className: string;
  title?: string;
  children: ReactNode;
  onClick(event: MouseEvent): void;
};

function TaskButton({
  label,
  refusal,
  className,
  title,
  children,
  onClick,
}: TaskButtonProps): JSX.Element {
  const button = (
    <Button
      variant="outline"
      size="xs"
      className={className}
      disabled={refusal !== null}
      title={refusal ? undefined : title}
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
function RunStatus({ task, run, showChangesOnly }: RunStatusProps): JSX.Element {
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

  if (run.state === 'running') {
    return (
      <>
        <LoaderCircleIcon className="size-3 shrink-0 animate-spin text-primary" />
        <span className="shimmer min-w-0 flex-1 truncate" title={run.step || undefined}>
          {run.step || 'Starting...'}
        </span>
        <Button
          variant="outline"
          className="nodrag nopan h-4 shrink-0 rounded-sm px-1.5 text-[10px]"
          onClick={(event) => {
            event.stopPropagation();
            actions.stop(task.id);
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

/** Where Merge brings a task: its milestone branch, otherwise the project's current branch. */
function mergeTargetName(task: BacklogTask): string {
  return task.milestone === null ? 'the current branch' : milestoneBranch(task.milestone);
}

type ModelMenuProps = {
  taskId: string;
  models: TaskModels;
};

// The model button of a node: shows the research and work models, and chooses them.
function ModelMenu({ taskId, models }: ModelMenuProps): JSX.Element {
  const actions = useContext(TaskActionsContext);
  const kinds: ModelKind[] = ['research', 'work'];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* Stays enabled during a run: a change applies to the next run. */}
        <Button
          variant="ghost"
          size="xs"
          className="nodrag nopan ml-auto h-6 gap-0.5 px-1 text-[11px] text-muted-foreground"
          aria-label="Models"
          title={`Research model: ${modelName(models.research)}\nWork model: ${modelName(models.work)}`}
          onClick={stopPropagation}
        >
          <CpuIcon className="size-3" />
          {modelLetter(models.research)}/{modelLetter(models.work)}
        </Button>
      </DropdownMenuTrigger>
      {/* The portal still bubbles React events up to the node. */}
      <DropdownMenuContent align="end" className="min-w-40" onClick={stopPropagation}>
        {kinds.map((kind, index) => (
          <div key={kind}>
            {index > 0 && <DropdownMenuSeparator />}
            <DropdownMenuLabel>{KIND_NAMES[kind]} model</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={models[kind] ?? DEFAULT_VALUE}
              onValueChange={(value) => {
                const model = value === DEFAULT_VALUE ? null : (value as Model);
                actions.setModel(taskId, kind, model);
              }}
            >
              <DropdownMenuRadioItem value={DEFAULT_VALUE}>Default</DropdownMenuRadioItem>
              {MODELS.map((model) => (
                <DropdownMenuRadioItem key={model} value={model}>
                  {MODEL_NAMES[model]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </div>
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
  // The work step looks done once a work run waits for Merge or the task is Done.
  const unmerged = pendingBranch(run) !== null;
  const worked = unmerged || done;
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
              <TooltipProvider delayDuration={200}>
                {/* With a plan the step looks done but stays clickable, to research again. */}
                <TaskButton
                  label="Research"
                  refusal={readiness.research}
                  className={cn(
                    'h-6 px-2 text-[11px]',
                    task.hasPlan && 'gap-1 text-muted-foreground',
                  )}
                  title={
                    task.hasPlan ? 'The task has a plan. Click to research it again.' : undefined
                  }
                  onClick={handleResearch}
                >
                  {task.hasPlan && <CheckIcon className="size-3 text-success" />}
                </TaskButton>
                <TaskButton
                  label="Review"
                  refusal={readiness.review}
                  className={cn(
                    'h-6 px-2 text-[11px]',
                    (task.planApproved || task.planDisapproved) && 'gap-1 text-muted-foreground',
                  )}
                  title={reviewTitle(task)}
                  onClick={handleReview}
                >
                  {task.planApproved && <CheckIcon className="size-3 text-success" />}
                  {task.planDisapproved && <XIcon className="size-3 text-destructive" />}
                </TaskButton>
                <TaskButton
                  label="Start"
                  refusal={readiness.start}
                  className={cn('h-6 px-2 text-[11px]', worked && 'gap-1 text-muted-foreground')}
                  title={startTitle(task, unmerged)}
                  onClick={handleStart}
                >
                  {worked && <CheckIcon className="size-3 text-success" />}
                </TaskButton>
              </TooltipProvider>
              <ModelMenu taskId={task.id} models={models} />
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
