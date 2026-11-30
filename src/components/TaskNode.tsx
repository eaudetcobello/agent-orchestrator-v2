import { Handle, type Node, type NodeProps, Position } from '@xyflow/react';
import { TaskStatus, type Task } from '../shared/types';

export type TaskNodeType = Node<{ task: Task }, 'task'>;

const ACTIONS = ['Research', 'Review', 'Start'] as const;

// Canvas card for one Backlog.md task: id, status, title and the agent buttons.
export function TaskNode({ data }: NodeProps<TaskNodeType>) {
  const { task } = data;
  // Done tasks and tasks with an unfinished dependency are muted.
  const muted = task.status === 'Done' || !task.isReady;

  return (
    <div className={muted ? 'task-node task-node--muted' : 'task-node'}>
      <Handle type="target" position={Position.Left} />
      <div className="task-node__header">
        <span>{task.id}</span>
        <select
          className="task-node__status nodrag"
          value={task.status}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) =>
            window.electronAPI.setTaskStatus(
              task.id,
              event.target.value as TaskStatus,
            )
          }
        >
          {Object.values(TaskStatus).map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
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
