import dagre from '@dagrejs/dagre';
import { type Edge, type Node, Position } from '@xyflow/react';
import type { Task } from './shared/types';

const NODE_WIDTH = 150; // React Flow's default node width
const NODE_HEIGHT = 40;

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

  const nodes: Node[] = tasks.map((task) => {
    const { x, y } = graph.node(task.id);
    return {
      id: task.id,
      data: { label: task.title },
      // dagre gives the node's center; React Flow wants its top-left corner.
      position: { x: x - NODE_WIDTH / 2, y: y - NODE_HEIGHT / 2 },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    };
  });

  return { nodes, edges };
}
