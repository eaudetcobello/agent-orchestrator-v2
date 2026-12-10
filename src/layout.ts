import dagre from '@dagrejs/dagre';
import { type Edge, MarkerType } from '@xyflow/react';
import type { BacklogTask, GraphLayout } from './shared/types';
import type { RoutedEdgeType } from './components/RoutedEdge';
import { NODE_HEIGHT, NODE_WIDTH, type TaskNodeType } from './components/TaskNode';

// Lays tasks out left to right with dagre, each task to the right of its dependencies.
// The hidden tasks and the arrows that touch one are left out.
// With 'noOverlap', each arrow follows the path dagre keeps clear of the cards.
export function layoutTasks(
  tasks: BacklogTask[],
  hidden: ReadonlySet<string> = new Set(),
  graphLayout: GraphLayout = 'overlap',
): { nodes: TaskNodeType[]; edges: Edge[] } {
  const visibleTasks = tasks.filter((task) => !hidden.has(task.id));
  const visibleIds = new Set(visibleTasks.map((task) => task.id));

  const edges: Edge[] = visibleTasks.flatMap((task) =>
    task.dependencies
      .filter((dependencyId) => visibleIds.has(dependencyId) && dependencyId !== task.id)
      .map((dependencyId) => ({
        id: `${dependencyId}-${task.id}`,
        source: dependencyId,
        target: task.id,
        markerEnd: { type: MarkerType.ArrowClosed },
      })),
  );

  const graph = new dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}));
  const routed = graphLayout === 'noOverlap';
  graph.setGraph({ rankdir: 'LR', nodesep: 24, ranksep: 80, edgesep: routed ? 20 : 10 });
  for (const task of visibleTasks) {
    graph.setNode(task.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }
  for (const edge of edges) {
    graph.setEdge(edge.source, edge.target);
  }
  dagre.layout(graph);

  const nodes: TaskNodeType[] = visibleTasks.map((task) => {
    const { x, y } = graph.node(task.id);
    return {
      id: task.id,
      type: 'task',
      data: { task },
      position: { x: x - NODE_WIDTH / 2, y: y - NODE_HEIGHT / 2 },
      // The first fitView only counts nodes with a known size, before React Flow measures them.
      initialWidth: NODE_WIDTH,
      initialHeight: NODE_HEIGHT,
    };
  });

  if (!routed) {
    return { nodes, edges };
  }

  const routedEdges: RoutedEdgeType[] = edges.map((edge) =>
    routeEdge(edge, graph.edge(edge.source, edge.target).points),
  );
  return { nodes, edges: routedEdges };
}

// The arrow drawn through dagre's bends. Its first and last points sit on the card borders, so the arrow starts and ends at the handles instead.
function routeEdge(edge: Edge, points: Array<{ x: number; y: number }>): RoutedEdgeType {
  return { ...edge, type: 'routed', data: { bends: points.slice(1, -1) } };
}
