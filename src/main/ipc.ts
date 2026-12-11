import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron/main';
import { INVOKE_NAMES } from '../shared/ipc';
import type { EventName, Events, Invokes, InvokeName } from '../shared/ipc';
import { DEFAULT_MODEL_KINDS, GRAPH_LAYOUTS, MODELS } from '../shared/types';
import type {
  AppSettings,
  ApprovedFolder,
  Ask,
  AskAnswer,
  BacklogTask,
  ChangesPick,
  ChangesReference,
  ChatSubject,
  Conversation,
  DefaultModelKind,
  GraphLayout,
  ImportResult,
  LineRange,
  Model,
  ModelKind,
  Project,
  Run,
  RunKind,
  Sequence,
  Task,
  TaskChanges,
  TaskModels,
  WorkLogEntry,
} from '../shared/types';
import {
  approvePlan,
  archiveTask,
  disapprovePlan,
  findMilestone,
  getTask,
  listTasks,
  setTaskStatus,
  watchTasks,
} from './backlog';
import { referenceContext } from './changes';
import {
  clearChat,
  forgetChats,
  getConversation,
  listTaskChats,
  onChatEvent,
  sendChatMessage,
  sendMilestonePrMessage,
  setChatModel,
  showChatAsk,
} from './chat';
import type { Asker } from './asks';
import { answerAsk, onAsk } from './asks';
import { folderAccess } from './folders';
import { milestoneBranch } from '../shared/branches';
import { branchExists, currentBranch } from './worktree';
import {
  getProgress,
  getTaskSession,
  listModels,
  listProjects,
  listTaskWorkLog,
  listWorkLog,
  saveProgress,
  setModel,
  listConnectorGrants,
  revokeConnector,
} from './db';
import { logged, onWorkLogEntry } from './worklog';
import { dailyRecap } from './recap';
import type { WorkLogFields } from './worklog';
import { mergeTask, researchTask, restoreRuns, taskChanges, workOnTask } from './lifecycle';
import {
  changeProjectFolder,
  getProject,
  getSelectedProjectId,
  importProject,
  InvalidProjectError,
  removeProject,
  setSelectedProjectId,
} from './projects';
import { forgetRuns, listRuns, onRunChanged, showRunAsk, stopRun } from './runs';
import { importFromSlack } from './slackImport';
import { getAppSettings, setDefaultModel, setGraphLayout } from './settings';
import { listConnectors, setConnectorEnabled } from './connectors';
import { checkConnectors, getConnectorReport } from './connectorCheck';
import {
  forgetSequence,
  getSequence,
  onSequenceChanged,
  startSequence,
  stopSequence,
} from './sequence';

/** Stops watching the backlog of the selected project. */
let stopWatching: () => void = () => {};

/** The main process side of each operation: it gets the arguments the Api declares, and returns its result or a promise of it. */
type Handlers = {
  [Name in InvokeName]: (
    event: IpcMainInvokeEvent,
    ...args: Parameters<Invokes[Name]>
  ) => Awaited<ReturnType<Invokes[Name]>> | ReturnType<Invokes[Name]>;
};

/** Sends an event to every window of the app. */
function sendToAllWindows<Event extends EventName>(event: Event, payload: Events[Event]): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(event, payload);
  }
}

/** Watches the backlog of a project and sends its tasks to the renderer after each change. */
function watchProject(project: Project): void {
  stopWatching();

  function sendTasks(tasks: BacklogTask[]): void {
    sendToAllWindows('tasksChanged', { projectId: project.id, tasks });
  }
  stopWatching = watchTasks(project, sendTasks);
}

/** Opens the folder dialog with this title, attached to the window of the event when it has one. Resolves with the chosen folder, or null when canceled. */
async function chooseFolder(event: IpcMainInvokeEvent, title: string): Promise<string | null> {
  const window = BrowserWindow.fromWebContents(event.sender);
  const options = { title, properties: ['openDirectory' as const, 'createDirectory' as const] };
  const choice = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  if (choice.canceled || choice.filePaths.length === 0) {
    return null;
  }
  return choice.filePaths[0];
}

/** Runs an import and turns an InvalidProjectError into the error the renderer shows. */
async function importResult(load: () => Promise<Project>): Promise<ImportResult> {
  try {
    return { project: await load() };
  } catch (error) {
    if (error instanceof InvalidProjectError) {
      return { error: error.message };
    }
    throw error;
  }
}

