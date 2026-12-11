import {
  Background,
  BackgroundVariant,
  Controls,
  type Edge,
  ReactFlow,
  type ReactFlowInstance,
  type Viewport,
} from '@xyflow/react';
import { type JSX, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BacklogTask,
  GraphLayout,
  Milestone,
  ProgressItem,
  Run,
  Sequence,
  TaskModels,
} from '../shared/types';
import { dependentsMap, dependentsOf, hiddenTasks } from '../hide';
import { layoutTasks } from '../layout';
import { milestoneColors, milestonesOf } from '../milestones';
import { type TaskActions, TaskActionsContext } from '../TaskActionsContext';
import { ChevronLeftIcon, ChevronRightIcon, MessageSquareIcon } from 'lucide-react';
import { ActionBar } from './ActionBar';
import type { ChatTarget } from './ChatDialog';
import { FilterMenu } from './FilterMenu';
import { type ChatProgress, ProgressCard } from './ProgressCard';
import { type BarHandlers, milestoneActions } from './milestoneActions';
import { RoutedEdge } from './RoutedEdge';
import { TaskNode, type TaskNodeType } from './TaskNode';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// Declared outside the component: a new object on each render makes React Flow remount every node.
const nodeTypes = { task: TaskNode };
const edgeTypes = { routed: RoutedEdge };

/** How long the milestone highlight stays after the cursor leaves a task, in milliseconds. */
const HOVER_CLEAR_DELAY = 120;

/** How long the canvas takes to fade out, and then in again, when the milestone changes, in milliseconds. Matches the viewport transition in index.css. */
const FADE_DURATION = 150;

/** How long the view takes to move to a task of the milestone already shown, in milliseconds. */
const GO_TO_DURATION = 300;

/** The task to move the view to. An object, so going to the same task twice moves the view again. */
type GoToTarget = { taskId: string };

/** A request from outside the canvas to show a task or a milestone. A new `serial` asks again for the same one. */
export type CanvasFocus = {
  kind: 'task' | 'milestone';
  id: string;
  serial: number;
};

/** What a project's canvas shows, kept when another project is opened so coming back restores it. */
export type GraphView = {
  viewport: Viewport;
  milestone: string | null;
  collapsed: ReadonlySet<string>;
  colorByMilestone: boolean;
};

type TaskGraphProps = {
  tasks: BacklogTask[];
  /** How the arrows are drawn, from the settings. */
  graphLayout: GraphLayout;
  runs: Record<string, Run>;
  models: Record<string, TaskModels>;
  /** The last sequence of the project, null without one. */
  sequence: Sequence | null;
  onSequence: BarHandlers['onSequence'];
  onReviewAll: BarHandlers['onReviewAll'];
  onStopSequence: () => void;
  /** Opens a chat about what the action bar is about. */
  onChat: (target: ChatTarget) => void;
  /** Asks the milestone chat to open the milestone's pull request, and opens that chat. */
  onOpenMilestonePr: (target: ChatTarget) => void;
  /** Opens the chat in the project's root folder, given the chat of the milestone shown, if any, so its menu can switch to it. */
  onProjectChat: (milestone: ChatTarget | undefined) => void;
  /** The answering chats whose dialog was closed. Their tasks show as in progress. */
  chats: ChatProgress[];
  /** The lines of the progress card. */
  progress: ProgressItem[];
  /** Drops the lines of the progress card that no longer run. */
  onClearProgress: () => void;
  /** The view to restore on mount, undefined to fit all tasks. */
  savedView: GraphView | undefined;
  /** Receives the view when the canvas unmounts, so the next mount can restore it. */
  onSaveView: (view: GraphView) => void;
  /** The task or milestone to show, null for none. A task shows like a line of the progress card; a milestone shows like the filter. */
  focus: CanvasFocus | null;
};

