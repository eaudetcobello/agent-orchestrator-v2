import { query } from '@anthropic-ai/claude-agent-sdk';
import type { Options, SDKAssistantMessage, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { basename } from 'node:path';
import type { TaskChats } from '../shared/readiness';
import { askSummary } from '../shared/asks';
import type {
  Ask,
  ChatEvent,
  ChatMessage,
  ChatSubject,
  Conversation,
  Model,
  Project,
} from '../shared/types';
import type { ChangesContext } from './changes';
import {
  chatOptions,
  chatPrompt,
  milestonePrOptions,
  milestonePrPrompt,
  projectChatOptions,
} from './claude';
import {
  clearChat as deleteChat,
  getChatModel,
  getChatSession,
  getTaskSession,
  hasOwnPlanSession,
  listChatMessages,
  saveChatMessage,
  saveTaskChatSession,
  saveChatSession,
  setChatModel as saveChatModel,
} from './db';
import type { AskTools } from './askTools';
import { askTools } from './askTools';
import { chatDefaultModel, chatModel } from './settings';
import { isBusy, RunConflictError } from './runs';

/** Thrown when a message is sent to a chat whose agent is still answering. */
export class ChatBusyError extends Error {
  constructor(subject: ChatSubject) {
    super(`${subjectName(subject)} is already answering a message`);
    this.name = 'ChatBusyError';
  }
}

/** A conversation as kept in memory. Its models are read from the database each time it is sent. */
type StoredConversation = Omit<Conversation, 'model' | 'defaultModel'>;

type ChatEntry = {
  conversation: StoredConversation;
  /** Aborts the answer being written, null when the agent is idle. */
  controller: AbortController | null;
  /** Ends the asks of the answer being written: when it ends or is aborted. */
  asks: AbortController | null;
  /** The session id the agent reported for the answer being written. */
  sessionId: string | null;
};

/** Project id to subject key to the conversation of that subject. Loaded from the database on first use. */
const chatsByProject = new Map<string, Map<string, ChatEntry>>();

let notifyChatEvent: (event: ChatEvent) => void = () => {};

/** Sets the function told about each change of a conversation. */
export function onChatEvent(listener: (event: ChatEvent) => void): void {
  notifyChatEvent = listener;
}

/** "Task TASK-1" or "Milestone m-1", for error texts. */
function subjectName(subject: ChatSubject): string {
  const names = {
    plan: 'Plan of',
    task: 'Task',
    changes: 'Changes of',
    milestone: 'Milestone',
    project: 'Project',
  };
  return `${names[subject.kind]} ${subject.id}`;
}

/** The key of a subject in a project's chats, so two kinds of chat never share one. */
function subjectKey(subject: ChatSubject): string {
  return `${subject.kind}:${subject.id}`;
}

/** A copy of the conversation to send, with the chat's model and the model its default resolves to. */
function copyConversation(conversation: StoredConversation): Conversation {
  const { projectId, subject } = conversation;
  return {
    ...conversation,
    subject: { ...subject },
    messages: conversation.messages.map((message) => ({ ...message })),
    model: getChatModel(projectId, subject),
    defaultModel: chatDefaultModel(projectId, subject),
  };
}

function chatEntry(projectId: string, subject: ChatSubject): ChatEntry {
  let chats = chatsByProject.get(projectId);
  if (!chats) {
    chats = new Map();
    chatsByProject.set(projectId, chats);
  }

  const key = subjectKey(subject);
  let entry = chats.get(key);
  if (!entry) {
    const messages = listChatMessages(projectId, subject);
    entry = {
      conversation: {
        projectId,
        subject: { ...subject },
        answering: false,
        activity: null,
        messages,
        ask: null,
      },
      controller: null,
      asks: null,
      sessionId: null,
    };
    chats.set(key, entry);
  }
  return entry;
}

export function getConversation(projectId: string, subject: ChatSubject): Conversation {
  return copyConversation(chatEntry(projectId, subject).conversation);
}

export function taskChats(projectId: string, taskId: string): TaskChats {
  return {
    plan: isAnswering(projectId, { kind: 'plan', id: taskId }),
    changes: isAnswering(projectId, { kind: 'changes', id: taskId }),
  };
}

/** A snapshot for the graph, including chats that still have an open dialog. */
export function listTaskChats(projectId: string): Record<string, TaskChats> {
  const active: Record<string, TaskChats> = {};
  for (const { conversation } of chatsByProject.get(projectId)?.values() ?? []) {
    const { subject, answering } = conversation;
    if (answering && (subject.kind === 'plan' || subject.kind === 'changes')) {
      active[subject.id] = taskChats(projectId, subject.id);
    }
  }
  return active;
}

function isAnswering(projectId: string, subject: ChatSubject): boolean {
  return chatsByProject.get(projectId)?.get(subjectKey(subject))?.conversation.answering ?? false;
}

/** The SDK options of a chat message, with the chat's own model, otherwise its default. A plan chat resumes the session of the task's research run, so it remembers the research, until it is cleared. Every other chat resumes its own session. The plan, task and milestone chats can read files and change tasks only, like a changes chat about a merge. The project chat, and a changes chat about an unmerged branch, can also edit files and run commands; the changes prompt keeps its edits in the task worktree. */
function chatSetup(
  project: Project,
  subject: ChatSubject,
  changes: ChangesContext | null,
  asks: AskTools,
): Options {
  const model = chatModel(project.id, subject);
  switch (subject.kind) {
    case 'plan': {
      const sessionId = hasOwnPlanSession(project.id, subject.id)
        ? getChatSession(project.id, subject)
        : (getTaskSession(project.id, subject.id)?.sessionId ?? null);
      return chatOptions(project.path, sessionId, model, asks);
    }
    case 'changes':
      // The cwd stays the project root, as in a read-only answer, so the session resumes once the worktree is gone.
      if (changes?.editable) {
        return projectChatOptions(project.path, getChatSession(project.id, subject), model, asks);
      }
      return chatOptions(project.path, getChatSession(project.id, subject), model, asks);
    case 'task':
    case 'milestone':
      return chatOptions(project.path, getChatSession(project.id, subject), model, asks);
    case 'project':
      return projectChatOptions(project.path, getChatSession(project.id, subject), model, asks);
  }
}

/** Stores the model a chat on its default is about to use, so the chat keeps it when the default changes later. Does nothing when the chat has its own model or the default is the Claude Code default. */
function pinChatModel(projectId: string, subject: ChatSubject): void {
  if (getChatModel(projectId, subject) !== null) {
    return;
  }
  const model = chatDefaultModel(projectId, subject);
  if (model !== null) {
    saveChatModel(projectId, subject, model);
    emit({ kind: 'model', projectId, subject, model });
  }
}

/** Sets the model of a chat's next messages, null for its default, and returns the conversation. An answer being written keeps its model. */
export function setChatModel(
  projectId: string,
  subject: ChatSubject,
  model: Model | null,
): Conversation {
  saveChatModel(projectId, subject, model);
  emit({ kind: 'model', projectId, subject, model });
  return copyConversation(chatEntry(projectId, subject).conversation);
}

/** The text a chat shows for a user message: the label of what was picked in its changes, if any, then the text. */
function shownText(text: string, changes: ChangesContext | null): string {
  return changes?.label ? `${changes.label}\n\n${text}` : text;
}

/** Sends a message to the agent of a plan, a task, the changes of a task, a milestone or the project and returns the conversation at once. The context of its changes goes to the agent with the text. The answer streams as chat events. Throws RunConflictError while a run is running on the task of a plan chat, since both use its session, or of a changes chat that may edit the worktree the run works in, and ChatBusyError while the agent answers. */
export function sendChatMessage(
  project: Project,
  subject: ChatSubject,
  text: string,
  changes: ChangesContext | null,
): Conversation {
  const sharesTask =
    subject.kind === 'plan' || (subject.kind === 'changes' && changes?.editable === true);
  if (sharesTask && isBusy(project.id, subject.id)) {
    throw new RunConflictError(subject.id);
  }

  function setup(asks: AskTools): Options {
    return chatSetup(project, subject, changes, asks);
  }
  return startAnswer(
    project,
    subject,
    shownText(text, changes),
    chatPrompt(subject, text, changes),
    setup,
  );
}

/** Sends the milestone chat a message that asks its agent to push the milestone branch and open its pull request, and returns the conversation at once. The agent can run commands in the project root and reach the user's MCP servers. Throws ChatBusyError while the agent answers. */
export function sendMilestonePrMessage(
  project: Project,
  milestoneId: string,
  branch: string,
  base: string,
): Conversation {
  const subject: ChatSubject = { kind: 'milestone', id: milestoneId };

  function setup(asks: AskTools): Options {
    const model = chatModel(project.id, subject);
    return milestonePrOptions(project.path, getChatSession(project.id, subject), model, asks);
  }
  const prompt = milestonePrPrompt({ milestoneId, branch, root: project.path, base });
  return startAnswer(project, subject, `Open the pull request of ${branch}`, prompt, setup);
}

/** Adds the user message `shown` and an empty answer to a conversation, then streams the agent's answer to `prompt`, with the options `setup` gives once the chat's model is pinned. Its request_folder and AskUserQuestion ask in this chat. Throws ChatBusyError while the agent answers. */
function startAnswer(
  project: Project,
  subject: ChatSubject,
  shown: string,
  prompt: string,
  setup: (asks: AskTools) => Options,
): Conversation {
  const entry = chatEntry(project.id, subject);
  const { conversation } = entry;
  if (conversation.answering) {
    throw new ChatBusyError(subject);
  }

  const { messages } = conversation;
  const question: ChatMessage = {
    id: messages.length,
    role: 'user',
    text: shown,
    error: null,
  };
  messages.push(question);
  saveChatMessage(project.id, subject, question);

  const answer: ChatMessage = { id: messages.length, role: 'assistant', text: '', error: null };
  messages.push(answer);

  conversation.answering = true;
  conversation.activity = null;
  const controller = new AbortController();
  entry.controller = controller;
  entry.sessionId = null;

  emit({ kind: 'message', projectId: project.id, subject, message: { ...question } });
  emit({ kind: 'message', projectId: project.id, subject, message: { ...answer } });

  pinChatModel(project.id, subject);
  // The end or the abort of the answer also cancels an ask waiting for the user.
  const asks = new AbortController();
  entry.asks = asks;
  function endAsks(): void {
    asks.abort();
  }
  controller.signal.addEventListener('abort', endAsks, { once: true });
  const tools = askTools(project.id, { kind: 'chat', subject }, asks.signal);
  const options = setup(tools);

  let stream: AsyncIterable<SDKMessage> | undefined;
  try {
    stream = query({
      prompt,
      options: { ...options, abortController: controller },
    });
  } catch (error) {
    endAnswer(entry, answer, error instanceof Error ? error.message : String(error));
  }

  const result = copyConversation(conversation);
  if (stream) {
    void consumeAnswer(entry, answer, stream);
  }
  return result;
}

/** Shows what the answering agent of a chat asks the user, or hides it (null). Its activity says it waits for the user. Does nothing once the answer ended. */
export function showChatAsk(projectId: string, subject: ChatSubject, ask: Ask | null): void {
  const entry = chatsByProject.get(projectId)?.get(subjectKey(subject));
  if (!entry || !entry.conversation.answering) {
    return;
  }

  const { conversation } = entry;
  conversation.ask = ask;
  emit({ kind: 'ask', projectId, subject, ask });

  conversation.activity = ask === null ? null : askSummary(ask);
  emit({ kind: 'activity', projectId, subject, activity: conversation.activity });
}

/** Empties a conversation and forgets its agent session, so its next message starts a fresh one. Its model stays. Throws ChatBusyError while the agent answers. */
export function clearChat(projectId: string, subject: ChatSubject): Conversation {
  const entry = chatEntry(projectId, subject);
  const { conversation } = entry;
  if (conversation.answering) {
    throw new ChatBusyError(subject);
  }

  deleteChat(projectId, subject);
  conversation.messages = [];
  entry.sessionId = null;

  emit({ kind: 'cleared', projectId, subject });
  return copyConversation(conversation);
}

/** Stops every answering agent of every project. The app calls it when it quits. */
export function stopAllChats(): void {
  for (const chats of chatsByProject.values()) {
    for (const entry of chats.values()) {
      entry.controller?.abort();
    }
  }
}

/** Stops and forgets the conversations of a removed project. */
export function forgetChats(projectId: string): void {
  for (const entry of chatsByProject.get(projectId)?.values() ?? []) {
    entry.controller?.abort();
  }
  chatsByProject.delete(projectId);
}

/** The first text field of a tool's input among `keys`, or null. */
function inputText(input: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = input[key];
    if (typeof value === 'string' && value.trim() !== '') {
      return value.trim();
    }
  }
  return null;
}

