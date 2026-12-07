import { Options, query, SDKResultSuccess } from '@anthropic-ai/claude-agent-sdk';
import { getTask } from './backlog';
import type { BacklogTask, ChatResult, ResearchResult } from '../shared/types';
import { getTaskRecord, saveResearch } from './db';
import { basename, join } from 'node:path';
import { homedir } from 'node:os';
import { readFileSync } from 'node:fs';
import researchPromptRaw from './prompts/research.md?raw';
import chatPromptRaw from './prompts/chat.md?raw';

export const RESEARCH_TOOLS = ['Read', 'Glob', 'Grep'];
export const RESEARCH_MODEL = 'claude-haiku-5-5';

export const RESEARCH_BACKLOG_TOOLS = [
  'task_view',
  'task_list',
  'task_search',
  'task_edit',
  'document_list',
  'document_view',
  'document_search',
  'get_backlog_instructions',
].map((name) => `mcp__backlog__${name}`);

/** Loom, the shared memory and code index served by the local Docker install in ~/.loom. */
export const LOOM_MCP_URL = 'http://127.0.0.1:7777/mcp?toolset=coding';

const INSTRUCTION_FILES = ['AGENTS.md', 'CLAUDE.md'];

export function projectInstructions(dir: string): string {
  const user = join(homedir(), '.claude', 'CLAUDE.md');
  const paths = [user, ...INSTRUCTION_FILES.map((name) => join(dir, name))];
  const files = paths.flatMap((path) => {
    try {
      return [
        `# ${path === user ? '~/.claude/CLAUDE.md' : basename(path)}\n\n${readFileSync(path, 'utf8').trim()}`,
      ];
    } catch {
      return [];
    }
  });
  return files.length
    ? `The instruction files of the user and of this project follow. Obey them.\n\n${files.join('\n\n')}`
    : '';
}

/** The claude_code preset system prompt with the project instructions of dir appended, when it has any. */
export function agentSystemPrompt(dir: string): Options['systemPrompt'] {
  const append = projectInstructions(dir);
  return { type: 'preset', preset: 'claude_code', ...(append ? { append } : {}) };
}

/** The prompt of a plan run on a task, read from prompts/research.md. */
export function researchPrompt(taskId: string): string {
  return researchPromptRaw.replaceAll('{{taskId}}', taskId);
}

/** The prompt of a chat message: the current state of the task, then the user's text. */
export function chatPrompt(task: BacklogTask, text: string): string {
  const values: Record<string, string> = {
    taskId: task.id,
    title: task.title,
    description: task.description || '(none)',
    plan: task.implementationPlan || '(none)',
  };

  // One pass, so a placeholder inside the task text is never replaced.
  const context = chatPromptRaw.replace(
    /\{\{(\w+)\}\}/g,
    (match, key: string) => values[key] ?? match,
  );
  return `${context}\n\nUser message:\n${text}`;
}

export function researchOptions(
  root: string,
  model: string,
  abortController: AbortController,
): Options {
  return {
    tools: RESEARCH_TOOLS,
    cwd: root,
    allowedTools: [...RESEARCH_TOOLS, ...RESEARCH_BACKLOG_TOOLS, 'mcp__loom'],
    permissionMode: 'dontAsk',
    mcpServers: {
      backlog: { command: 'backlog', args: ['mcp', 'start', '--cwd', root] },
      loom: { type: 'http', url: LOOM_MCP_URL },
    },
    strictMcpConfig: true,
    settingSources: [],
    systemPrompt: agentSystemPrompt(root),
    env: { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
    model,
    abortController,
  };
}

export async function chatTask(
  projectPath: string,
  taskId: string,
  text: string,
  onMessage: (msg: unknown) => void,
  abortController: AbortController,
): Promise<ChatResult> {
  const taskRecord = getTaskRecord(taskId);
  if (taskRecord == null) {
    throw new Error('Research the task first.');
  }

  const task = await getTask(projectPath, taskId);

  const options = {
    ...researchOptions(projectPath, taskRecord.researchModel, abortController),
    resume: taskRecord.sessionId,
  };

  const result = await runAgent(chatPrompt(task, text), options, onMessage);

  return { text: result.result };
}

export async function researchTask(
  projectPath: string,
  taskId: string,
  onMessage: (msg: unknown) => void,
  abortController: AbortController,
): Promise<ResearchResult> {
  const result = await runAgent(
    researchPrompt(taskId),
    researchOptions(projectPath, RESEARCH_MODEL, abortController),
    onMessage,
  );
  saveResearch(taskId, result.session_id, RESEARCH_MODEL);
  return { summary: result.result };
}

export async function runAgent(
  prompt: string,
  options: Options,
  onMessage: (msg: unknown) => void,
): Promise<SDKResultSuccess> {
  for await (const msg of query({ prompt, options })) {
    onMessage(msg);

    if (msg.type !== 'result') {
      continue;
    }

    if (msg.subtype !== 'success') {
      throw new Error(msg.errors.join('\n') || msg.subtype);
    }

    return msg;
  }

  throw new Error('Agent ended without a plan.');
}
