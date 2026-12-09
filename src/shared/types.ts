/** A folder with a Backlog.md backlog that the user imported. */
export type Project = {
  id: string;
  name: string;
  path: string;
};

/** What importing a folder gives: the project, an error to show, or null when the user cancelled the dialog. */
export type ImportResult = { project: Project } | { error: string } | null;

/** A Backlog milestone. `title` equals `id` when no milestone file has this id. */
export type Milestone = {
  id: string;
  title: string;
};

/** A task as the canvas shows it. */
export type BacklogTask = {
  id: string;
  title: string;
  status: string;
  dependencies: string[];
  parentTaskId: string | null;
  /** True when every dependency is done, as the backlog CLI reports it. */
  isReady: boolean;
  hasPlan: boolean;
  /** True when the user approved the current plan in the plan view. A plan changed since then is not approved. */
  planApproved: boolean;
  /** True when the user disapproved the current plan in the plan view. A plan changed since then is not disapproved. */
  planDisapproved: boolean;
  milestone: Milestone | null;
};

export type AcceptanceCriterion = {
  index: number;
  text: string;
  checked: boolean;
};

/** A task with the content the plan view shows. */
export type Task = BacklogTask & {
  description: string | null;
  implementationPlan: string | null;
  acceptanceCriteria: AcceptanceCriterion[];
  /** The model of the research run that wrote the plan, null when no run wrote it. */
  researchModel: string | null;
};

/** The tasks of a project after a change of its backlog files. */
export type TasksChange = {
  projectId: string;
  tasks: BacklogTask[];
};

export enum TaskStatus {
  TODO = 'To Do',
  IN_PROGRESS = 'In Progress',
  DONE = 'Done',
}

/** True for a task in the Backlog final status. */
export function isDone(status: string | undefined): boolean {
  return status?.trim().toLowerCase() === 'done';
}

/** The model aliases a task can choose. The Agent SDK accepts them as its `model` option. */
export const MODELS = ['opus', 'sonnet', 'haiku'] as const;

export type Model = (typeof MODELS)[number];

/** Research covers the research run and the chat, work covers the work run. */
export type ModelKind = 'research' | 'work';

/** The models of one task. Null leaves the Claude Code default. */
export type TaskModels = Record<ModelKind, Model | null>;

/** What a run does on its task: write the plan or implement it. */
export type RunKind = 'research' | 'work';

export type RunState = 'running' | 'done' | 'failed' | 'stopped';

/** One agent run on a task. Runs live in the main process memory only. */
export type Run = {
  projectId: string;
  taskId: string;
  kind: RunKind;
  state: RunState;
  /** The last tool call or text of the agent, empty until the first one. */
  step: string;
  /** The Agent SDK session id, null until the agent reports it. */
  sessionId: string | null;
  /** The error text of a failed run, null otherwise. */
  error: string | null;
  /** The task branch of a work run that is not merged yet, null otherwise. */
  branch: string | null;
};

/** Runs of one kind on a list of tasks, one after another. */
export type Sequence = {
  projectId: string;
  kind: RunKind;
  /** The tasks in the order they run. */
  taskIds: string[];
  /** The position of the task being run, or where the sequence failed or stopped. Equals the length of taskIds once done. */
  index: number;
  state: RunState;
  /** The error text of a failed sequence, prefixed with the task id, null otherwise. */
  error: string | null;
};

/** What a chat is about: the plan of one task (the review dialog chat, which resumes the research session), one task, one milestone and its tasks, or the whole project. A project subject's id is the project id. */
export type ChatSubject =
  | { kind: 'plan'; id: string }
  | { kind: 'task'; id: string }
  | { kind: 'milestone'; id: string }
  | { kind: 'project'; id: string };

/** True when both subjects name the same task or the same milestone. */
export function sameSubject(a: ChatSubject, b: ChatSubject): boolean {
  return a.kind === b.kind && a.id === b.id;
}

/** One message of a chat. `id` is its index in the conversation. */
export type ChatMessage = {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  /** The error text of an answer that failed or was stopped, null otherwise. */
  error: string | null;
};

/** The chat of one subject with its agent. */
export type Conversation = {
  projectId: string;
  subject: ChatSubject;
  /** True while the agent answers the last message. */
  answering: boolean;
  messages: ChatMessage[];
};

/** A change of a conversation, streamed to the renderer while the agent answers. */
export type ChatEvent =
  | { kind: 'message'; projectId: string; subject: ChatSubject; message: ChatMessage }
  /** Text appended to a message. `offset` is the length of its text before the append. */
  | {
      kind: 'delta';
      projectId: string;
      subject: ChatSubject;
      messageId: number;
      offset: number;
      text: string;
    }
  | {
      kind: 'end';
      projectId: string;
      subject: ChatSubject;
      messageId: number;
      error: string | null;
    };

/** The kinds of user action the work log records. */
export type WorkLogAction =
  | 'research'
  | 'start'
  | 'stop'
  | 'merge'
  | 'approvePlan'
  | 'disapprovePlan'
  | 'setStatus'
  | 'archive'
  | 'setModel'
  | 'chat'
  | 'startSequence'
  | 'stopSequence';

/** One action of the user in a project, with how it ended. */
export type WorkLogEntry = {
  id: number;
  projectId: string;
  /** When the action ended, as an ISO 8601 time. */
  at: string;
  action: WorkLogAction;
  /** The task the action was on, null for a milestone, project or sequence action. */
  taskId: string | null;
  /** What was done, in words, for example `Set status to Done`. */
  detail: string;
  /** The error text of a failed action, null when it succeeded. */
  error: string | null;
};

/** Call to stop receiving updates. */
export type StopListening = () => void;

export type Api = {
  listProjects(): Promise<Project[]>;
  /** Opens the folder dialog and imports the chosen folder. */
  importProject(): Promise<ImportResult>;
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
  stopRun(projectId: string, taskId: string): Promise<Run>;
  /** Merges the branch of a done work run into the project's current branch. Resolves with the branch. */
  mergeTask(projectId: string, taskId: string): Promise<string>;

  listModels(projectId: string): Promise<Record<string, TaskModels>>;
  setModel(
    projectId: string,
    taskId: string,
    kind: ModelKind,
    model: Model | null,
  ): Promise<TaskModels>;

  getChat(projectId: string, subject: ChatSubject): Promise<Conversation>;
  /** Sends a message and resolves at once. The answer streams through onChatEvent. */
  sendChatMessage(projectId: string, subject: ChatSubject, text: string): Promise<Conversation>;

  getSequence(projectId: string): Promise<Sequence | null>;
  startSequence(projectId: string, kind: RunKind, taskIds: string[]): Promise<Sequence>;
  stopSequence(projectId: string): Promise<Sequence>;

  /** The work log of a project, newest first. */
  listWorkLog(projectId: string): Promise<WorkLogEntry[]>;

  onTasksChanged(callback: (change: TasksChange) => void): StopListening;
  onRunChanged(callback: (run: Run) => void): StopListening;
  onChatEvent(callback: (event: ChatEvent) => void): StopListening;
  onSequenceChanged(callback: (sequence: Sequence) => void): StopListening;
  onWorkLogEntry(callback: (entry: WorkLogEntry) => void): StopListening;
};