/** The canvas of a project's tasks. A task can be folded from its context menu, which hides every task that depends on it; the same menu opens a chat about the task or its milestone. The filter menu shows all tasks or the tasks of one milestone, and can color the border of each task by its milestone. Hovering a task with a milestone, or a link between two tasks of one milestone, fades the tasks of other milestones and makes the tasks of its milestone glow blue. A task with a running run, or with an answering chat whose dialog was closed, has a blue border with a light running around it. Clicking a task shows its milestone and fits the view to it; double-clicking a task opens its plan view. The action bar always shows at the bottom. With all tasks shown its only button opens the project chat. With a milestone chosen it opens a chat about the milestone, can research, review or work on its tasks in order, and can open the pull request of the milestone branch, and two buttons on its right focus the previous and next milestone. A card at the top right lists the sequences, runs and answering chats whose dialog was closed, newest first, with past lines fading; a running line has a Stop button. Clicking a run line shows the milestone of its task and centers the task, clicking a chat line opens the chat again. On unmount it hands its view (viewport, filter, folds) to `onSaveView`; a mount with `savedView` shows that view again. */
export function TaskGraph({
  tasks,
  graphLayout,
  runs,
  models,
  sequence,
  onSequence,
  onReviewAll,
  onStopSequence,
  onChat,
  onOpenMilestonePr,
  onProjectChat,
  chats,
  progress,
  onClearProgress,
  savedView,
  onSaveView,
  focus,
}: TaskGraphProps): JSX.Element {
  const parentActions = useContext(TaskActionsContext);

  // The folded tasks. The hidden tasks are computed from the current tasks, so a new dependent is hidden too.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(
    () => savedView?.collapsed ?? new Set(),
  );
  // The id of the milestone to show, null for all tasks.
  const [milestone, setMilestone] = useState<string | null>(savedView?.milestone ?? null);
  const [colorByMilestone, setColorByMilestone] = useState(savedView?.colorByMilestone ?? false);
  // The milestone of the hovered task: the tasks of other milestones fade. Null when no task with a milestone is hovered.
  const [hoveredMilestone, setHoveredMilestone] = useState<string | null>(null);
  // Clears the highlight shortly after the cursor leaves a task, so moving to the next task
  // across the gap keeps it instead of flashing every task back to full opacity.
  const clearTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [flow, setFlow] = useState<ReactFlowInstance<TaskNodeType> | null>(null);
  // True while the canvas fades out before showing another milestone, and until the view fits the new tasks.
  const [faded, setFaded] = useState(false);
  const fadeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // The task to center once it is on the canvas, null when there is none.
  const [goToTarget, setGoToTarget] = useState<GoToTarget | null>(null);
  // True until the first fit is skipped, so a restored viewport is not replaced by a fit.
  const restoring = useRef(savedView !== undefined);

  // The view state and save callback of the last render, read when the canvas unmounts.
  const latest = useRef({ milestone, collapsed, colorByMilestone, onSaveView });
  latest.current = { milestone, collapsed, colorByMilestone, onSaveView };

  // Saves the view when the canvas unmounts, for example when another project is opened.
  useEffect(() => {
    if (flow === null) {
      return;
    }
    const instance = flow;

    function saveView(): void {
      const { onSaveView: save, ...state } = latest.current;
      save({ ...state, viewport: instance.getViewport() });
    }
    return saveView;
  }, [flow]);

  useEffect(() => {
    function cancelTimers(): void {
      clearTimeout(clearTimer.current);
      clearTimeout(fadeTimer.current);
    }
    return cancelTimers;
  }, []);

  const dependents = useMemo(() => dependentsMap(tasks), [tasks]);
  const milestones = useMemo(() => milestonesOf(tasks), [tasks]);
  const colors = useMemo(() => milestoneColors(milestones), [milestones]);

  // A milestone with no task left shows all tasks.
  const shownMilestone = milestones.find((candidate) => candidate.id === milestone);

  const hidden = useMemo(() => {
    const set = hiddenTasks(dependents, collapsed);
    if (shownMilestone) {
      for (const task of tasks) {
        if (task.milestone?.id !== shownMilestone.id) {
          set.add(task.id);
        }
      }
    }
    return set;
  }, [dependents, collapsed, tasks, shownMilestone]);

  const layout = useMemo(
    () => layoutTasks(tasks, hidden, graphLayout),
    [tasks, hidden, graphLayout],
  );

  // Fits the view to the shown tasks when the milestone changes, once React Flow has the new nodes,
  // then fades the canvas back in. The fit is instant because the canvas is faded out. It also runs when
  // `milestone` changes, so the canvas fades back in even if the focused milestone lost its tasks meanwhile.
  const shownMilestoneId = shownMilestone?.id ?? null;
  useEffect(() => {
    if (flow === null) {
      return;
    }
    if (restoring.current) {
      restoring.current = false;
      return;
    }

    const frame = requestAnimationFrame(() => {
      flow.fitView({ duration: 0 });
      setFaded(false);
    });

    function cancelFit(): void {
      cancelAnimationFrame(frame);
    }
    return cancelFit;
  }, [flow, shownMilestoneId, milestone]);

  // Centers the target task once it is in the layout. Its frame comes after the frame of the
  // milestone fit, so it wins when both run. The move is instant while the canvas is faded out.
  useEffect(() => {
    if (flow === null || goToTarget === null) {
      return;
    }

    const { taskId } = goToTarget;
    const inLayout = layout.nodes.some((node) => node.id === taskId);
    if (!inLayout) {
      return;
    }

    const frame = requestAnimationFrame(() => {
      void flow.fitView({
        nodes: [{ id: taskId }],
        maxZoom: 1,
        duration: faded ? 0 : GO_TO_DURATION,
      });
      setGoToTarget(null);
    });

    function cancelGoTo(): void {
      cancelAnimationFrame(frame);
    }
    return cancelGoTo;
  }, [flow, goToTarget, layout, faded]);

  // The tasks with an answering chat. The chats list is new on every render, so the memo below keys on their ids.
  const chattingKey = chats
    .map((chat) => chat.taskId)
    .filter((taskId) => taskId !== undefined)
    .join(' ');
  const chattingTasks = useMemo((): Set<string> => {
    return new Set(chattingKey.split(' '));
  }, [chattingKey]);

  // A run event changes the node data only, so the layout is not computed again.
  const nodes = useMemo(() => {
    function withState(node: TaskNodeType): TaskNodeType {
      const { task } = node.data;
      const milestoneColor =
        colorByMilestone && task.milestone ? colors.get(task.milestone.id) : undefined;
      const inHoveredMilestone =
        hoveredMilestone !== null && task.milestone?.id === hoveredMilestone;

      return {
        ...node,
        className: cn(
          'transition-opacity duration-150',
          hoveredMilestone !== null && !inHoveredMilestone && 'opacity-25',
        ),
        data: {
          ...node.data,
          run: runs[node.id],
          models: models[node.id],
          hasDependents: (dependents.get(node.id)?.length ?? 0) > 0,
          hiddenCount: collapsed.has(node.id) ? dependentsOf(dependents, node.id).size : 0,
          milestoneColor,
          focused: inHoveredMilestone,
          active: runs[node.id]?.state === 'running' || chattingTasks.has(node.id),
        },
      };
    }
    return layout.nodes.map(withState);
  }, [
    layout,
    runs,
    models,
    dependents,
    collapsed,
    colorByMilestone,
    colors,
    hoveredMilestone,
    chattingTasks,
  ]);

  function handleNodeMouseEnter(_event: unknown, node: TaskNodeType): void {
    clearTimeout(clearTimer.current);
    setHoveredMilestone(node.data.task.milestone?.id ?? null);
  }

  // A link highlights the milestone of its two tasks. A link between two milestones highlights none.
  function handleEdgeMouseEnter(_event: unknown, edge: Edge): void {
    const source = tasks.find((task) => task.id === edge.source)?.milestone?.id;
    const target = tasks.find((task) => task.id === edge.target)?.milestone?.id;

    clearTimeout(clearTimer.current);
    setHoveredMilestone(source !== undefined && source === target ? source : null);
  }

  // Fades the canvas out, then shows the milestone; the fit effect fades it back in.
  // With a task, the view then centers it instead of fitting the whole milestone.
  function focusMilestone(milestoneId: string | null, taskId?: string): void {
    if (milestoneId === shownMilestoneId) {
      if (taskId !== undefined) {
        setGoToTarget({ taskId });
      }
      return;
    }

    function showMilestone(): void {
      setMilestone(milestoneId);
      if (taskId !== undefined) {
        setGoToTarget({ taskId });
      }
    }

    clearTimeout(fadeTimer.current);
    setFaded(true);
    fadeTimer.current = setTimeout(showMilestone, FADE_DURATION);
  }

  function handleMilestone(milestoneId: string | null): void {
    focusMilestone(milestoneId);
  }

  // Shows the milestone of the task, or all tasks for a task without one, unfolds the tasks that
  // hide it, and centers it.
  function goToTask(taskId: string): void {
    const task = tasks.find((candidate) => candidate.id === taskId);
    if (!task) {
      return;
    }

    function unfoldAbove(current: ReadonlySet<string>): ReadonlySet<string> {
      const hiding = [...current].filter((root) => dependentsOf(dependents, root).has(taskId));
      if (hiding.length === 0) {
        return current;
      }
      return new Set([...current].filter((root) => !hiding.includes(root)));
    }

    setCollapsed(unfoldAbove);
    focusMilestone(task.milestone?.id ?? null, taskId);
  }

  // Shows the task or milestone asked from outside the canvas, once per request.
  const shownFocus = useRef<number | null>(null);
  useEffect(() => {
    if (focus === null || shownFocus.current === focus.serial) {
      return;
    }
    shownFocus.current = focus.serial;

    if (focus.kind === 'task') {
      goToTask(focus.id);
    } else {
      focusMilestone(focus.id);
    }
  });

  // A task without a milestone keeps the current view.
  function handleNodeClick(_event: unknown, node: TaskNodeType): void {
    const milestoneId = node.data.task.milestone?.id;
    if (milestoneId !== undefined) {
      focusMilestone(milestoneId);
    }
  }

  function handleNodeDoubleClick(_event: unknown, node: TaskNodeType): void {
    parentActions.review(node.id);
  }

  function handleMouseLeave(): void {
    clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => setHoveredMilestone(null), HOVER_CLEAR_DELAY);
  }

  const actions = useMemo((): TaskActions => {
    // A folded task stays visible: folding a task drops the folds among its dependents.
    function hideDependents(taskId: string): void {
      setCollapsed((current) => {
        const below = dependentsOf(dependents, taskId);
        const next = new Set([...current].filter((root) => !below.has(root)));
        next.add(taskId);
        return next;
      });
    }

    function showDependents(taskId: string): void {
      setCollapsed((current) => {
        const next = new Set(current);
        next.delete(taskId);
        return next;
      });
    }

    function chatAboutTask(task: BacklogTask): void {
      onChat({ subject: { kind: 'task', id: task.id }, title: task.title });
    }

    function chatAboutMilestone(task: BacklogTask): void {
      if (task.milestone) {
        onChat({
          subject: { kind: 'milestone', id: task.milestone.id },
          title: task.milestone.title,
        });
      }
    }

    return {
      ...parentActions,
      hideDependents,
      showDependents,
      chatAboutTask,
      chatAboutMilestone,
    };
  }, [parentActions, dependents, onChat]);

  function milestoneChat(chosen: Milestone): ChatTarget {
    return {
      subject: { kind: 'milestone', id: chosen.id },
      title: chosen.title,
    };
  }

  function chatAboutMilestone(chosen: Milestone): void {
    onChat(milestoneChat(chosen));
  }

  function openMilestonePr(chosen: Milestone): void {
    onOpenMilestonePr(milestoneChat(chosen));
  }

  function chatInProject(): void {
    onProjectChat(undefined);
  }

  // The milestones before and after the shown one, in the order of the filter menu. Null at either end.
  const shownIndex = shownMilestone ? milestones.indexOf(shownMilestone) : -1;
  const previousMilestone = shownIndex > 0 ? milestones[shownIndex - 1] : null;
  const nextMilestone =
    shownIndex >= 0 && shownIndex < milestones.length - 1 ? milestones[shownIndex + 1] : null;

  function focusPreviousMilestone(): void {
    if (previousMilestone) {
      focusMilestone(previousMilestone.id);
    }
  }

  function focusNextMilestone(): void {
    if (nextMilestone) {
      focusMilestone(nextMilestone.id);
    }
  }

  const barActions = shownMilestone
    ? milestoneActions(tasks, runs, shownMilestone, sequence, {
        onSequence,
        onReviewAll,
        onChat: chatAboutMilestone,
        onOpenPr: openMilestonePr,
      })
    : [
        {
          id: 'chat',
          label: 'Chat about this project',
          icon: <MessageSquareIcon />,
          title: "Chat in the project's root folder. The agent can edit files and run commands.",
          onClick: chatInProject,
        },
      ];

  return (
    <TaskActionsContext.Provider value={actions}>
      <ReactFlow
        nodes={nodes}
        edges={layout.edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        minZoom={0.1}
        // A double-click on a task opens its plan view, so it must not zoom too.
        zoomOnDoubleClick={false}
        onInit={setFlow}
        className={cn(faded && 'faded')}
        onNodeClick={handleNodeClick}
        onNodeDoubleClick={handleNodeDoubleClick}
        onNodeMouseEnter={handleNodeMouseEnter}
        onNodeMouseLeave={handleMouseLeave}
        onEdgeMouseEnter={handleEdgeMouseEnter}
        onEdgeMouseLeave={handleMouseLeave}
        defaultViewport={savedView?.viewport}
        fitView={savedView === undefined}
      >
        <Background variant={BackgroundVariant.Lines} gap={70} />

        {/* The floating UI sits in one padded layer over the viewport. The layer lets pointer
            events through to the graph; its controls take them back. */}
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-4">
          <div className="flex items-start justify-between gap-4">
            <div className="pointer-events-auto">
              <FilterMenu
                milestones={milestones}
                milestone={shownMilestone?.id ?? null}
                onMilestone={handleMilestone}
                colorByMilestone={colorByMilestone}
                onColorByMilestone={setColorByMilestone}
              />
            </div>
            <div className="pointer-events-auto min-w-0">
              <ProgressCard
                items={progress}
                onStopRun={actions.stop}
                onAnswerAsk={actions.answerAsk}
                onOpenAsk={actions.openAsk}
                onStopSequence={onStopSequence}
                onGoToTask={goToTask}
                onOpenChat={onChat}
                onClear={onClearProgress}
              />
            </div>
          </div>

          {/* Three columns: the side columns share the free width, so the bar stays centered
              and never covers the controls. */}
          <div className="grid grid-cols-[1fr_minmax(0,auto)_1fr] items-end gap-4">
            <div className="pointer-events-auto justify-self-start">
              <Controls showInteractive={false} style={{ position: 'static', margin: 0 }} />
            </div>
            <div className="pointer-events-auto relative min-w-0">
              <ActionBar title={shownMilestone?.title ?? 'All tasks'} actions={barActions} />

              {/* With a milestone shown, the previous and next milestone buttons hang off the right of the bar. */}
              {shownMilestone && (
                <div className="absolute bottom-0 left-full ml-2 flex gap-2">
                  <Button
                    variant="outline"
                    className="size-11 rounded-lg bg-background shadow-lg"
                    aria-label="Focus previous milestone"
                    title={
                      previousMilestone
                        ? `Focus previous milestone: ${previousMilestone.title}`
                        : 'This is the first milestone'
                    }
                    disabled={!previousMilestone}
                    onClick={focusPreviousMilestone}
                  >
                    <ChevronLeftIcon />
                  </Button>
                  <Button
                    variant="outline"
                    className="size-11 rounded-lg bg-background shadow-lg"
                    aria-label="Focus next milestone"
                    title={
                      nextMilestone
                        ? `Focus next milestone: ${nextMilestone.title}`
                        : 'This is the last milestone'
                    }
                    disabled={!nextMilestone}
                    onClick={focusNextMilestone}
                  >
                    <ChevronRightIcon />
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      </ReactFlow>
    </TaskActionsContext.Provider>
  );
}
