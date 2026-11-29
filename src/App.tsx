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

export default function App() {
  const [tasks, setTasks] = useState<Task[]>([]);

  useEffect(() => {
    setInterval(() => {
      window.electronAPI.ping().then(console.log);
    }, 1000);
  }, []);

  useEffect(() => {
    window.electronAPI.listTasks().then(setTasks);
    return window.electronAPI.onTasksChanged(setTasks);
  }, []);

  const nodes: Node[] = tasks.map((task, index) => ({
    id: task.id,
    position: { x: 0, y: index * 100 },
    data: { label: task.title },
  }));

  const edges: Edge[] = tasks.flatMap((task) =>
    task.dependencies.map((dependencyId) => ({
      id: `${dependencyId}`,
      source: dependencyId,
      target: task.id,
    })),
  );

  return (
    <ReactFlow nodes={nodes} edges={edges} fitView>
      <Background variant={BackgroundVariant.Lines} gap={70} />
      <Controls></Controls>
    </ReactFlow>
  );
}
