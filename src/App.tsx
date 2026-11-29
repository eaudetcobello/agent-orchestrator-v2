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
    <ReactFlow nodes={nodes} edges={edges} fitView>
      <Background variant={BackgroundVariant.Lines} gap={70} />
      <Controls></Controls>
    </ReactFlow>
  );
}