async function handleImportProject(event: IpcMainInvokeEvent): Promise<ImportResult> {
  const folder = await chooseFolder(event, 'Import a project');
  if (folder === null) {
    return null;
  }
  return importResult(() => importProject(folder));
}

async function handleImportFromSlack(
  event: IpcMainInvokeEvent,
  threadUrl: string,
): Promise<ImportResult> {
  const parent = await chooseFolder(event, 'Choose where to create the project');
  if (parent === null) {
    return null;
  }
  return importResult(() => importFromSlack(threadUrl, parent));
}

async function handleChangeProjectFolder(
  event: IpcMainInvokeEvent,
  projectId: string,
): Promise<ImportResult> {
  const project = getProject(projectId);
  const running =
    listRuns(project.id).some((run) => run.state === 'running') ||
    getSequence(project.id)?.state === 'running';
  if (running) {
    return { error: `Stop the agents of ${project.name} before changing its folder` };
  }

  const folder = await chooseFolder(event, `Choose the folder of ${project.name}`);
  if (folder === null) {
    return null;
  }

  const result = await importResult(() => changeProjectFolder(project.id, folder));
  if (result !== null && 'project' in result && getSelectedProjectId() === project.id) {
    watchProject(result.project);
  }
  return result;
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
  const backlogTask = await getTask(project, taskId);
  const session = getTaskSession(project.id, backlogTask.id);
  return { ...backlogTask, researchModel: session?.researchModel ?? null };
}

function handleGetTaskHistory(
  _event: IpcMainInvokeEvent,
  projectId: string,
  taskId: string,
): WorkLogEntry[] {
  return listTaskWorkLog(getProject(projectId).id, taskId);
}

async function handleListRuns(_event: IpcMainInvokeEvent, projectId: string): Promise<Run[]> {
  const project = getProject(projectId);
  await restoreRuns(project);
  return listRuns(project.id);
}

/** The model kinds a task chooses. */
const MODEL_KINDS: ModelKind[] = ['research', 'work'];

/** Throws unless the renderer sent one of the known model kinds and a known model or null. */
function checkModelChoice(kind: string, model: Model | null, kinds: readonly string[]): void {
  const validKind = kinds.includes(kind);
  const validModel = model === null || (MODELS as readonly string[]).includes(model);
  if (!validKind || !validModel) {
    throw new Error(`Unknown model choice: ${kind} ${model}`);
  }
}

function handleSetDefaultModel(
  _event: IpcMainInvokeEvent,
  kind: DefaultModelKind,
  model: Model | null,
): AppSettings {
  checkModelChoice(kind, model, DEFAULT_MODEL_KINDS);
  return setDefaultModel(kind, model);
}

function handleSetGraphLayout(_event: IpcMainInvokeEvent, layout: GraphLayout): AppSettings {
  if (!GRAPH_LAYOUTS.includes(layout)) {
    throw new Error(`Unknown graph layout: ${layout}`);
  }
  return setGraphLayout(layout);
}

function handleSetModel(
  _event: IpcMainInvokeEvent,
  projectId: string,
  taskId: string,
  kind: ModelKind,
  model: Model | null,
): TaskModels {
  checkModelChoice(kind, model, MODEL_KINDS);
  return setModel(getProject(projectId).id, taskId, kind, model);
}

function handleLoggedSetModel(
  event: IpcMainInvokeEvent,
  projectId: string,
  taskId: string,
  kind: ModelKind,
  model: Model | null,
): Promise<TaskModels> {
  const detail = `Set the ${kind} model to ${model ?? 'Default'}`;
  return logged(projectId, { action: 'setModel', taskId, detail }, () =>
    handleSetModel(event, projectId, taskId, kind, model),
  );
}

/** Checks a chat subject sent by the renderer. A project subject must name the project of the call. */
function checkSubject(projectId: string, subject: ChatSubject): ChatSubject {
  const kinds = ['plan', 'task', 'changes', 'milestone', 'project'];
  const valid =
    kinds.includes(subject?.kind) && typeof subject.id === 'string' && subject.id !== '';
  if (!valid || (subject.kind === 'project' && subject.id !== projectId)) {
    throw new Error('Unknown chat subject');
  }
  return { kind: subject.kind, id: subject.id };
}

