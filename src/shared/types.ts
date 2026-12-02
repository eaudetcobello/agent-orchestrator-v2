import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { ResearchResult } from '@/main/claude';

export type Task = {
  id: string;
  title: string;
  status: string;
  dependencies: string[];
  parentTaskId: string;
  isReady: boolean;
};

export enum TaskStatus {
  TODO = 'To Do',
  IN_PROGRESS = 'In Progress',
  DONE = 'Done',
}

/** Call to stop receiving updates. */
export type StopListening = () => void;

export type Api = {
  listTasks(): Promise<Task[]>;
  setTaskStatus(taskId: string, status: TaskStatus): Promise<void>;
  archiveTask(taskId: string): Promise<void>;

  onTasksChanged(callback: (tasks: Task[]) => void): StopListening;
  onAgentMessage(callback: (taskId: string, message: SDKMessage) => void): StopListening;

  researchTask(taskId: string): Promise<ResearchResult | null>;
  cancelAgent(taskId: string): Promise<void>;
};
