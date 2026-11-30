import {
  type Node,
  type Edge,
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
} from '@xyflow/react';
import { useEffect, useState } from 'react';
import { Task } from './shared/types';
import { layoutTasks } from './layout';
import { TaskNode } from './components/TaskNode';

const nodeTypes = { task: TaskNode };

export default function App() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const { nodes, edges } = layoutTasks(tasks);

  useEffect(() => {
    setInterval(() => {
      window.electronAPI.ping().then(console.log);
    }, 1000);
  }, []);

  useEffect(() => {
    window.electronAPI.listTasks().then(setTasks);
    return window.electronAPI.onTasksChanged(setTasks);
  }, []);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      fitView
      onNodeClick={(_event, node) => console.log(node)}
      onEdgeClick={(_event, edge) => console.log(edge)}
      nodeTypes={nodeTypes}
    >
      <Background variant={BackgroundVariant.Lines} gap={70} />
      <Controls></Controls>
    </ReactFlow>
  );
}