/** The longest part of a chat message the work log keeps. */
const LOGGED_MESSAGE_MAX = 200;

/** How the work log names a chat message: the task of a plan or task chat, and the chat it went to. */
function chatLogFields(subject: ChatSubject, text: string): WorkLogFields {
  const names = {
    plan: 'plan chat',
    task: 'task chat',
    changes: 'changes chat',
    milestone: 'milestone chat',
    project: 'project chat',
  };
  const onTask = ['plan', 'task', 'changes'].includes(subject?.kind);
  const where =
    subject?.kind === 'milestone' ? `chat of milestone ${subject.id}` : names[subject?.kind];

  let message = String(text).trim();
  if (message.length > LOGGED_MESSAGE_MAX) {
    message = `${message.slice(0, LOGGED_MESSAGE_MAX)}...`;
  }
  return {
    action: 'chat',
    taskId: onTask ? subject.id : null,
    milestoneId: subject?.kind === 'milestone' ? subject.id : null,
    detail: `Asked the ${where ?? 'chat'}: ${message}`,
  };
}

/** Checks a line range sent by the renderer: null, or whole numbers from first to last. */
function checkRange(range: LineRange | null): LineRange | null {
  if (range === null || range === undefined) {
    return null;
  }
  const valid =
    Number.isInteger(range.first) && Number.isInteger(range.last) && range.first <= range.last;
  if (!valid) {
    throw new Error('Unknown line range');
  }
  return { first: range.first, last: range.last };
}

/** Checks what the user picked in the changes: null, all the changes, or lines of a file with at least one range. */
function checkPick(pick: ChangesPick | null): ChangesPick | null {
  if (pick === null || pick === undefined) {
    return null;
  }
  if (pick.kind === 'all') {
    return { kind: 'all' };
  }

  const validPath = pick.kind === 'lines' && typeof pick.path === 'string' && pick.path !== '';
  if (!validPath) {
    throw new Error('Unknown pick in the changes');
  }
  const newLines = checkRange(pick.newLines);
  const oldLines = checkRange(pick.oldLines);
  if (newLines === null && oldLines === null) {
    throw new Error('The selection has no lines');
  }
  return { kind: 'lines', path: pick.path, newLines, oldLines };
}

/** Checks the changes reference of a chat message: null, or for a changes chat only, the unmerged branch or a merge commit with what was picked. */
function checkChangesReference(
  subject: ChatSubject,
  reference: ChangesReference | null,
): ChangesReference | null {
  if (reference === null || reference === undefined) {
    return null;
  }
  if (subject.kind !== 'changes') {
    throw new Error('Only a changes chat message names changes');
  }

  const source = reference.source;
  if (source?.kind === 'branch') {
    return { source: { kind: 'branch' }, pick: checkPick(reference.pick) };
  }
  if (source?.kind === 'merge' && typeof source.commit === 'string' && source.commit !== '') {
    return { source: { kind: 'merge', commit: source.commit }, pick: checkPick(reference.pick) };
  }
  throw new Error('Unknown changes of a chat message');
}

function handleSendChat(
  _event: IpcMainInvokeEvent,
  projectId: string,
  subject: ChatSubject,
  text: string,
  changes: ChangesReference | null,
): Promise<Conversation> {
  async function send(): Promise<Conversation> {
    if (String(text).trim() === '') {
      throw new Error('The message is empty');
    }
    const project = getProject(projectId);
    const checked = checkSubject(projectId, subject);
    const reference = checkChangesReference(checked, changes);

    function readChanges(mergeCommit: string | null): Promise<TaskChanges> {
      return taskChanges(project, checked.id, mergeCommit);
    }
    const context = reference === null ? null : await referenceContext(reference, readChanges);

    return sendChatMessage(project, checked, text, context);
  }
  return logged(projectId, chatLogFields(subject, text), send);
}

