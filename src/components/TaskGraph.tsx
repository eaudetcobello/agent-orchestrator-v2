import { Background, BackgroundVariant, Controls, Panel, ReactFlow } from '@xyflow/react';
import { type JSX, useContext, useMemo, useState } from 'react';
import type { BacklogTask, Run, Sequence, TaskModels } from '../shared/types';
import { dependentsMap, dependentsOf, hiddenTasks } from '../hide';
import { layoutTasks } from '../layout';
import { milestoneColors, milestonesOf } from '../milestones';
import { type TaskActions, TaskActionsContext } from '../TaskActionsContext';
import { ActionBar } from './ActionBar';
import { FilterMenu } from './FilterMenu';
import { type BarHandlers, milestoneActions, sequenceStatus } from './milestoneActions';
import { TaskNode, type TaskNodeType } from './TaskNode';
import { useHoverIntent } from '@/hooks/use-hover-intent';
import { cn } from '@/lib/utils';

// Declared outside the component: a new object on each render makes React Flow remount every node.
const nodeTypes = { task: TaskNode };

type TaskGraphProps = {
  tasks: BacklogTask[];
  runs: Record<string, Run>;
  models: Record<string, TaskModels>;
  /** The last sequence of the project, null without one. */
  sequence: Sequence | null;
  onSequence: BarHandlers['onSequence'];
  onReviewAll: BarHandlers['onReviewAll'];
  onStopSequence: () => void;
};

/** The canvas of a project's tasks. A task can be folded from its context menu, which hides every task that depends on it. The filter menu shows all tasks or the tasks of one milestone, and can color the border of each task by its milestone. Hovering a task with a milestone fades the tasks of other milestones and makes the tasks of its milestone glow blue, after a short delay that is skipped when moving from task to task. A chosen milestone shows the action bar, which researches, reviews or works on its tasks in order; the bar also shows the progress of a running sequence in any view. Mount it again (with a key) to reset the folds and the filter. */
export function TaskGraph({
  tasks,
  runs,
  models,
  sequence,
  onSequence,
  onReviewAll,
  onStopSequence,
}: TaskGraphProps): JSX.Element {
  const parentActions = useContext(TaskActionsContext);

  // The folded tasks. The hidden tasks are computed from the current tasks, so a new dependent is hidden too.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  // The id of the milestone to show, null for all tasks.
  const [milestone, setMilestone] = useState<string | null>(null);
  const [colorByMilestone, setColorByMilestone] = useState(false);
  // The milestone of the hovered task: the tasks of other milestones fade. Null when no task with a milestone is hovered.
  const hover = useHoverIntent<string>();
  const hoveredMilestone = hover.value;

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

  const layout = useMemo(() => layoutTasks(tasks, hidden), [tasks, hidden]);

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
          // A hover that skipped its delay shows at once, without the fade.
          !hover.instant && 'transition-opacity duration-200',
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
    hover.instant,
  ]);

  function handleNodeMouseEnter(_event: unknown, node: TaskNodeType): void {
    const milestoneId = node.data.task.milestone?.id;
    if (milestoneId) {
      hover.enter(milestoneId);
    } else {
      hover.leave();
    }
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

    return { ...parentActions, hideDependents, showDependents };
  }, [parentActions, dependents]);

  const barActions = shownMilestone
    ? milestoneActions(tasks, shownMilestone, sequence, { onSequence, onReviewAll })
    : [];
  const showBar = shownMilestone !== undefined || sequence?.state === 'running';

  return (
    <TaskActionsContext.Provider value={actions}>
      <ReactFlow
        nodes={nodes}
        edges={layout.edges}
        nodeTypes={nodeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        minZoom={0.1}
        onNodeMouseEnter={handleNodeMouseEnter}
        onNodeMouseLeave={hover.leave}
        fitView
      >
        <Panel position="top-left">
          <FilterMenu
            milestones={milestones}
            milestone={shownMilestone?.id ?? null}
            onMilestone={setMilestone}
            colorByMilestone={colorByMilestone}
            onColorByMilestone={setColorByMilestone}
          />
        </Panel>
        {showBar && (
          <Panel position="bottom-center">
            <ActionBar
              title={shownMilestone?.title}
              actions={barActions}
              status={sequence && sequenceStatus(sequence, onStopSequence)}
            />
          </Panel>
        )}
        <Background variant={BackgroundVariant.Lines} gap={70} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </TaskActionsContext.Provider>
  );
}
