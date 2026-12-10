import { query } from '@anthropic-ai/claude-agent-sdk';
import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type {
  ChatAttachment,
  ChatEvent,
  ChatMessage,
  ChatSubject,
  Conversation,
  Project,
} from '../shared/types';
import { chatOptions, chatPrompt, projectChatOptions } from './claude';
import {
  getChatSession,
  getTaskSession,
  listChatMessages,
  saveChatMessage,
  saveTaskChatSession,
  saveChatSession,
} from './db';
import { getDefaultModel, taskChatModel } from './settings';
import { isBusy, RunConflictError } from './runs';

/** Thrown when a message is sent to a chat whose agent is still answering. */
export class ChatBusyError extends Error {
  constructor(subject: ChatSubject) {
    super(`${subjectName(subject)} is already answering a message`);
    this.name = 'ChatBusyError';
  }
}

type ChatEntry = {
  conversation: Conversation;
  /** Aborts the answer being written, null when the agent is idle. */
  controller: AbortController | null;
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

function copyConversation(conversation: Conversation): Conversation {
  return {
    ...conversation,
    subject: { ...conversation.subject },
    messages: conversation.messages.map((message) => ({ ...message })),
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
      conversation: { projectId, subject: { ...subject }, answering: false, messages },
      controller: null,
      sessionId: null,
    };
    chats.set(key, entry);
  }
  return entry;
}

export function getConversation(projectId: string, subject: ChatSubject): Conversation {
  return copyConversation(chatEntry(projectId, subject).conversation);
}

export function isAnswering(projectId: string, subject: ChatSubject): boolean {
  return chatsByProject.get(projectId)?.get(subjectKey(subject))?.conversation.answering ?? false;
}

/** The SDK options of a chat message. A plan chat resumes the session of the task's research run, so it remembers the research. A task chat and a changes chat resume their own session. These three use the task's research model, otherwise the default task chat model. A milestone chat resumes its own session with the default milestone chat model. These can read files and change tasks only. The project chat resumes its own session with the default project chat model, and can also edit files and run commands in the project root. */
function chatSetup(project: Project, subject: ChatSubject): Options {
  switch (subject.kind) {
    case 'plan': {
      const sessionId = getTaskSession(project.id, subject.id)?.sessionId ?? null;
      return chatOptions(project.path, sessionId, taskChatModel(project.id, subject.id));
    }
    case 'task':
    case 'changes': {
      const model = taskChatModel(project.id, subject.id);
      return chatOptions(project.path, getChatSession(project.id, subject), model);
    }
    case 'milestone': {
      const model = getDefaultModel('milestoneChat');
      return chatOptions(project.path, getChatSession(project.id, subject), model);
    }
    case 'project': {
      const model = getDefaultModel('projectChat');
      return projectChatOptions(project.path, getChatSession(project.id, subject), model);
    }
  }
}

/** The text a chat shows for a user message: the attachment's label, then the text. */
function shownText(text: string, attachment: ChatAttachment | null): string {
  return attachment ? `${attachment.label}\n\n${text}` : text;
}

/** Sends a message to the agent of a plan, a task, the changes of a task, a milestone or the project and returns the conversation at once. The attachment's context goes to the agent with the text. The answer streams as chat events. Throws RunConflictError while a run is running on the task of a plan chat, since both use its session, and ChatBusyError while the agent answers. */
export function sendChatMessage(
  project: Project,
  subject: ChatSubject,
  text: string,
  attachment: ChatAttachment | null,
): Conversation {
  if (subject.kind === 'plan' && isBusy(project.id, subject.id)) {
    throw new RunConflictError(subject.id);
  }

  const entry = chatEntry(project.id, subject);
  const { conversation } = entry;
  if (conversation.answering) {
    throw new ChatBusyError(subject);
  }

  const { messages } = conversation;
  const question: ChatMessage = {
    id: messages.length,
    role: 'user',
    text: shownText(text, attachment),
    error: null,
  };
  messages.push(question);
  saveChatMessage(project.id, subject, question);

  const answer: ChatMessage = { id: messages.length, role: 'assistant', text: '', error: null };
  messages.push(answer);

  conversation.answering = true;
  const controller = new AbortController();
  entry.controller = controller;
  entry.sessionId = null;

  emit({ kind: 'message', projectId: project.id, subject, message: { ...question } });
  emit({ kind: 'message', projectId: project.id, subject, message: { ...answer } });

  const options = chatSetup(project, subject);

  let stream: AsyncIterable<SDKMessage> | undefined;
  try {
    stream = query({
      prompt: chatPrompt(subject, text, attachment),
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

        if (startsNewText) {
          append('\n\n');
        } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          append(event.delta.text);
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
  if (subject.kind === 'plan') {
    saveTaskChatSession(projectId, subject.id, sessionId);
    return;
  }
  saveChatSession(projectId, subject, sessionId);
}

function emit(event: ChatEvent): void {
  notifyChatEvent(event);
}
