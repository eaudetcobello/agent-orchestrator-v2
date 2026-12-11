import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  chatOptions,
  milestonePrOptions,
  projectChatOptions,
  researchOptions,
  workOptions,
} from './claude';
import { open } from './db';
import { askTools } from './askTools';
import { FOLDER_SERVER, FOLDER_TOOL } from './folders';
import { QUESTIONS_TOOL } from './questions';

// The milestone PR options read the connector settings from the database.
let folder: string;
let database: DatabaseSync;

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'claude-options-'));
  database = open(join(folder, 'app.db'));
});

afterAll(() => {
  database.close();
  rmSync(folder, { recursive: true, force: true });
});

const asks = askTools('project-1', { kind: 'run', taskId: 'TASK-1' }, new AbortController().signal);

/** The text the options append to the system prompt. */
function appended(options: Options): string {
  const prompt = options.systemPrompt;
  if (typeof prompt === 'object' && prompt !== null && 'append' in prompt) {
    return String(prompt.append);
  }
  return '';
}

/** The options of each kind of agent that works on a project. */
const everyAgent: [string, () => Options][] = [
  ['research run', () => researchOptions('/repo', null, asks)],
  ['work run', () => workOptions('/repo', '/repo/.worktrees/task-1', null, asks)],
  ['plan, task, changes and milestone chat', () => chatOptions('/repo', null, null, asks)],
  ['project chat', () => projectChatOptions('/repo', null, null, asks)],
  ['milestone PR chat', () => milestonePrOptions('/repo', null, null, asks)],
];

describe('project connector requests', () => {
  it('keeps external servers behind the approval tool in ordinary chats and runs', () => {
    for (const options of [
      researchOptions('/repo', null, asks),
      chatOptions('/repo', null, null, asks),
      projectChatOptions('/repo', null, null, asks),
      workOptions('/repo', '/work', null, asks),
    ]) {
      expect(options.mcpServers?.connectors).toBe(asks.connectors);
      expect(Object.keys(options.mcpServers ?? {}).sort()).toEqual([
        'backlog',
        'connectors',
        'folders',
        'loom',
      ]);
      expect(options.strictMcpConfig).toBe(true);
      expect(options.settingSources).toEqual([]);
    }
  });
});

describe('the request_folder tool', () => {
  it.each(everyAgent)('is given to the %s, with the rule in its system prompt', (_name, build) => {
    const options = build();
    expect(options.mcpServers?.[FOLDER_SERVER]).toBe(asks.folders);
    expect(appended(options)).toContain('request_folder');
  });

  it('is allowed in the research runs and read-only chats', () => {
    expect(researchOptions('/repo', null, asks).allowedTools).toContain(FOLDER_TOOL);
    expect(chatOptions('/repo', null, null, asks).allowedTools).toContain(FOLDER_TOOL);
  });

  it('leaves work runs on bypassPermissions', () => {
    expect(workOptions('/repo', '/repo/.worktrees/task-1', null, asks).permissionMode).toBe(
      'bypassPermissions',
    );
  });
});

describe('AskUserQuestion', () => {
  it.each(everyAgent)('reaches the canUseTool of the ask tools in the %s', (_name, build) => {
    const options = build();
    expect(options.canUseTool).toBe(asks.canUseTool);
    expect(options.permissionMode).not.toBe('dontAsk');
  });

  it('is a tool of the research runs and read-only chats', () => {
    expect(researchOptions('/repo', null, asks).tools).toContain(QUESTIONS_TOOL);
    expect(chatOptions('/repo', null, null, asks).tools).toContain(QUESTIONS_TOOL);
  });
});
