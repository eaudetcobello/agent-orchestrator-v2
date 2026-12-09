import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron/main';
import { IPC } from '../shared/ipc';
import { MODELS } from '../shared/types';
import type {
  BacklogTask,
  ChatSubject,
  Conversation,
  ImportResult,
  Model,
  ModelKind,
  Project,
  Run,
  RunKind,
  Sequence,
  Task,
  TaskModels,
  TaskStatus,
} from '../shared/types';
import {
  archiveTask,
  getTask,
  listTasks,
  planHash,
  readTaskPlan,
  setTaskStatus,
  watchTasks,
} from './backlog';
import { forgetChats, getConversation, onChatEvent, sendChatMessage } from './chat';
import {
  getTaskSession,
  listModels,
  listPlanReviews,
  listProjects,
  savePlanReview,
  setModel,
} from './db';
import type { PlanReview } from './db';
import { mergeTask, researchTask, restoreRuns, workOnTask } from './lifecycle';
import {
  getProject,
  getSelectedProjectId,
  importProject,
  InvalidProjectError,
  removeProject,
  setSelectedProjectId,
} from './projects';
import { forgetRuns, listRuns, onRunChanged, stopRun } from './runs';
import {
  forgetSequence,
  getSequence,
  onSequenceChanged,
  startSequence,
  stopSequence,
} from './sequence';

/** Stops watching the backlog of the selected project. */
let stopWatching: () => void = () => {};

/** Sends an event to every window of the app. */
function sendToAllWindows(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(channel, payload);
  }
}

/** Watches the backlog of a project and sends its tasks to the renderer after each change. */
function watchProject(project: Project): void {
  stopWatching();

  function sendTasks(tasks: BacklogTask[]): void {
    sendToAllWindows(IPC.tasksChanged, { projectId: project.id, tasks });
  }
  function reviews(): Map<string, PlanReview> {
    return listPlanReviews(project.id);
  }
  stopWatching = watchTasks(project.path, reviews, sendTasks);
}

/** Sends the tasks of a project again after a change the file watcher cannot see, such as a plan approval. */
async function resendTasks(project: Project): Promise<void> {
  const tasks = await listTasks(project.path, listPlanReviews(project.id));
  sendToAllWindows(IPC.tasksChanged, { projectId: project.id, tasks });
}

async function handleImportProject(event: IpcMainInvokeEvent): Promise<ImportResult> {
  const window = BrowserWindow.fromWebContents(event.sender);
  const options = { title: 'Import a project', properties: ['openDirectory' as const] };
  const choice = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  if (choice.canceled || choice.filePaths.length === 0) {
    return null;
  }

  try {
    return { project: await importProject(choice.filePaths[0]) };
  } catch (error) {
    if (error instanceof InvalidProjectError) {
      return { error: error.message };
    }
    throw error;
  }
}

function handleRemoveProject(_event: IpcMainInvokeEvent, projectId: string): void {
  if (getSelectedProjectId() === projectId) {
    stopWatching();
    stopWatching = () => {};
  }
  forgetSequence(projectId);
  forgetRuns(projectId);
  forgetChats(projectId);
  removeProject(projectId);
}

function handleSelectProject(_event: IpcMainInvokeEvent, projectId: string): void {
  const project = getProject(projectId);
  setSelectedProjectId(project.id);
  watchProject(project);
}

async function handleGetTask(
  _event: IpcMainInvokeEvent,
  projectId: string,
  taskId: string,
): Promise<Task> {
  const project = getProject(projectId);
  const backlogTask = await getTask(project.path, taskId, listPlanReviews(project.id));
  const session = getTaskSession(project.id, backlogTask.id);
  return { ...backlogTask, researchModel: session?.researchModel ?? null };
}

/** Approves the plan of a task, refused when it is no longer the plan the user read. */
async function handleApprovePlan(
  _event: IpcMainInvokeEvent,
  projectId: string,
  taskId: string,
  shownPlan: string,
): Promise<void> {
  const project = getProject(projectId);
  const task = await getTask(project.path, taskId);
  const current = task.implementationPlan?.trim() ?? '';
  if (current === '' || current !== String(shownPlan).trim()) {
    throw new Error(`The plan of ${task.id} changed. Read it again before approving it.`);
  }

  const plan = await readTaskPlan(project.path, task.id);
  if (plan === null) {
    throw new Error(`Cannot read the plan section of ${task.id}`);
  }
  savePlanReview(project.id, task.id, { planHash: planHash(plan), verdict: 'approved' });
  await resendTasks(project);
}

async function handleDisapprovePlan(
  _event: IpcMainInvokeEvent,
  projectId: string,
  taskId: string,
): Promise<void> {
  const project = getProject(projectId);
  const plan = await readTaskPlan(project.path, taskId);
  if (plan === null) {
    throw new Error(`Task ${taskId} has no plan to disapprove`);
  }
  savePlanReview(project.id, taskId, { planHash: planHash(plan), verdict: 'disapproved' });
  await resendTasks(project);
}

