import { Background, BackgroundVariant, Controls, ReactFlow } from '@xyflow/react';
import { useEffect, useState } from 'react';
import { Task } from './shared/types';
import { layoutTasks } from './layout';
import { TaskNode } from './components/TaskNode';
import { PlanViewDialog } from './components/PlanView';
import { ReviewContext } from './ReviewContext';

const nodeTypes = { task: TaskNode };

export default function App() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [reviewTaskId, setReviewTaskId] = useState<string | null>(null);
  const { nodes, edges } = layoutTasks(tasks);

  useEffect(() => {
    window.electronAPI.listTasks().then(setTasks);
    return window.electronAPI.onTasksChanged(setTasks);
  }, []);

  return (
    <>
      <ReviewContext.Provider value={setReviewTaskId}>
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
      </ReviewContext.Provider>

      {reviewTaskId && (
        <PlanViewDialog taskId={reviewTaskId} onClose={() => setReviewTaskId(null)} />
      )}
    </>
  );
}
