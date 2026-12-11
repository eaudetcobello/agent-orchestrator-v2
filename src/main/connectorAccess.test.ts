import type { McpServerStatus, Query } from '@anthropic-ai/claude-agent-sdk';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import type { Ask, ConnectorChoice } from '../shared/types';
import { answerAsk, onAsk, type Asker } from './asks';
import { requestConnector } from './connectorAccess';
import { deleteProject, listConnectorGrants, open, revokeConnector } from './db';

let enabled: boolean;
vi.mock('./connectors', () => ({
  connectorMcpOptions: () => ({ mcpServers: enabled ? { github: {} } : {} }),
}));

let database: DatabaseSync;
let controller: AbortController;
let account: number;
let choice: ConnectorChoice;
let prompts: Ask[];
let calls: string[];
let server: McpServerStatus;

beforeEach(() => {
  enabled = true;
  database = open(':memory:');
  controller = new AbortController();
  account = 1;
  choice = 'project';
  prompts = [];
  calls = [];
  server = {
    name: 'github',
    scope: 'dynamic',
    status: 'connected',
    config: { type: 'http', url: 'https://api.githubcopilot.com/mcp/' },
    tools: [{ name: 'get_me' }, { name: 'read_issue' }, { name: 'edit_issue' }],
  };
  onAsk(function answer(_project: string, _asker: Asker, ask: Ask | null): void {
    if (!ask) return;
    prompts.push(ask);
    answerAsk(ask.id, { kind: 'connector', answer: choice });
  });
});

afterEach(() => {
  controller.abort();
  database.close();
});

const session = {
  async mcpServerStatus(): Promise<McpServerStatus[]> {
    return [server];
  },
  async request(input: { tool: string }): Promise<unknown> {
    const identity = input.tool === 'mcp__github__get_me';
    if (!identity) calls.push(input.tool);
    const text = identity ? JSON.stringify({ login: 'alice', id: account }) : 'ok';
    return { subtype: 'success', response: { content: [{ type: 'text', text }] } };
  },
} as unknown as Query;

function run(
  projectId = 'p',
  taskId = '1',
  operation = 'read_issue',
): ReturnType<typeof requestConnector> {
  return requestConnector(
    projectId,
    { kind: 'run', taskId },
    controller.signal,
    { connector: 'github', operation, parameters: { number: 2 }, reason: 'Check issue' },
    session,
    [server],
  );
}

it('reuses one grant across tasks and isolates project, operation and account', async () => {
  await run();
  await run('p', '2');
  expect(prompts).toHaveLength(1);
  choice = 'deny';
  await run('q');
  await run('p', '1', 'edit_issue');
  account = 2;
  await run();
  expect(prompts).toHaveLength(4);
  expect(calls).toEqual(['mcp__github__read_issue', 'mcp__github__read_issue']);
  expect(listConnectorGrants('p')).toHaveLength(1);
  expect(listConnectorGrants('q')).toEqual([]);
});

it('revokes access immediately and clears grants on project deletion', async () => {
  await run();
  revokeConnector('p', listConnectorGrants('p')[0]);
  await run();
  expect(prompts).toHaveLength(2);
  deleteProject('p');
  expect(listConnectorGrants('p')).toEqual([]);
});

it('asks every time without verified identity and refuses forged persistence', async () => {
  server.config = { type: 'http', url: 'https://example.com/' };
  choice = 'once';
  await run();
  await run();
  choice = 'project';
  expect((await run()).isError).toBe(true);
  expect(prompts).toHaveLength(3);
  expect(prompts[0]).toMatchObject({ account: null });
  expect(calls).toHaveLength(2);
  expect(listConnectorGrants('p')).toEqual([]);
});

it('rejects an account change during approval', async () => {
  onAsk(function switchAccount(_project: string, _asker: Asker, ask: Ask | null): void {
    if (!ask) return;
    account++;
    answerAsk(ask.id, { kind: 'connector', answer: 'project' });
  });
  expect((await run()).isError).toBe(true);
  expect(calls).toEqual([]);
  expect(listConnectorGrants('p')).toEqual([]);
});

it('stopping a pending request prevents dispatch', async () => {
  onAsk(() => controller.abort());
  await expect(run()).rejects.toThrow('cancelled');
  expect(calls).toEqual([]);
});

it('fails closed on unsupported SDKs and unknown operations', async () => {
  await expect(run('p', '1', 'unknown')).rejects.toThrow('unavailable');
  server.config = undefined;
  choice = 'once';
  await expect(
    requestConnector(
      'p',
      { kind: 'run', taskId: '1' },
      controller.signal,
      { connector: 'github', operation: 'read_issue', parameters: {}, reason: 'Check' },
      { mcpServerStatus: session.mcpServerStatus } as Query,
      [server],
    ),
  ).rejects.toThrow('cannot dispatch');
});

it('checks connector settings again after approval', async () => {
  onAsk(function disable(_project: string, _asker: Asker, ask: Ask | null): void {
    if (!ask) return;
    enabled = false;
    answerAsk(ask.id, { kind: 'connector', answer: 'project' });
  });
  expect((await run()).isError).toBe(true);
  expect(calls).toEqual([]);
  expect(listConnectorGrants('p')).toEqual([]);
});