/** A short label of a tool call, such as "Read chat.ts" or "Bash: Run the tests". */
function toolActivity(name: string, input: Record<string, unknown>): string {
  const filePath = inputText(input, ['file_path', 'notebook_path']);
  if (filePath !== null) {
    return `${name} ${basename(filePath)}`;
  }

  const detail = inputText(input, ['description', 'pattern', 'query', 'url', 'command']);
  // An MCP tool is named mcp__server__tool: its last part reads best.
  const shortName = name.startsWith('mcp__') ? (name.split('__').at(-1) ?? name) : name;
  if (detail === null) {
    return shortName;
  }

  const firstLine = detail.split('\n')[0];
  const clipped = firstLine.length > 80 ? `${firstLine.slice(0, 80)}...` : firstLine;
  return `${shortName}: ${clipped}`;
}

/** The label of the last tool call of an assistant message, null when it calls no tool. */
function lastToolActivity(message: SDKAssistantMessage): string | null {
  let activity: string | null = null;
  for (const block of message.message.content) {
    if (block.type === 'tool_use') {
      activity = toolActivity(block.name, (block.input ?? {}) as Record<string, unknown>);
    }
  }
  return activity;
}

/** Reads the messages of one answer until its result. It never rejects. */
async function consumeAnswer(
  entry: ChatEntry,
  answer: ChatMessage,
  stream: AsyncIterable<SDKMessage>,
): Promise<void> {
  function append(text: string): void {
    const { projectId, subject } = entry.conversation;
    const offset = answer.text.length;
    answer.text += text;
    emit({ kind: 'delta', projectId, subject, messageId: answer.id, offset, text });
  }

  function setActivity(activity: string | null): void {
    const { conversation } = entry;
    if (conversation.activity === activity) {
      return;
    }
    conversation.activity = activity;
    const { projectId, subject } = conversation;
    emit({ kind: 'activity', projectId, subject, activity });
  }

  try {
    for await (const message of stream) {
      if ('session_id' in message && typeof message.session_id === 'string') {
        entry.sessionId = message.session_id;
      }

      // Only the text of the agent itself, not of its subagents.
      if (message.type === 'stream_event' && message.parent_tool_use_id === null) {
        const { event } = message;
        const startsNewText =
          event.type === 'content_block_start' &&
          event.content_block.type === 'text' &&
          answer.text !== '' &&
          !answer.text.endsWith('\n\n');

        if (event.type === 'content_block_start' && event.content_block.type !== 'tool_use') {
          setActivity(null);
        }

        if (startsNewText) {
          append('\n\n');
        } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          append(event.delta.text);
        }
      }

      // A tool call of the agent itself. Its subagents' calls stay under the label of the agent tool.
      if (message.type === 'assistant' && message.parent_tool_use_id === null) {
        const activity = lastToolActivity(message);
        if (activity !== null) {
          setActivity(activity);
        }
      }

      if (message.type === 'result') {
        let error: string | null = null;
        if (message.subtype !== 'success' || message.is_error) {
          const text = message.subtype === 'success' ? message.result : message.errors.join('\n');
          error = text || message.subtype;
        }
        endAnswer(entry, answer, error);
        return;
      }
    }
  } catch (error) {
    const aborted = entry.controller?.signal.aborted ?? false;
    endAnswer(
      entry,
      answer,
      aborted ? 'Stopped' : error instanceof Error ? error.message : String(error),
    );
    return;
  }

  endAnswer(entry, answer, 'The agent ended without a result');
}

