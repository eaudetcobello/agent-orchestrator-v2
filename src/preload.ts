// oxlint-disable eslint-plugin-unicorn/no-empty-file
// See the Electron documentation for details on how to use preload scripts:
// https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts

import {
  contextBridge,
  ipcRenderer,
  IpcRendererEvent,
} from 'electron/renderer';
import { Api, Task } from './shared/types';

const api: Api = {
  listTasks: () => ipcRenderer.invoke('tasks:list'),
  onTasksChanged: (callback) => {
    const listener = (_event: IpcRendererEvent, tasks: Task[]) =>
      callback(tasks);
    ipcRenderer.on('tasks:changed', listener);
    return () => ipcRenderer.removeListener('tasks:changed', listener);
  },
  setTaskStatus: (taskId, status) =>
    ipcRenderer.invoke('tasks:setStatus', taskId, status),
  archiveTask: (taskId: string) => ipcRenderer.invoke('tasks:archive', taskId),
};

contextBridge.exposeInMainWorld('electronAPI', api);
