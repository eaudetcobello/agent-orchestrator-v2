/** A folder with a Backlog.md backlog that the user imported. */
export type Project = {
  id: string;
  name: string;
  path: string;
};

/** A folder outside its project that the user let the agents of the project use. */
export type ApprovedFolder = {
  /** The absolute path: the top folder of a git repository, or a folder that is not in one. */
  path: string;
  /** ISO 8601 time of the approval. */
  addedAt: string;
};

/** The user's answer to a folder an agent asks for. */
export type FolderAnswer = 'approve' | 'deny';

/** One choice of an agent question. */
export type AskOption = {
  label: string;
  /** What picking it means, in the agent's words. */
  description: string;
};

/** One question of the AskUserQuestion tool. The user picks one option, several when `multiSelect`, or types an answer. */
export type AskQuestion = {
  question: string;
  /** A short label of the question, such as "Library". */
  header: string;
  options: AskOption[];
  multiSelect: boolean;
};

export type ConnectorGrant = {
  connector: string;
  account: string;
  operation: string;
};

export type ConnectorChoice = 'once' | 'project' | 'deny';

/** What an agent asks the user: a folder outside its project with its reason, or questions with choices. A folder is the top folder of a git repository, or the folder itself. */
export type AskBody =
  | {
      kind: 'connector';
      connector: string;
      account: string | null;
      operation: string;
      reason: string;
      parameters: string;
    }
  | { kind: 'folder'; path: string; reason: string }
  | { kind: 'questions'; questions: AskQuestion[] };

/** A question an agent waits on, shown to the user until they answer. The answer names its `id`. */
export type Ask = AskBody & { id: string };

/** A folder request of an agent. */
export type FolderAsk = Extract<Ask, { kind: 'folder' }>;

/** The questions of an AskUserQuestion call. */
export type QuestionsAsk = Extract<Ask, { kind: 'questions' }>;

/** The user's answer to an ask, of the same kind. `answers` maps the text of each question to the labels picked, joined with ", ", or to the text the user typed. */
export type AskAnswer =
  | { kind: 'connector'; answer: ConnectorChoice }
  | { kind: 'folder'; answer: FolderAnswer }
  | { kind: 'questions'; answers: Record<string, string> };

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

/** The name the app shows for each model. */
export const MODEL_NAMES: Record<Model, string> = {
  opus: 'Opus',
  sonnet: 'Sonnet',
  haiku: 'Haiku',
};

/** Research covers the research run and the chat, work covers the work run. */
export type ModelKind = 'research' | 'work';

/** The models of one task. Null leaves the default model of the settings. */
export type TaskModels = Record<ModelKind, Model | null>;

/** What a default model of the settings applies to: research and work runs of tasks left on Default, the chats of a task left on Default (plan, task and changes chats), milestone chats, the project chat, and the daily recap of the work log. */
export type DefaultModelKind = ModelKind | 'taskChat' | 'milestoneChat' | 'projectChat' | 'recap';

/** Every default model kind, in the order the settings show them. */
export const DEFAULT_MODEL_KINDS: DefaultModelKind[] = [
  'research',
  'work',
  'taskChat',
  'milestoneChat',
  'projectChat',
  'recap',
];

/** The model of a kind that always has one, used while the settings hold none. The other kinds leave the Claude Code default. */
export const FALLBACK_MODELS: Partial<Record<DefaultModelKind, Model>> = { recap: 'sonnet' };

/** How the board draws its arrows: straight from card to card, which can cross other cards, or around the cards. */
export type GraphLayout = 'overlap' | 'noOverlap';

export const GRAPH_LAYOUTS: readonly GraphLayout[] = ['overlap', 'noOverlap'];

/** The settings of the app, shared by every project. */
export type AppSettings = {
  /** The default model of each kind. Null leaves the Claude Code default. */
  defaultModels: Record<DefaultModelKind, Model | null>;
  graphLayout: GraphLayout;
};

/** The name of the row that stands for every claude.ai connector of the signed-in account. */
export const CLAUDE_AI_CONNECTORS = 'claude.ai';

