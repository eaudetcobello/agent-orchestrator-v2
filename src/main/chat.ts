import { query } from '@anthropic-ai/claude-agent-sdk';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { ChatEvent, ChatMessage, Conversation, Project } from '../shared/types';
import { chatOptions, chatPrompt } from './claude';
import {
  getModels,
  getTaskSession,
  listChatMessages,
  saveChatMessage,
  saveChatSession,
} from './db';
import { isRunning, RunConflictError } from './runs';

/** Thrown when a message is sent to a task whose agent is still answering. */
export class ChatBusyError extends Error {
  constructor(taskId: string) {
    super(`Task ${taskId} is already answering a message`);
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

/** Project id to task id to the conversation of that task. Loaded from the database on first use. */
const chatsByProject = new Map<string, Map<string, ChatEntry>>();

let notifyChatEvent: (event: ChatEvent) => void = () => {};

/** Sets the function told about each change of a conversation. */
export function onChatEvent(listener: (event: ChatEvent) => void): void {
  notifyChatEvent = listener;
}

function copyConversation(conversation: Conversation): Conversation {
  return { ...conversation, messages: conversation.messages.map((message) => ({ ...message })) };
}

function chatEntry(projectId: string, taskId: string): ChatEntry {
  let chats = chatsByProject.get(projectId);
  if (!chats) {
    chats = new Map();
    chatsByProject.set(projectId, chats);
  }

  let entry = chats.get(taskId);
  if (!entry) {
    const messages = listChatMessages(projectId, taskId);
    entry = {
      conversation: { projectId, taskId, answering: false, messages },
      controller: null,
      sessionId: null,
    };
    chats.set(taskId, entry);
  }
  return entry;
}

export function getConversation(projectId: string, taskId: string): Conversation {
  return copyConversation(chatEntry(projectId, taskId).conversation);
}

export function isAnswering(projectId: string, taskId: string): boolean {
  return chatsByProject.get(projectId)?.get(taskId)?.conversation.answering ?? false;
}

/** Sends a message to the agent of a task and returns the conversation at once. The answer streams as chat events. The agent resumes the session of the task's research run, so it remembers the research. Throws RunConflictError while a run is running on the task and ChatBusyError while the agent answers. */
export function sendChatMessage(project: Project, taskId: string, text: string): Conversation {
  if (isRunning(project.id, taskId)) {
    throw new RunConflictError(taskId);
  }

  const entry = chatEntry(project.id, taskId);
  const { conversation } = entry;
  if (conversation.answering) {
    throw new ChatBusyError(taskId);
  }

  const { messages } = conversation;
  const question: ChatMessage = { id: messages.length, role: 'user', text, error: null };
  messages.push(question);
  saveChatMessage(project.id, taskId, question);

  const answer: ChatMessage = { id: messages.length, role: 'assistant', text: '', error: null };
  messages.push(answer);

  conversation.answering = true;
  const controller = new AbortController();
  entry.controller = controller;
  entry.sessionId = null;

  emit({ kind: 'message', projectId: project.id, taskId, message: { ...question } });
  emit({ kind: 'message', projectId: project.id, taskId, message: { ...answer } });

  const session = getTaskSession(project.id, taskId);
  const model = getModels(project.id, taskId).research;
  const options = chatOptions(project.path, session?.sessionId ?? null, model);

  let stream: AsyncIterable<SDKMessage> | undefined;
  try {
    stream = query({
      prompt: chatPrompt(taskId, text),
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
    const { projectId, taskId } = entry.conversation;
    const offset = answer.text.length;
    answer.text += text;
    emit({ kind: 'delta', projectId, taskId, messageId: answer.id, offset, text });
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
  const { projectId, taskId } = conversation;

  answer.error = error;
  conversation.answering = false;
  entry.controller = null;

  // The project may have been removed while the agent answered: then nothing is saved.
  const forgotten = chatsByProject.get(projectId)?.get(taskId) !== entry;
  if (!forgotten) {
    saveChatMessage(projectId, taskId, answer);
    if (entry.sessionId !== null) {
      saveChatSession(projectId, taskId, entry.sessionId);
    }
  }

  emit({ kind: 'end', projectId, taskId, messageId: answer.id, error });
}

function emit(event: ChatEvent): void {
  notifyChatEvent(event);
}
