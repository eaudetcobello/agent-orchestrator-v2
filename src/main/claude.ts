import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { ChatSubject, Model } from '../shared/types';
import type { ChangesContext } from './changes';
import { basename, join } from 'node:path';
import { homedir } from 'node:os';
import { readFileSync } from 'node:fs';
import { agentPath, backlogCommand, claudeBinary } from './binaries';
import { connectorMcpOptions } from './connectors';
import type { AskTools } from './askTools';
import { FOLDER_SERVER, FOLDER_TOOL } from './folders';
import { QUESTIONS_TOOL } from './questions';
import folderAccessPromptRaw from './prompts/folder-access.md?raw';
import researchPromptRaw from './prompts/research.md?raw';
import planChatPromptRaw from './prompts/plan-chat.md?raw';
import taskChatPromptRaw from './prompts/task-chat.md?raw';
import changesChatPromptRaw from './prompts/changes-chat.md?raw';
import milestoneChatPromptRaw from './prompts/milestone-chat.md?raw';
import milestonePrPromptRaw from './prompts/milestone-pr.md?raw';
import projectChatPromptRaw from './prompts/project-chat.md?raw';
import workPromptRaw from './prompts/work.md?raw';
import dailyRecapPromptRaw from './prompts/daily-recap.md?raw';
import slackImportPromptRaw from './prompts/slack-import.md?raw';

export const RESEARCH_TOOLS = ['Read', 'Glob', 'Grep'];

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

/** The backlog tools a chat may call on top of those of a research run, so it can create, archive and restore tasks and find milestones. */
export const CHAT_BACKLOG_TOOLS = [
  'task_create',
  'task_archive',
  'task_restore',
  'milestone_list',
].map((name) => `mcp__backlog__${name}`);

/** The read-only tools of the Slack connector of claude.ai, the only tools a Slack import may call. */
export const SLACK_READ_TOOLS = [
  'slack_read_thread',
  'slack_read_channel',
  'slack_read_file',
  'slack_read_canvas',
  'slack_read_user_profile',
  'slack_search_public_and_private',
  'slack_search_channels',
].map((name) => `mcp__claude_ai_Slack__${name}`);

/** Loom, the shared memory and code index served by the local Docker install in ~/.loom. */
export const LOOM_MCP_URL = 'http://127.0.0.1:7777/mcp?toolset=coding';

/** Longest step text kept on a run. */
export const STEP_MAX = 200;

/** The tool input fields that describe a tool call, in the order they are tried. */
const STEP_INPUTS = ['file_path', 'path', 'pattern', 'command', 'description'];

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

/** The claude_code preset system prompt with the rule for folders outside the project, then the project instructions of dir when it has any. */
export function agentSystemPrompt(dir: string): Options['systemPrompt'] {
  const append = [folderAccessPromptRaw.trim(), projectInstructions(dir)]
    .filter((part) => part !== '')
    .join('\n\n');
  return { type: 'preset', preset: 'claude_code', append };
}

/** Replaces each {{name}} of a template in one pass, so a placeholder inside a value is never replaced. */
function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => values[key] ?? match);
}

/** The prompt of a research run on a task, read from prompts/research.md. */
export function researchPrompt(taskId: string): string {
  return fillTemplate(researchPromptRaw, { taskId });
}

/** The instructions of a chat about a subject, read from its file in prompts/. */
function chatContext(subject: ChatSubject): string {
  switch (subject.kind) {
    case 'plan':
      return fillTemplate(planChatPromptRaw, { taskId: subject.id });
    case 'task':
      return fillTemplate(taskChatPromptRaw, { taskId: subject.id });
    case 'changes':
      return fillTemplate(changesChatPromptRaw, { taskId: subject.id });
    case 'milestone':
      return fillTemplate(milestoneChatPromptRaw, { milestoneId: subject.id });
    case 'project':
      return projectChatPromptRaw;
  }
}

/** The prompt of a chat message: how to handle its subject, the context of its changes when it has one, then the user's text. */
export function chatPrompt(
  subject: ChatSubject,
  text: string,
  changes: ChangesContext | null,
): string {
  const attached = changes ? `${changes.context}\n\n` : '';
  return `${chatContext(subject)}\n\n${attached}User message:\n${text}`;
}