/** Asks the milestone chat to push the milestone branch and open its pull request. Refused when the milestone is unknown or its branch does not exist yet. */
function handleOpenMilestonePr(
  _event: IpcMainInvokeEvent,
  projectId: string,
  milestoneId: string,
): Promise<Conversation> {
  async function open(): Promise<Conversation> {
    const project = getProject(projectId);
    const milestone = await findMilestone(project.path, String(milestoneId));
    if (milestone === null) {
      throw new Error(`Unknown milestone: ${milestoneId}`);
    }

    const branch = milestoneBranch(milestone);
    if (!(await branchExists(project.path, branch))) {
      throw new Error(
        `The branch ${branch} does not exist yet: no task of the milestone was started`,
      );
    }

    const base = (await currentBranch(project.path)) ?? 'HEAD';
    return sendMilestonePrMessage(project, milestone.id, branch, base);
  }

  const subject: ChatSubject = { kind: 'milestone', id: String(milestoneId) };
  return logged(projectId, chatLogFields(subject, 'Open the milestone pull request'), open);
}

function handleSetChatModel(
  _event: IpcMainInvokeEvent,
  projectId: string,
  subject: ChatSubject,
  model: Model | null,
): Conversation {
  if (model !== null && !(MODELS as readonly string[]).includes(model)) {
    throw new Error(`Unknown model: ${model}`);
  }
  return setChatModel(getProject(projectId).id, checkSubject(projectId, subject), model);
}

function handleStartSequence(
  _event: IpcMainInvokeEvent,
  projectId: string,
  kind: RunKind,
  taskIds: string[],
): Promise<Sequence> {
  function start(): Sequence {
    if (taskIds.length === 0) {
      throw new Error('A sequence needs at least one task');
    }
    return startSequence(getProject(projectId), kind, taskIds);
  }

  const detail = `Started a ${kind} sequence on ${taskIds.join(', ')}`;
  return logged(projectId, { action: 'startSequence', taskId: null, detail }, start);
}

/** Checks the shape of an answer from the renderer before it reaches the agent. */
function checkedAnswer(answer: AskAnswer): AskAnswer {
  if (answer?.kind === 'connector' && ['once', 'project', 'deny'].includes(answer.answer)) {
    return { kind: 'connector', answer: answer.answer };
  }
  if (answer?.kind === 'folder' && (answer.answer === 'approve' || answer.answer === 'deny')) {
    return { kind: 'folder', answer: answer.answer };
  }

  if (
    answer?.kind === 'questions' &&
    typeof answer.answers === 'object' &&
    answer.answers !== null
  ) {
    const answers: Record<string, string> = {};
    for (const [question, text] of Object.entries(answer.answers)) {
      answers[question] = String(text);
    }
    return { kind: 'questions', answers };
  }

  throw new Error('Unknown answer to an agent question');
}

function handleAnswerAsk(_event: IpcMainInvokeEvent, askId: string, answer: AskAnswer): void {
  answerAsk(String(askId), checkedAnswer(answer));
}

function handleRemoveApprovedFolder(
  _event: IpcMainInvokeEvent,
  projectId: string,
  path: string,
): ApprovedFolder[] {
  const project = getProject(projectId);
  folderAccess.remove(project.id, String(path));
  return folderAccess.list(project.id);
}

/** Shows an ask on the run or the chat of the agent that asks, or hides it (null). */
function showAsk(projectId: string, asker: Asker, ask: Ask | null): void {
  if (asker.kind === 'run') {
    showRunAsk(projectId, asker.taskId, ask);
    return;
  }
  showChatAsk(projectId, asker.subject, ask);
}

const handleSaveProgress: Handlers['saveProgress'] = (_event, projectId, items) => {
  if (!Array.isArray(items)) {
    throw new Error('The progress lines must be a list');
  }
  saveProgress(getProject(projectId).id, items);
};