/** An MCP server the agent that opens a milestone PR can use: one of the user scope of ~/.claude.json, or the claude.ai connectors as one row. */
export type Connector = {
  name: string;
  source: 'user' | 'claudeai';
  /** The URL of a remote server, the command of a local one, or a short text for the claude.ai row. */
  detail: string;
  /** True when the agent gets the server. */
  enabled: boolean;
};

/** How one MCP server answered a connection check. A claude.ai connector has the scope `claudeai`. `missing` is a connector turned on that the check never saw, `timeout` one still connecting at the deadline. */
export type ConnectorStatus = {
  name: string;
  scope: string | null;
  status: 'connected' | 'failed' | 'needs-auth' | 'pending' | 'disabled' | 'missing' | 'timeout';
  /** How many tools the server offers once connected. */
  tools: number;
  error: string | null;
  /** What the user can do to fix the connector, null once connected. */
  action: string | null;
};

/** The result of one Check connections: `none-enabled` when no connector is turned on, `no-results` when the check saw none of them. */
export type ConnectorReport = {
  /** When the check ended, as an ISO time. Each check gets a later time than the one before. */
  checkedAt: string;
  outcome: 'checked' | 'none-enabled' | 'no-results';
  statuses: ConnectorStatus[];
  counts: Record<ConnectorStatus['status'], number>;
  /** What the user can do next when the outcome is not `checked`, null otherwise. */
  nextStep: string | null;
  /** True when the connectors turned on, or their configuration, changed since the check. */
  stale: boolean;
};

/** What a run does on its task: write the plan or implement it. */
export type RunKind = 'research' | 'work';

export type RunState = 'running' | 'done' | 'failed' | 'stopped';

/** One agent run on a task. The main process saves the last run of each task, so it survives an app restart. */
export type Run = {
  /** Names this attempt from its creation, so a stop meant for it never reaches a later run of the task. */
  id: string;
  projectId: string;
  taskId: string;
  kind: RunKind;
  state: RunState;
  /** When the run was created, as an ISO 8601 time. Null for runs saved before the app recorded it. */
  startedAt: string | null;
  /** True once the user asked a running run to stop. It stays running until its agent ends, then becomes stopped. */
  stopRequested: boolean;
  /** The last tool call or text of the agent, empty until the first one. */
  step: string;
  /** The Agent SDK session id, null until the agent reports it. */
  sessionId: string | null;
  /** The error text of a failed run, null otherwise. */
  error: string | null;
  /** The task branch of a work run that is not merged yet, null otherwise. */
  branch: string | null;
  /** What the running agent waits for the user to answer, null otherwise. */
  ask: Ask | null;
};

/** A merge of a task branch that the app made, kept so its changes can be read later. */
export type TaskMerge = {
  taskId: string;
  branch: string;
  /** The id of the merge commit. Its first parent is the branch merged into, its second the task branch. */
  commit: string;
  /** ISO 8601 time of the merge. */
  mergedAt: string;
};