/** The prompt that opens the pull request of a milestone branch, read from prompts/milestone-pr.md and filled with the milestone, its branch, the project root and the branch the root has checked out. */
export function milestonePrPrompt(values: {
  milestoneId: string;
  branch: string;
  root: string;
  base: string;
}): string {
  return fillTemplate(milestonePrPromptRaw, values);
}

/** The prompt of a work run, read from prompts/work.md and filled with the task, its branch, its worktree and the project root. */
export function workPrompt(values: {
  taskId: string;
  branch: string;
  worktree: string;
  root: string;
}): string {
  return fillTemplate(workPromptRaw, values);
}

/** The prompt of a daily recap, read from prompts/daily-recap.md and filled with the project, the period start, the tasks and the work log. */
export function dailyRecapPrompt(values: {
  projectName: string;
  from: string;
  tasks: string;
  entries: string;
}): string {
  return fillTemplate(dailyRecapPromptRaw, values);
}

/** The prompt of a Slack import, read from prompts/slack-import.md and filled with the thread link. */
export function slackImportPrompt(threadUrl: string): string {
  return fillTemplate(slackImportPromptRaw, { threadUrl });
}

/** The SDK option that runs the Claude binary the app ships. The SDK resolves it inside app.asar, where it cannot be spawned. */
function claudeExecutable(): Pick<Options, 'pathToClaudeCodeExecutable'> {
  const binary = claudeBinary();

  if (!binary) {
    return {};
  }

  return { pathToClaudeCodeExecutable: binary };
}

/** The backlog MCP server of a project, started by the Backlog.md binary the app ships. */
function backlogServer(root: string): NonNullable<Options['mcpServers']>[string] {
  return { command: backlogCommand(), args: ['mcp', 'start', '--cwd', root] };
}

/** External connector calls go through the approval server even in bypassPermissions mode. */
function taskConnectionOptions(
  root: string,
  asks: AskTools,
): Pick<Options, 'mcpServers' | 'strictMcpConfig' | 'settingSources'> {
  const mcpServers = {
    backlog: backlogServer(root),
    loom: { type: 'http', url: LOOM_MCP_URL },
    [FOLDER_SERVER]: asks.folders,
    connectors: asks.connectors,
  } satisfies NonNullable<Options['mcpServers']>;

  return { mcpServers, strictMcpConfig: true, settingSources: [] };
}

