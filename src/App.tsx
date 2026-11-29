import {
  type Node,
  type Edge,
  type Connection,
  useEdgesState,
  addEdge,
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  useNodesState,
} from '@xyflow/react';

const initialNodes: Node[] = [
  {
    id: '1',
    position: { x: 100, y: 100 },
    data: { label: 'Planner Agent ' },
  },
  {
    id: '2',
    position: { x: 400, y: 100 },
    data: { label: 'Coding Agent ' },
  },
];

const initialEdges: Edge[] = [{ id: 'e1-2', source: '1', target: '2' }];

export default function App() {
  const [nodes, , onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  function onConnect(connection: Connection) {
    setEdges((current) => addEdge(connection, current));
  }

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnect}
      fitView
    >
      <Background variant={BackgroundVariant.Lines} gap={70} />
      <Controls></Controls>
    </ReactFlow>
  );
}
