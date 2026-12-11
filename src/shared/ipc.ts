import type { TaskChats } from './readiness';
import type {
  AppSettings,
  ApprovedFolder,
  ConnectorGrant,
  AskAnswer,
  BacklogTask,
  ChangesReference,
  ChatEvent,
  ChatSubject,
  Connector,
  ConnectorReport,
  Conversation,
  DefaultModelKind,
  GraphLayout,
  ImportResult,
  Model,
  ModelKind,
  ProgressItem,
  Project,
  Run,
  RunKind,
  Sequence,
  Task,
  TaskChanges,
  TaskModels,
  TasksChange,
  TaskStatus,
  WorkLogEntry,
  WorkLogRecap,
} from './types';

/**
 * The operations the renderer invokes in the main process. Each one is declared only here:
 * its name is its IPC channel, and the main process handlers are type-checked against it.
 */
export type Invokes = {
  listProjects(): Promise<Project[]>;
  /** Opens the folder dialog and imports the chosen folder. */
  importProject(): Promise<ImportResult>;
  /** Opens the folder dialog for where to create the project, then has Claude turn the Slack thread into a new project with its tasks. */
  importFromSlack(threadUrl: string): Promise<ImportResult>;
  /** Opens the folder dialog and points the project at the chosen folder. Refused while an agent of the project runs. */
  changeProjectFolder(projectId: string): Promise<ImportResult>;
  /** Forgets a project and its chats. Files on disk stay. */
  removeProject(projectId: string): Promise<void>;
  /** Watches the project's backlog and remembers it as the selection for the next start. */
  selectProject(projectId: string): Promise<void>;
  getSelectedProject(): Promise<string | null>;

  listTasks(projectId: string): Promise<BacklogTask[]>;
  getTask(projectId: string, taskId: string): Promise<Task>;
  setTaskStatus(projectId: string, taskId: string, status: TaskStatus): Promise<void>;
  archiveTask(projectId: string, taskId: string): Promise<void>;
  /** Approves the plan of a task. Rejects when the plan is no longer `shownPlan`, the plan the user read. */
  approvePlan(projectId: string, taskId: string, shownPlan: string): Promise<void>;
  /** Marks the current plan of a task disapproved, which removes its approval. */
  disapprovePlan(projectId: string, taskId: string): Promise<void>;

  listRuns(projectId: string): Promise<Run[]>;
  researchTask(projectId: string, taskId: string): Promise<Run>;
  startTask(projectId: string, taskId: string): Promise<Run>;
  /** Asks the run `runId` of a task to stop. Rejects when that run is no longer the task's running one. */
  stopRun(projectId: string, taskId: string, runId: string): Promise<Run>;
  /** Answers the ask `askId` of a running agent or answering chat. Rejects once the ask no longer waits, or for an answer of another kind. */
  answerAsk(askId: string, answer: AskAnswer): Promise<void>;
  /** Remembered operations across all chats and runs of a project. */
  listConnectorGrants(projectId: string): Promise<ConnectorGrant[]>;
  revokeConnector(projectId: string, grant: ConnectorGrant): Promise<ConnectorGrant[]>;
  /** The folders outside the project that the user approved for its agents, oldest first. */
  listApprovedFolders(projectId: string): Promise<ApprovedFolder[]>;
  /** Forgets an approved folder, so agents ask for it again, and resolves with the approved folders. */
  removeApprovedFolder(projectId: string, path: string): Promise<ApprovedFolder[]>;
  /** The commits and diff of a task branch: those of the recorded merge `mergeCommit`, or with null, the pending branch when present, otherwise those of the task's last merge. */
  getTaskChanges(
    projectId: string,
    taskId: string,
    mergeCommit: string | null,
  ): Promise<TaskChanges>;
  /** The work log entries of a task, newest first. */
  getTaskHistory(projectId: string, taskId: string): Promise<WorkLogEntry[]>;
  /** Merges the branch of a done work run into the project's current branch. Resolves with the branch. */
  mergeTask(projectId: string, taskId: string): Promise<string>;

  listModels(projectId: string): Promise<Record<string, TaskModels>>;
  setModel(
    projectId: string,
    taskId: string,
    kind: ModelKind,
    model: Model | null,
  ): Promise<TaskModels>;

  listTaskChats(projectId: string): Promise<Record<string, TaskChats>>;
  getChat(projectId: string, subject: ChatSubject): Promise<Conversation>;
  /** Sends a message and resolves at once. The answer streams through onChatEvent. A changes chat message names its changes, which the agent gets with it. */
  sendChatMessage(
    projectId: string,
    subject: ChatSubject,
    text: string,
    changes: ChangesReference | null,
  ): Promise<Conversation>;
  /** Asks the milestone chat to push the milestone branch and open its pull request with a Why, What, How description, and resolves at once with the chat. The answer streams through onChatEvent. */
  openMilestonePr(projectId: string, milestoneId: string): Promise<Conversation>;
  /** Empties a chat and forgets its agent session, so its next message starts fresh, and resolves with the conversation. Refused while the agent answers. */
  clearChat(projectId: string, subject: ChatSubject): Promise<Conversation>;
  /** Sets the model of a chat's next messages, null for its default, and resolves with the conversation. */
  setChatModel(projectId: string, subject: ChatSubject, model: Model | null): Promise<Conversation>;

  getSequence(projectId: string): Promise<Sequence | null>;
  startSequence(projectId: string, kind: RunKind, taskIds: string[]): Promise<Sequence>;
  stopSequence(projectId: string): Promise<Sequence>;

  /** The lines of a project's progress card, kept across restarts. */
  getProgress(projectId: string): Promise<ProgressItem[]>;
  /** Replaces the lines of a project's progress card. */
  saveProgress(projectId: string, items: ProgressItem[]): Promise<void>;

  /** The work log of a project, newest first. */
  listWorkLog(projectId: string): Promise<WorkLogEntry[]>;
  /** The daily recap of the work log over today and the last earlier day with actions: the one stored today, or a new one from Claude when there is none or `regenerate` is true. */
  summarizeWorkLog(projectId: string, regenerate: boolean): Promise<WorkLogRecap>;

  getSettings(): Promise<AppSettings>;
  /** Sets the default model of a kind. Null goes back to the Claude Code default, and is refused for a kind with a fallback model. */
  setDefaultModel(kind: DefaultModelKind, model: Model | null): Promise<AppSettings>;
  /** Sets how the board draws its arrows. */
  setGraphLayout(layout: GraphLayout): Promise<AppSettings>;
  /** The MCP servers the agent that opens a milestone PR can use, each with whether it is turned on. */
  listConnectors(): Promise<Connector[]>;
  /** Turns a connector on or off and resolves with the connectors. */
  setConnectorEnabled(name: string, enabled: boolean): Promise<Connector[]>;
  /** Connects to the connectors turned on, without sending a message, and resolves with the report of the check. */
  checkConnectors(): Promise<ConnectorReport>;
  /** The report of the last check, null before the first one. Never starts a check. */
  getConnectorReport(): Promise<ConnectorReport | null>;
};

