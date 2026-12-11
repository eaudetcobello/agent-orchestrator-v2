import type { McpServerStatus } from '@anthropic-ai/claude-agent-sdk';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** What the mocked SDK session answers to each status poll, in order. The last answer repeats. */
let answers: Array<McpServerStatus[] | 'hang'> = [];
let mcpOptions: { mcpServers: Record<string, object>; strictMcpConfig: boolean };

vi.mock('@anthropic-ai/claude-agent-sdk', () => ({ query: fakeQuery }));
vi.mock('./claude', () => ({ connectorCheckOptions: () => ({}) }));
vi.mock('./connectors', () => ({ connectorMcpOptions: () => mcpOptions }));

function fakeQuery(): object {
  let poll = 0;
  function mcpServerStatus(): Promise<McpServerStatus[]> {
    const answer = answers[Math.min(poll, answers.length - 1)];
    poll += 1;
    if (answer === 'hang') {
      return new Promise<McpServerStatus[]>(() => {});
    }
    return Promise.resolve(answer);
  }
  return {
    mcpServerStatus,
    close(): void {},
  };
}

function server(name: string, status: McpServerStatus['status'], scope?: string): McpServerStatus {
  return { name, status, scope, tools: status === 'connected' ? [{ name: 'echo' }] : undefined };
}

/** A fresh module per test, so no report carries over from the test before. */
async function load(): Promise<typeof import('./connectorCheck')> {
  vi.resetModules();
  return import('./connectorCheck');
}

beforeEach(() => {
  mcpOptions = { mcpServers: { github: {}, linear: {} }, strictMcpConfig: true };
  answers = [[server('github', 'connected'), server('linear', 'needs-auth')]];
});

afterEach(() => {
  vi.useRealTimers();
});

it('gives two identical checks distinct completion times', async () => {
  const { checkConnectors } = await load();

  const first = await checkConnectors();
  const second = await checkConnectors();

  expect(second.statuses).toEqual(first.statuses);
  expect(Date.parse(second.checkedAt)).toBeGreaterThan(Date.parse(first.checkedAt));
  expect(second.counts.connected).toBe(1);
  expect(second.counts['needs-auth']).toBe(1);
});

it('drops the old success of a connector missing from the next answer', async () => {
  const { checkConnectors, getConnectorReport } = await load();
  await checkConnectors();

  answers = [[server('linear', 'needs-auth')]];
  const report = await checkConnectors();

  const github = report.statuses.find((status) => status.name === 'github');
  expect(github?.status).toBe('missing');
  expect(github?.action).toMatch(/claude mcp list/);
  expect(report.counts.connected).toBe(0);
  expect(getConnectorReport()?.statuses).toEqual(report.statuses);
});

it('gives a recovery action to every connector that did not connect', async () => {
  const { checkConnectors } = await load();
  mcpOptions = { mcpServers: { a: {}, b: {}, c: {} }, strictMcpConfig: false };
  answers = [
    [
      server('a', 'failed'),
      server('b', 'disabled'),
      server('c', 'connected'),
      server('Gmail', 'needs-auth', 'claudeai'),
    ],
  ];

  const report = await checkConnectors();

  const actions = Object.fromEntries(report.statuses.map((status) => [status.name, status.action]));
  expect(actions.a).toMatch(/claude mcp get/);
  expect(actions.b).toMatch(/\/mcp/);
  expect(actions.c).toBeNull();
  expect(actions.Gmail).toMatch(/claude\.ai/);
});

it('reports missing account connectors when claude.ai shows none', async () => {
  const { checkConnectors } = await load();
  mcpOptions = { mcpServers: {}, strictMcpConfig: false };
  answers = [[]];

  const report = await checkConnectors();

  expect(report.outcome).toBe('no-results');
  expect(report.nextStep).toMatch(/claude mcp list/);
  expect(report.statuses).toEqual([
    expect.objectContaining({
      name: 'claude.ai',
      status: 'missing',
      action: expect.stringMatching(/\/login/),
    }),
  ]);
});

it('completes a check with nothing turned on, without starting a session', async () => {
  const { checkConnectors } = await load();
  mcpOptions = { mcpServers: {}, strictMcpConfig: true };
  answers = ['hang'];

  const report = await checkConnectors();

  expect(report.outcome).toBe('none-enabled');
  expect(report.statuses).toEqual([]);
  expect(report.nextStep).toMatch(/Turn one on/);
});

it('times out a server still connecting and a session that never answers', async () => {
  vi.useFakeTimers();
  const { checkConnectors } = await load();

  answers = [[server('github', 'pending'), server('linear', 'connected')]];
  const pending = checkConnectors();
  await vi.advanceTimersByTimeAsync(31_000);
  const slow = await pending;
  expect(slow.statuses.map((status) => status.status)).toEqual(['timeout', 'connected']);
  expect(slow.counts.timeout).toBe(1);

  answers = ['hang'];
  const hung = checkConnectors();
  await vi.advanceTimersByTimeAsync(31_000);
  const report = await hung;
  expect(report.outcome).toBe('checked');
  expect(report.statuses.map((status) => status.status)).toEqual(['timeout', 'timeout']);
  expect(report.statuses[0].action).toMatch(/30 seconds/);
});

it('marks the last report stale after a configuration change, without checking again', async () => {
  const { checkConnectors, getConnectorReport } = await load();
  expect(getConnectorReport()).toBeNull();

  const report = await checkConnectors();
  expect(getConnectorReport()).toEqual({ ...report, stale: false });

  mcpOptions = { mcpServers: { github: {} }, strictMcpConfig: true };
  answers = ['hang'];
  expect(getConnectorReport()).toEqual({ ...report, stale: true });

  mcpOptions = { mcpServers: { github: {}, linear: {} }, strictMcpConfig: true };
  expect(getConnectorReport()?.stale).toBe(false);
});
