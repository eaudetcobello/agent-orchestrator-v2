export type Task = {
  id: string;
  title: string;
  status: string;
  dependencies: string[];
  parentTaskId: string;
  isReady: boolean;
};

export type Api = {
  listTasks: () => Promise<Task[]>;
  onTasksChanged: (callback: (tasks: Task[]) => void) => () => void;
  ping: () => Promise<string>;
};