async function handleListRuns(_event: IpcMainInvokeEvent, projectId: string): Promise<Run[]> {
  const project = getProject(projectId);
  await restoreRuns(project);
  return listRuns(project.id);
}

function handleSetModel(
  _event: IpcMainInvokeEvent,
  projectId: string,
  taskId: string,
  kind: ModelKind,
  model: Model | null,
): TaskModels {
  const validKind = kind === 'research' || kind === 'work';
  const validModel = model === null || (MODELS as readonly string[]).includes(model);
  if (!validKind || !validModel) {
    throw new Error(`Unknown model choice: ${kind} ${model}`);
  }
  return setModel(getProject(projectId).id, taskId, kind, model);
}

/** Checks a chat subject sent by the renderer. A project subject must name the project of the call. */
function checkSubject(projectId: string, subject: ChatSubject): ChatSubject {
  const kinds = ['plan', 'task', 'milestone', 'project'];
  const valid =
    kinds.includes(subject?.kind) && typeof subject.id === 'string' && subject.id !== '';
  if (!valid || (subject.kind === 'project' && subject.id !== projectId)) {
    throw new Error('Unknown chat subject');
  }
  return { kind: subject.kind, id: subject.id };
}

function handleSendChat(
  _event: IpcMainInvokeEvent,
  projectId: string,
  subject: ChatSubject,
  text: string,
): Conversation {
  if (text.trim() === '') {
    throw new Error('The message is empty');
  }
  return sendChatMessage(getProject(projectId), checkSubject(projectId, subject), text);
}

function handleStartSequence(
  _event: IpcMainInvokeEvent,
  projectId: string,
  kind: RunKind,
  taskIds: string[],
): Sequence {
  if (taskIds.length === 0) {
    throw new Error('A sequence needs at least one task');
  }
  return startSequence(getProject(projectId), kind, taskIds);
}

/** Registers every handler the renderer calls through window.electronAPI, and forwards the run, chat and sequence changes to the renderer. */
export function registerIpcHandlers(): void {
  onRunChanged((run) => sendToAllWindows(IPC.runChanged, run));
  onChatEvent((event) => sendToAllWindows(IPC.chatEvent, event));
  onSequenceChanged((sequence) => sendToAllWindows(IPC.sequenceChanged, sequence));

  ipcMain.handle(IPC.projectsList, () => listProjects());
  ipcMain.handle(IPC.projectsImport, handleImportProject);
  ipcMain.handle(IPC.projectsRemove, handleRemoveProject);
  ipcMain.handle(IPC.projectsSelect, handleSelectProject);
  ipcMain.handle(IPC.projectsSelected, () => getSelectedProjectId());

  ipcMain.handle(IPC.tasksList, (_event, projectId: string) => {
    const project = getProject(projectId);
    return listTasks(project.path, listPlanReviews(project.id));
  });
  ipcMain.handle(IPC.tasksGet, handleGetTask);
  ipcMain.handle(
    IPC.tasksSetStatus,
    (_event, projectId: string, taskId: string, status: TaskStatus) =>
      setTaskStatus(getProject(projectId).path, taskId, status),
  );
  ipcMain.handle(IPC.tasksArchive, (_event, projectId: string, taskId: string) =>
    archiveTask(getProject(projectId).path, taskId),
  );
  ipcMain.handle(IPC.tasksApprovePlan, handleApprovePlan);
  ipcMain.handle(IPC.tasksDisapprovePlan, handleDisapprovePlan);

  ipcMain.handle(IPC.runsList, handleListRuns);
  ipcMain.handle(IPC.runsResearch, (_event, projectId: string, taskId: string) =>
    researchTask(getProject(projectId), taskId),
  );
  ipcMain.handle(IPC.runsStart, (_event, projectId: string, taskId: string) =>
    workOnTask(getProject(projectId), taskId),
  );
  ipcMain.handle(IPC.runsStop, (_event, projectId: string, taskId: string) =>
    stopRun(getProject(projectId).id, taskId),
  );
  ipcMain.handle(IPC.runsMerge, (_event, projectId: string, taskId: string) =>
    mergeTask(getProject(projectId), taskId),
  );

  ipcMain.handle(IPC.modelsList, (_event, projectId: string) =>
    listModels(getProject(projectId).id),
  );
  ipcMain.handle(IPC.modelsSet, handleSetModel);

  ipcMain.handle(IPC.chatGet, (_event, projectId: string, subject: ChatSubject) =>
    getConversation(getProject(projectId).id, checkSubject(projectId, subject)),
  );
  ipcMain.handle(IPC.chatSend, handleSendChat);

  ipcMain.handle(IPC.sequenceGet, (_event, projectId: string) =>
    getSequence(getProject(projectId).id),
  );
  ipcMain.handle(IPC.sequenceStart, handleStartSequence);
  ipcMain.handle(IPC.sequenceStop, (_event, projectId: string) =>
    stopSequence(getProject(projectId).id),
  );
}
