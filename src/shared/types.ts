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

export type StopListening = () => void;

export type Api = {
  listTasks: () => Promise<Task[]>;
  setTaskStatus: (taskId: string, status: TaskStatus) => Promise<void>;
  archiveTask(id: string): Promise<void>;

  onTasksChanged(callback: (tasks: Task[]) => void): StopListening;
  onAgentMessage: (callback: (taskId: string, message: unknown) => void) => StopListening;
};