/** Ends the answer of a conversation with its error text, null on success, and saves it. */
function endAnswer(entry: ChatEntry, answer: ChatMessage, error: string | null): void {
  const { conversation } = entry;
  const { projectId, subject } = conversation;

  answer.error = error;
  conversation.answering = false;
  conversation.activity = null;
  conversation.ask = null;
  // An ask the agent left waiting ends with the answer.
  entry.asks?.abort();
  entry.asks = null;
  entry.controller = null;

  // The project may have been removed while the agent answered: then nothing is saved.
  const forgotten = chatsByProject.get(projectId)?.get(subjectKey(subject)) !== entry;
  if (!forgotten) {
    saveChatMessage(projectId, subject, answer);
    saveSession(projectId, subject, entry.sessionId);
  }

  emit({ kind: 'end', projectId, subject, messageId: answer.id, error });
}

function saveSession(projectId: string, subject: ChatSubject, sessionId: string | null): void {
  if (sessionId === null) {
    return;
  }
  if (subject.kind === 'plan' && !hasOwnPlanSession(projectId, subject.id)) {
    saveTaskChatSession(projectId, subject.id, sessionId);
    return;
  }
  saveChatSession(projectId, subject, sessionId);
}

function emit(event: ChatEvent): void {
  notifyChatEvent(event);
}
