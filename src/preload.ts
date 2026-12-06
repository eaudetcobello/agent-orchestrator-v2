// oxlint-disable eslint-plugin-unicorn/no-empty-file
// See the Electron documentation for details on how to use preload scripts:
// https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts

import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron/renderer';
import { Api, BacklogTask, TaskStatus, StopListening, Task } from './shared/types';
import type { ChatResult, ResearchResult } from './main/claude';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';

const api: Api = {
  getTask(taskId: string): Promise<Task> {
    return ipcRenderer.invoke('tasks:get', taskId);
  },
  listTasks(): Promise<BacklogTask[]> {
    return ipcRenderer.invoke('tasks:list');
  },

  setTaskStatus(taskId: string, status: TaskStatus): Promise<void> {
    return ipcRenderer.invoke('tasks:setStatus', taskId, status);
  },

  archiveTask(taskId: string): Promise<void> {
    return ipcRenderer.invoke('tasks:archive', taskId);
  },

  onTasksChanged(callback: (tasks: BacklogTask[]) => void): StopListening {
    function handleTasksChanged(_event: IpcRendererEvent, tasks: BacklogTask[]) {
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

  sendChatMessage(taskId: string, text: string): Promise<ChatResult | null> {
    return ipcRenderer.invoke('agent:chat', taskId, text);
  },
};

contextBridge.exposeInMainWorld('electronAPI', api);