/** The SDK options of a research run in the project at root: read and search tools, the backlog, Loom, folder and connector requests, and AskUserQuestion. Read, Glob and Grep reach any path, so request_folder is a rule of the prompt, not a permission. The default permission mode sends AskUserQuestion to `asks.canUseTool`, which denies every other call that is not allowed (dontAsk would deny AskUserQuestion). A null model leaves the Claude Code default. */
export function researchOptions(root: string, model: Model | null, asks: AskTools): Options {
  return {
    tools: [...RESEARCH_TOOLS, QUESTIONS_TOOL],
    cwd: root,
    allowedTools: [
      ...RESEARCH_TOOLS,
      ...RESEARCH_BACKLOG_TOOLS,
      'mcp__loom',
      FOLDER_TOOL,
      'mcp__connectors',
    ],
    permissionMode: 'default',
    canUseTool: asks.canUseTool,
    ...taskConnectionOptions(root, asks),
    systemPrompt: agentSystemPrompt(root),
    env: { ...process.env, PATH: agentPath(), CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
    ...claudeExecutable(),
    ...(model ? { model } : {}),
  };
}

/** The SDK options of one chat message: the tools of a research run plus CHAT_BACKLOG_TOOLS, streamed text, and the session to resume. */
export function chatOptions(
  root: string,
  sessionId: string | null,
  model: Model | null,
  asks: AskTools,
): Options {
  const options = researchOptions(root, model, asks);
  return {
    ...options,
    allowedTools: [...(options.allowedTools ?? []), ...CHAT_BACKLOG_TOOLS],
    includePartialMessages: true,
    ...(sessionId ? { resume: sessionId } : {}),
  };
}

/** The SDK options of one message of the project chat: every tool, shell commands included, with no permission prompts in the project root, streamed text, and the session to resume. A null model leaves the Claude Code default. */
export function projectChatOptions(
  root: string,
  sessionId: string | null,
  model: Model | null,
  asks: AskTools,
): Options {
  return {
    cwd: root,
    tools: { type: 'preset', preset: 'claude_code' },
    permissionMode: 'bypassPermissions',
    allowDangerouslySkipPermissions: true,
    // AskUserQuestion reaches canUseTool even under bypassPermissions.
    canUseTool: asks.canUseTool,
    ...taskConnectionOptions(root, asks),
    systemPrompt: agentSystemPrompt(root),
    env: { ...process.env, PATH: agentPath(), CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
    ...claudeExecutable(),
    includePartialMessages: true,
    ...(sessionId ? { resume: sessionId } : {}),
    ...(model ? { model } : {}),
  };
}

/** The SDK options of the milestone chat message that opens the milestone's pull request: the options of a project chat message plus the connectors turned on in the settings. `settingSources: []` keeps the SDK from loading the user MCP servers, so they are passed explicitly. */
export function milestonePrOptions(
  root: string,
  sessionId: string | null,
  model: Model | null,
  asks: AskTools,
): Options {
  const options = projectChatOptions(root, sessionId, model, asks);
  const connectors = connectorMcpOptions();
  return {
    ...options,
    mcpServers: { ...connectors.mcpServers, ...options.mcpServers },
    strictMcpConfig: connectors.strictMcpConfig,
  };
}

/** The SDK options of a connection check of the connectors turned on: no tool and no instruction file, in the home folder. */
export function connectorCheckOptions(): Options {
  return {
    cwd: homedir(),
    tools: [],
    ...connectorMcpOptions(),
    settingSources: [],
    env: { ...process.env, PATH: agentPath(), CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
    ...claudeExecutable(),
  };
}

/** The SDK options of a daily recap with the model: one answer from the prompt alone, with no tool, no MCP server and no instruction file. */
export function recapOptions(root: string, model: Model): Options {
  return {
    cwd: root,
    tools: [],
    mcpServers: {},
    strictMcpConfig: true,
    settingSources: [],
    maxTurns: 1,
    model,
    env: { ...process.env, PATH: agentPath(), CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
    ...claudeExecutable(),
  };
}

/**
 * The SDK options of a Slack import: no built-in tool, only the read tools of the claude.ai Slack connector, and an answer that fits `schema`.
 * The MCP config stays non-strict so the claude.ai connectors of the signed-in account load.
 */
export function slackImportOptions(cwd: string, model: Model | null, schema: object): Options {
  return {
    cwd,
    tools: [],
    allowedTools: SLACK_READ_TOOLS,
    permissionMode: 'dontAsk',
    mcpServers: {},
    settingSources: [],
    outputFormat: { type: 'json_schema', schema: schema as Record<string, unknown> },
    env: { ...process.env, PATH: agentPath(), CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
    ...claudeExecutable(),
    ...(model ? { model } : {}),
  };
}

/** The SDK options of a work run: every tool with no permission prompts in the worktree, and backlog edits sent to the project root through BACKLOG_CWD and the backlog MCP server. */
export function workOptions(
  root: string,
  worktree: string,
  model: Model | null,
  asks: AskTools,
): Options {
  return {
    cwd: worktree,
    tools: { type: 'preset', preset: 'claude_code' },
    permissionMode: 'bypassPermissions',
    allowDangerouslySkipPermissions: true,
    // AskUserQuestion reaches canUseTool even under bypassPermissions.
    canUseTool: asks.canUseTool,
    ...taskConnectionOptions(root, asks),
    systemPrompt: agentSystemPrompt(worktree),
    env: {
      ...process.env,
      PATH: agentPath(),
      BACKLOG_CWD: root,
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    },
    ...claudeExecutable(),
    ...(model ? { model } : {}),
  };
}

/** The step an SDK message shows on the task node: its last text or tool call, or null when it carries none. */
export function stepOf(message: SDKMessage): string | null {
  if (message.type !== 'assistant') {
    return null;
  }

  for (const block of message.message.content.toReversed()) {
    if (block.type === 'text' && block.text.trim() !== '') {
      return block.text.trim().slice(0, STEP_MAX);
    }

    if (block.type === 'tool_use') {
      const input = (block.input ?? {}) as Record<string, unknown>;
      const detail = STEP_INPUTS.map((key) => input[key]).find(
        (value) => typeof value === 'string',
      );
      const step = typeof detail === 'string' ? `${block.name} ${shortPath(detail)}` : block.name;
      return step.slice(0, STEP_MAX);
    }
  }
  return null;
}

/** The file name of an absolute path, so the step stays readable on a narrow node. Other text is kept. */
function shortPath(value: string): string {
  return value.startsWith('/') ? basename(value) : value;
}
