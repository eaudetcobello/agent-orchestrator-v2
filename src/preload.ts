// oxlint-disable eslint-plugin-unicorn/no-empty-file
// See the Electron documentation for details on how to use preload scripts:
// https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts

import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron/renderer';
import { Api, Task, TaskStatus } from './shared/types';

const api: Api = {
  listTasks: (): Promise<Task[]> => {
    return ipcRenderer.invoke('tasks:list');
  },

  setTaskStatus: (taskId: string, status: TaskStatus): Promise<void> => {
    return ipcRenderer.invoke('tasks:setStatus', taskId, status);
  },

  archiveTask: (taskId: string): Promise<void> => {
    return ipcRenderer.invoke('tasks:archive', taskId);
  },

  onTasksChanged: (callback: (tasks: Task[]) => void) => {
    function handleTasksChanged(_event: IpcRendererEvent, tasks: Task[]) {
      callback(tasks);
    }

    ipcRenderer.on('tasks:changed', handleTasksChanged);

    function stopListening() {
      ipcRenderer.removeListener('tasks:changed', handleTasksChanged);
    }
    return stopListening;
  },

  onAgentMessage: (callback: (taskId: string, message: unknown) => void) => {
    function handleAgentMessage(_event: IpcRendererEvent, taskId: string, message: unknown) {
      callback(taskId, message);
    }

    ipcRenderer.on('agent:message', handleAgentMessage);

    function stopListening() {
      ipcRenderer.removeListener('agent:message', handleAgentMessage);
    }
    return stopListening;
  },
};

contextBridge.exposeInMainWorld('electronAPI', api);