/** The events the main process sends to every window, each with its payload. The event name is its IPC channel. */
export type Events = {
  tasksChanged: TasksChange;
  runChanged: Run;
  chatEvent: ChatEvent;
  sequenceChanged: Sequence;
  workLogEntry: WorkLogEntry;
};

export type InvokeName = keyof Invokes;
export type EventName = keyof Events;

/** Call to stop receiving updates. */
export type StopListening = () => void;

/** The renderer's listener of an event: `onTasksChanged` for `tasksChanged`. */
export type ListenerName<Event extends EventName> = `on${Capitalize<Event>}`;

type Listeners = {
  [Event in EventName as ListenerName<Event>]: (
    callback: (payload: Events[Event]) => void,
  ) => StopListening;
};

/** What the renderer sees as `window.electronAPI`: every operation, and a listener per event. */
export type Api = Invokes & Listeners;

// Typed as a record so the type checker fails when an operation or event is missing or unknown.
const INVOKE_KEYS: Record<InvokeName, true> = {
  listProjects: true,
  importProject: true,
  importFromSlack: true,
  changeProjectFolder: true,
  removeProject: true,
  selectProject: true,
  getSelectedProject: true,
  listTasks: true,
  getTask: true,
  setTaskStatus: true,
  archiveTask: true,
  approvePlan: true,
  disapprovePlan: true,
  listRuns: true,
  researchTask: true,
  startTask: true,
  stopRun: true,
  answerAsk: true,
  listConnectorGrants: true,
  revokeConnector: true,
  listApprovedFolders: true,
  removeApprovedFolder: true,
  getTaskChanges: true,
  getTaskHistory: true,
  mergeTask: true,
  listModels: true,
  setModel: true,
  listTaskChats: true,
  getChat: true,
  sendChatMessage: true,
  openMilestonePr: true,
  clearChat: true,
  setChatModel: true,
  getSequence: true,
  startSequence: true,
  stopSequence: true,
  getProgress: true,
  saveProgress: true,
  listWorkLog: true,
  summarizeWorkLog: true,
  getSettings: true,
  setDefaultModel: true,
  setGraphLayout: true,
  listConnectors: true,
  setConnectorEnabled: true,
  checkConnectors: true,
  getConnectorReport: true,
};

const EVENT_KEYS: Record<EventName, true> = {
  tasksChanged: true,
  runChanged: true,
  chatEvent: true,
  sequenceChanged: true,
  workLogEntry: true,
};

/** The names of every operation, for the preload script and the main process to wire at run time. */
export const INVOKE_NAMES = Object.keys(INVOKE_KEYS) as InvokeName[];

/** The names of every event. */
export const EVENT_NAMES = Object.keys(EVENT_KEYS) as EventName[];

export function listenerName<Event extends EventName>(event: Event): ListenerName<Event> {
  const capitalized = event.charAt(0).toUpperCase() + event.slice(1);
  return `on${capitalized}` as ListenerName<Event>;
}
