// oxlint-disable eslint-plugin-unicorn/no-empty-file
// See the Electron documentation for details on how to use preload scripts:
// https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts

import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron/renderer';
import { Api, Task, TaskDetails, TaskStatus, StopListening } from './shared/types';
import { ResearchResult } from './main/claude';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';

const api: Api = {
  getTask(taskId: string): Promise<TaskDetails> {
    return ipcRenderer.invoke('tasks:get', taskId);
  },
  listTasks(): Promise<Task[]> {
    return ipcRenderer.invoke('tasks:list');
  },

  setTaskStatus(taskId: string, status: TaskStatus): Promise<void> {
    return ipcRenderer.invoke('tasks:setStatus', taskId, status);
  },

  archiveTask(taskId: string): Promise<void> {
    return ipcRenderer.invoke('tasks:archive', taskId);
  },

  onTasksChanged(callback: (tasks: Task[]) => void): StopListening {
    function handleTasksChanged(_event: IpcRendererEvent, tasks: Task[]) {
      callback(tasks);
    }

    ipcRenderer.on('tasks:changed', handleTasksChanged);

    function stopListening() {
      ipcRenderer.removeListener('tasks:changed', handleTasksChanged);
    }
    return stopListening;
  },

  onAgentMessage(callback: (taskId: string, message: SDKMessage) => void): StopListening {
    function handleAgentMessage(_event: IpcRendererEvent, taskId: string, message: SDKMessage) {
      callback(taskId, message);
    }

    ipcRenderer.on('agent:message', handleAgentMessage);

    function stopListening() {
      ipcRenderer.removeListener('agent:message', handleAgentMessage);
    }
    return stopListening;
  },

  researchTask(taskId: string): Promise<ResearchResult | null> {
    return ipcRenderer.invoke('agent:research', taskId);
  },

  cancelAgent(taskId: string): Promise<void> {
    return ipcRenderer.invoke('agent:cancel', taskId);
  },
};

contextBridge.exposeInMainWorld('electronAPI', api);
