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

export type Api = {
  archiveTask(id: string): Promise<void>;
  listTasks: () => Promise<Task[]>;
  onTasksChanged: (callback: (tasks: Task[]) => void) => () => void;
  setTaskStatus: (taskId: string, status: TaskStatus) => Promise<void>;
};
