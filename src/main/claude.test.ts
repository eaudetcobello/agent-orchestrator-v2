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
import { FOLDER_SERVER, FOLDER_TOOL, folderServer } from './folders';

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

const folders = folderServer(
  'project-1',
  { kind: 'run', taskId: 'TASK-1' },
  new AbortController().signal,
);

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
  ['research run', () => researchOptions('/repo', null, folders)],
  ['work run', () => workOptions('/repo', '/repo/.worktrees/task-1', null, folders)],
  ['plan, task, changes and milestone chat', () => chatOptions('/repo', null, null, folders)],
  ['project chat', () => projectChatOptions('/repo', null, null, folders)],
  ['milestone PR chat', () => milestonePrOptions('/repo', null, null, folders)],
];

describe('the request_folder tool', () => {
  it.each(everyAgent)('is given to the %s, with the rule in its system prompt', (_name, build) => {
    const options = build();
    expect(options.mcpServers?.[FOLDER_SERVER]).toBe(folders);
    expect(appended(options)).toContain('request_folder');
  });

  it('is allowed in the dontAsk research runs and chats', () => {
    expect(researchOptions('/repo', null, folders).allowedTools).toContain(FOLDER_TOOL);
    expect(chatOptions('/repo', null, null, folders).allowedTools).toContain(FOLDER_TOOL);
  });

  it('leaves work runs on bypassPermissions', () => {
    expect(workOptions('/repo', '/repo/.worktrees/task-1', null, folders).permissionMode).toBe(
      'bypassPermissions',
    );
  });
});
