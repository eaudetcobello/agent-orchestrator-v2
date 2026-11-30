import dagre from '@dagrejs/dagre';
import { type Edge, type Node } from '@xyflow/react';
import type { Task } from './shared/types';
import { TaskNodeType } from './components/TaskNode';

const NODE_WIDTH = 260;
const NODE_HEIGHT = 120;

// Lays tasks out left to right with dagre, each task to the right of its dependencies.
export function layoutTasks(tasks: Task[]): { nodes: Node[]; edges: Edge[] } {
  const taskIds = new Set(tasks.map((task) => task.id));

  const edges: Edge[] = tasks.flatMap((task) =>
    task.dependencies
      .filter((dependencyId) => taskIds.has(dependencyId))
      .map((dependencyId) => ({
        id: `${dependencyId}-${task.id}`,
        source: dependencyId,
        target: task.id,
      })),
  );

  const graph = new dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}));
  graph.setGraph({ rankdir: 'LR', nodesep: 40, ranksep: 80 });
  for (const task of tasks) {
    graph.setNode(task.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }
  for (const edge of edges) {
    graph.setEdge(edge.source, edge.target);
  }
  dagre.layout(graph);

  const nodes: TaskNodeType[] = tasks.map((task) => {
    const { x, y } = graph.node(task.id);
    return {
      id: task.id,
      type: 'task',
      data: { task },
      position: { x: x - NODE_WIDTH / 2, y: y - NODE_HEIGHT / 2 },
    };
  });

  return { nodes, edges };
}