const handlers: Handlers = {
  listProjects: () => listProjects(),
  importProject: handleImportProject,
  importFromSlack: handleImportFromSlack,
  changeProjectFolder: handleChangeProjectFolder,
  removeProject: handleRemoveProject,
  selectProject: handleSelectProject,
  getSelectedProject: () => getSelectedProjectId(),

  listTasks: (_event, projectId) => listTasks(getProject(projectId)),
  getTask: handleGetTask,
  setTaskStatus: (_event, projectId, taskId, status) =>
    logged(projectId, { action: 'setStatus', taskId, detail: `Set status to ${status}` }, () =>
      setTaskStatus(getProject(projectId).path, taskId, status),
    ),
  archiveTask: (_event, projectId, taskId) =>
    logged(projectId, { action: 'archive', taskId, detail: 'Archived the task' }, () =>
      archiveTask(getProject(projectId).path, taskId),
    ),
  approvePlan: (_event, projectId, taskId, shownPlan) =>
    logged(projectId, { action: 'approvePlan', taskId, detail: 'Approved the plan' }, () =>
      approvePlan(getProject(projectId), taskId, String(shownPlan)),
    ),
  disapprovePlan: (_event, projectId, taskId) =>
    logged(projectId, { action: 'disapprovePlan', taskId, detail: 'Disapproved the plan' }, () =>
      disapprovePlan(getProject(projectId), taskId),
    ),

  listRuns: handleListRuns,
  researchTask: (_event, projectId, taskId) => researchTask(getProject(projectId), taskId, 'user'),
  startTask: (_event, projectId, taskId) => workOnTask(getProject(projectId), taskId, 'user'),
  stopRun: (_event, projectId, taskId, runId) =>
    logged(projectId, { action: 'stop', taskId, detail: 'Asked the run to stop' }, () =>
      stopRun(getProject(projectId).id, taskId, runId),
    ),
  answerAsk: handleAnswerAsk,
  listConnectorGrants: (_event, projectId) => listConnectorGrants(getProject(projectId).id),
  revokeConnector: (_event, projectId, grant) => revokeConnector(getProject(projectId).id, grant),
  listApprovedFolders: (_event, projectId) => folderAccess.list(getProject(projectId).id),
  removeApprovedFolder: handleRemoveApprovedFolder,
  getTaskChanges: (_event, projectId, taskId, mergeCommit) =>
    taskChanges(getProject(projectId), taskId, mergeCommit ?? null),
  getTaskHistory: handleGetTaskHistory,
  mergeTask: (_event, projectId, taskId) => mergeTask(getProject(projectId), taskId, 'user'),

  listModels: (_event, projectId) => listModels(getProject(projectId).id),
  setModel: handleLoggedSetModel,

  listTaskChats: (_event, projectId) => listTaskChats(getProject(projectId).id),
  getChat: (_event, projectId, subject) =>
    getConversation(getProject(projectId).id, checkSubject(projectId, subject)),
  sendChatMessage: handleSendChat,
  openMilestonePr: handleOpenMilestonePr,
  clearChat: (_event, projectId, subject) =>
    clearChat(getProject(projectId).id, checkSubject(projectId, subject)),
  setChatModel: handleSetChatModel,

  getSequence: (_event, projectId) => getSequence(getProject(projectId).id),
  startSequence: handleStartSequence,
  stopSequence: (_event, projectId) =>
    logged(
      projectId,
      { action: 'stopSequence', taskId: null, detail: 'Stopped the sequence' },
      () => stopSequence(getProject(projectId).id),
    ),

  getProgress: (_event, projectId) => getProgress(getProject(projectId).id),
  saveProgress: handleSaveProgress,

  listWorkLog: (_event, projectId) => listWorkLog(getProject(projectId).id),
  summarizeWorkLog: (_event, projectId, regenerate) =>
    dailyRecap(getProject(projectId), regenerate === true),

  getSettings: () => getAppSettings(),
  setDefaultModel: handleSetDefaultModel,
  setGraphLayout: handleSetGraphLayout,
  listConnectors: () => listConnectors(),
  setConnectorEnabled: (_event, name, enabled) =>
    setConnectorEnabled(String(name), enabled === true),
  checkConnectors: () => checkConnectors(),
  getConnectorReport: () => getConnectorReport(),
};

/** Registers every handler the renderer calls through window.electronAPI, forwards the run, chat and sequence changes to the renderer, and shows agent asks on their run or chat. */
export function registerIpcHandlers(): void {
  onAsk(showAsk);
  onRunChanged((run) => sendToAllWindows('runChanged', run));
  onChatEvent((event) => sendToAllWindows('chatEvent', event));
  onSequenceChanged((sequence) => sendToAllWindows('sequenceChanged', sequence));
  onWorkLogEntry((entry) => sendToAllWindows('workLogEntry', entry));

  for (const name of INVOKE_NAMES) {
    ipcMain.handle(name, handlers[name]);
  }
}
