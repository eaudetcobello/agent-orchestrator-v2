import { Handle, type Node, type NodeProps, Position } from '@xyflow/react';
import type { Task } from '../shared/types';

export type TaskNodeType = Node<{ task: Task }, 'task'>;

const ACTIONS = ['Research', 'Review', 'Start'] as const;

// Canvas card for one Backlog.md task: id, status, title and the agent buttons.
export function TaskNode({ data }: NodeProps<TaskNodeType>) {
  const { task } = data;

  return (
    <div
      className={
        task.status === 'Done' ? 'task-node task-node--done' : 'task-node'
      }
    >
      <Handle type="target" position={Position.Left} />
      <div className="task-node__header">
        <span>{task.id}</span>
        <span className="task-node__status">{task.status}</span>
      </div>
      <div className="task-node__title">{task.title}</div>
      <div className="task-node__actions">
        {ACTIONS.map((action) => (
          <button
            key={action}
            type="button"
            className="nodrag"
            onClick={(event) => {
              event.stopPropagation();
              console.log(action, task.id);
            }}
          >
            {action}
          </button>
        ))}
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
