// See the Electron documentation for details on how to use preload scripts:
// https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts

import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron/renderer';
import { IPC } from './shared/ipc';
import type {
  Api,
  BacklogTask,
  ChatEvent,
  ChatSubject,
  Conversation,
  ImportResult,
  Model,
  ModelKind,
  Project,
  Run,
  RunKind,
  Sequence,
  StopListening,
  Task,
  TaskModels,
  TasksChange,
  TaskStatus,
  WorkLogEntry,
} from './shared/types';

/** Calls back with the payload of each event sent on a channel, until the returned function is called. */
function listen<T>(channel: string, callback: (payload: T) => void): StopListening {
  function handleEvent(_event: IpcRendererEvent, payload: T): void {
    callback(payload);
  }

  ipcRenderer.on(channel, handleEvent);

  function stopListening(): void {
    ipcRenderer.removeListener(channel, handleEvent);
  }
  return stopListening;
}

const api: Api = {
  listProjects(): Promise<Project[]> {
    return ipcRenderer.invoke(IPC.projectsList);
  },
  importProject(): Promise<ImportResult> {
    return ipcRenderer.invoke(IPC.projectsImport);
  },
  removeProject(projectId: string): Promise<void> {
    return ipcRenderer.invoke(IPC.projectsRemove, projectId);
  },
  selectProject(projectId: string): Promise<void> {
    return ipcRenderer.invoke(IPC.projectsSelect, projectId);
  },
  getSelectedProject(): Promise<string | null> {
    return ipcRenderer.invoke(IPC.projectsSelected);
  },

  listTasks(projectId: string): Promise<BacklogTask[]> {
    return ipcRenderer.invoke(IPC.tasksList, projectId);
  },
  getTask(projectId: string, taskId: string): Promise<Task> {
    return ipcRenderer.invoke(IPC.tasksGet, projectId, taskId);
  },
  setTaskStatus(projectId: string, taskId: string, status: TaskStatus): Promise<void> {
    return ipcRenderer.invoke(IPC.tasksSetStatus, projectId, taskId, status);
  },
  archiveTask(projectId: string, taskId: string): Promise<void> {
    return ipcRenderer.invoke(IPC.tasksArchive, projectId, taskId);
  },
  approvePlan(projectId: string, taskId: string, shownPlan: string): Promise<void> {
    return ipcRenderer.invoke(IPC.tasksApprovePlan, projectId, taskId, shownPlan);
  },
  disapprovePlan(projectId: string, taskId: string): Promise<void> {
    return ipcRenderer.invoke(IPC.tasksDisapprovePlan, projectId, taskId);
  },

  listRuns(projectId: string): Promise<Run[]> {
    return ipcRenderer.invoke(IPC.runsList, projectId);
  },
  researchTask(projectId: string, taskId: string): Promise<Run> {
    return ipcRenderer.invoke(IPC.runsResearch, projectId, taskId);
  },
  startTask(projectId: string, taskId: string): Promise<Run> {
    return ipcRenderer.invoke(IPC.runsStart, projectId, taskId);
  },
  stopRun(projectId: string, taskId: string): Promise<Run> {
    return ipcRenderer.invoke(IPC.runsStop, projectId, taskId);
  },
  mergeTask(projectId: string, taskId: string): Promise<string> {
    return ipcRenderer.invoke(IPC.runsMerge, projectId, taskId);
  },

  listModels(projectId: string): Promise<Record<string, TaskModels>> {
    return ipcRenderer.invoke(IPC.modelsList, projectId);
  },
  setModel(
    projectId: string,
    taskId: string,
    kind: ModelKind,
    model: Model | null,
  ): Promise<TaskModels> {
    return ipcRenderer.invoke(IPC.modelsSet, projectId, taskId, kind, model);
  },

  getChat(projectId: string, subject: ChatSubject): Promise<Conversation> {
    return ipcRenderer.invoke(IPC.chatGet, projectId, subject);
  },
  sendChatMessage(projectId: string, subject: ChatSubject, text: string): Promise<Conversation> {
    return ipcRenderer.invoke(IPC.chatSend, projectId, subject, text);
  },

  getSequence(projectId: string): Promise<Sequence | null> {
    return ipcRenderer.invoke(IPC.sequenceGet, projectId);
  },
  startSequence(projectId: string, kind: RunKind, taskIds: string[]): Promise<Sequence> {
    return ipcRenderer.invoke(IPC.sequenceStart, projectId, kind, taskIds);
  },
  stopSequence(projectId: string): Promise<Sequence> {
    return ipcRenderer.invoke(IPC.sequenceStop, projectId);
  },

  listWorkLog(projectId: string): Promise<WorkLogEntry[]> {
    return ipcRenderer.invoke(IPC.workLogList, projectId);
  },

  onTasksChanged(callback: (change: TasksChange) => void): StopListening {
    return listen(IPC.tasksChanged, callback);
  },
  onRunChanged(callback: (run: Run) => void): StopListening {
    return listen(IPC.runChanged, callback);
  },
  onChatEvent(callback: (event: ChatEvent) => void): StopListening {
    return listen(IPC.chatEvent, callback);
  },
  onSequenceChanged(callback: (sequence: Sequence) => void): StopListening {
    return listen(IPC.sequenceChanged, callback);
  },
  onWorkLogEntry(callback: (entry: WorkLogEntry) => void): StopListening {
    return listen(IPC.workLogEntry, callback);
  },
};

contextBridge.exposeInMainWorld('electronAPI', api);