/** The changes of a task branch: the ones Merge would bring, or the ones a merge brought. */
export type TaskChanges = {
  taskId: string;
  branch: string;
  /** The branch Merge merges into (the task's milestone branch, or the project's current branch), null once merged. */
  target: string | null;
  /** The merge that brought the changes, null when the branch is not merged yet. */
  merge: TaskMerge | null;
  /** The subjects of the branch's commits, oldest first. */
  commits: string[];
  /** The unified diff of the branch since it left its merge target, as `git diff` prints it. Empty when nothing changed. */
  diff: string;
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

/** What a chat is about: the plan of one task (the review dialog chat, which resumes the research session), one task, the changes of one task's branch, one milestone and its tasks, or the whole project. A project subject's id is the project id. */
export type ChatSubject =
  | { kind: 'plan'; id: string }
  | { kind: 'task'; id: string }
  | { kind: 'changes'; id: string }
  | { kind: 'milestone'; id: string }
  | { kind: 'project'; id: string };

/** What a chat dialog is about. */
export type ChatTarget = {
  subject: ChatSubject;
  title: string;
  /** For a project chat, the milestone chat its badge menu switches to: the milestone shown on the canvas, if any. */
  milestone?: ChatTarget;
};

/** One line of a project's progress card. `order` grows with each new line, so the highest is the newest. */
export type ProgressItem =
  | { kind: 'sequence'; key: string; order: number; sequence: Sequence }
  | { kind: 'run'; key: string; order: number; run: Run }
  | {
      kind: 'chat';
      key: string;
      order: number;
      /** The chat kind and title, such as "Task · Fix login". */
      label: string;
      /** What the agent is doing, null when it is thinking or writing. */
      activity: string | null;
      target: ChatTarget;
      /** False once the answer ended or the chat dialog opened again. */
      answering: boolean;
      /** True while the agent waits for the user to answer what it asks. Absent in lines saved before asks. */
      asking?: boolean;
    };

/** True when both subjects name the same task or the same milestone. */
export function sameSubject(a: ChatSubject, b: ChatSubject): boolean {
  return a.kind === b.kind && a.id === b.id;
}

/** Which changes of a task a changes chat message is about: those of its unmerged branch, or those a recorded merge brought. */
export type ChangesSource = { kind: 'branch' } | { kind: 'merge'; commit: string };

/** Line numbers from `first` to `last`, both included. */
export type LineRange = { first: number; last: number };

/** What the user picked in the changes: all of them, or lines of one file by their line numbers in the new and the old file. A range is null when no picked line has a number on that side. */
export type ChangesPick =
  | { kind: 'all' }
  | { kind: 'lines'; path: string; newLines: LineRange | null; oldLines: LineRange | null };

/** The changes a changes chat message is about, and what the user picked in them, null for nothing. The main process reads the diff again from it. */
export type ChangesReference = {
  source: ChangesSource;
  pick: ChangesPick | null;
};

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
  /** What the agent is doing while it answers, such as "Read chat.ts", null when it is thinking or writing. */
  activity: string | null;
  messages: ChatMessage[];
  /** The model of the chat: the one picked, or the one its last message used. Null until then, or after Default is picked. */
  model: Model | null;
  /** The model the default resolves to: the task's research model or the settings, null for the Claude Code default. */
  defaultModel: Model | null;
  /** What the answering agent waits for the user to answer, null otherwise. */
  ask: Ask | null;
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
    }
  /** The agent started a tool, or went back to thinking or writing (null), while it answers. */
  | { kind: 'activity'; projectId: string; subject: ChatSubject; activity: string | null }
  /** The chat was cleared: it has no messages, and its next message starts a new agent session. */
  | { kind: 'cleared'; projectId: string; subject: ChatSubject }
  /** The chat chose another model, null for the default. */
  | { kind: 'model'; projectId: string; subject: ChatSubject; model: Model | null }
  /** The agent asks the user something, or the ask ended (null). */
  | { kind: 'ask'; projectId: string; subject: ChatSubject; ask: Ask | null };

/** The kinds of task event the work log records. */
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
  | 'stopSequence'
  | 'runEnded';

/** Who caused a work log entry: the user through the UI, or a sequence. */
export type WorkLogCause = 'user' | 'sequence';

/** One event in a project, with how it ended. */
export type WorkLogEntry = {
  id: number;
  projectId: string;
  /** When the action ended, as an ISO 8601 time. */
  at: string;
  action: WorkLogAction;
  /** The task the action was on, null for a milestone, project or sequence action. */
  taskId: string | null;
  /** The milestone a milestone chat message went to, null for any other action. */
  milestoneId: string | null;
  /** What was done, in words, for example `Set status to Done`. */
  detail: string;
  /** The error text of a failed action, null when it succeeded. */
  error: string | null;
  cause: WorkLogCause;
  /** The merge commit of a successful merge, null for any other entry and for merges logged before the app stored it. */
  commit: string | null;
};

/** The AI daily recap of a project's work log. */
export type WorkLogRecap = {
  /** The recap as markdown, null when the period has no actions. */
  markdown: string | null;
  /** The start of the period it covers: local midnight of the last day before today with actions, or of today. ISO 8601. */
  from: string;
  /** How many actions the period holds. */
  entryCount: number;
  /** When Claude wrote the recap, as an ISO 8601 time. */
  generatedAt: string;
};
