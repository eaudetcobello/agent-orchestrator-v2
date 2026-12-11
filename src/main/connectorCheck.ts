import { query } from '@anthropic-ai/claude-agent-sdk';
import type { McpServerStatus, Query, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { CLAUDE_AI_CONNECTORS } from '../shared/types';
import type { ConnectorReport, ConnectorStatus } from '../shared/types';
import { connectorCheckOptions } from './claude';
import { connectorMcpOptions } from './connectors';

/** How long a check waits for the servers that are still connecting. */
const CHECK_TIMEOUT_MS = 30_000;

const POLL_MS = 500;

const CLAUDE_AI_SCOPE = 'claudeai';

/** The connectors a check asks for: the user servers turned on, and whether the claude.ai account connectors are on. */
type Requested = {
  servers: string[];
  claudeAi: boolean;
};

/** The last report and the configuration it checked, to tell when it goes stale. */
let latest: { report: ConnectorReport; fingerprint: string } | null = null;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The MCP status of the session, or null when the deadline passes first, so a stuck session cannot hold the check. */
async function statusBefore(session: Query, deadline: number): Promise<McpServerStatus[] | null> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) {
    return null;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), remaining);
  });
  try {
    return await Promise.race([session.mcpServerStatus(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function requestedConnectors(): Requested {
  const options = connectorMcpOptions();
  return {
    servers: Object.keys(options.mcpServers ?? {}),
    claudeAi: options.strictMcpConfig !== true,
  };
}

/** Changes whenever a connector is turned on or off or a server's configuration changes. */
function configFingerprint(): string {
  return JSON.stringify(connectorMcpOptions());
}

function recoveryAction(status: ConnectorStatus['status'], scope: string | null): string | null {
  const account = scope === CLAUDE_AI_SCOPE;
  switch (status) {
    case 'connected':
    case 'pending':
      return null;
    case 'needs-auth':
      return account
        ? 'Sign in to this connector at claude.ai, Settings > Connectors.'
        : 'Sign in with /mcp in Claude Code, then check again.';
    case 'failed':
      return account
        ? 'Reconnect this connector at claude.ai, Settings > Connectors, then check again.'
        : 'Check the server command or URL with claude mcp get, then check again.';
    case 'disabled':
      return 'Claude Code has this server turned off. Turn it on with /mcp, then check again.';
    case 'timeout':
      return `No answer within ${CHECK_TIMEOUT_MS / 1000} seconds. Make sure the server can start, then check again.`;
    case 'missing':
      return account
        ? 'No account connectors found. Sign in with /login in Claude Code, or add connectors at claude.ai.'
        : 'Claude Code did not load this server. Run claude mcp list to see why.';
  }
}

function withAction(status: Omit<ConnectorStatus, 'action'>): ConnectorStatus {
  return { ...status, action: recoveryAction(status.status, status.scope) };
}

/** A server the SDK answered for. One still pending here never connected before the deadline. */
function answeredStatus(server: McpServerStatus): ConnectorStatus {
  return withAction({
    name: server.name,
    scope: server.scope ?? null,
    status: server.status === 'pending' ? 'timeout' : server.status,
    tools: server.tools?.length ?? 0,
    error: server.error ?? null,
  });
}

/** A connector turned on that the SDK never reported. */
function unansweredStatus(name: string, scope: string | null, timedOut: boolean): ConnectorStatus {
  return withAction({
    name,
    scope,
    status: timedOut ? 'timeout' : 'missing',
    tools: 0,
    error: null,
  });
}

function countStatuses(statuses: ConnectorStatus[]): ConnectorReport['counts'] {
  const counts: ConnectorReport['counts'] = {
    connected: 0,
    'needs-auth': 0,
    failed: 0,
    pending: 0,
    disabled: 0,
    missing: 0,
    timeout: 0,
  };
  for (const status of statuses) {
    counts[status.status] += 1;
  }
  return counts;
}

/** Compares what the check asked for with what the SDK answered. Every connector turned on gets a row, and the claude.ai connectors get one when the account shows none. */
function buildReport(
  requested: Requested,
  servers: McpServerStatus[],
  timedOut: boolean,
  checkedAt: string,
): ConnectorReport {
  if (requested.servers.length === 0 && !requested.claudeAi) {
    return {
      checkedAt,
      outcome: 'none-enabled',
      statuses: [],
      counts: countStatuses([]),
      nextStep: 'No connector is turned on. Turn one on above, or add one with claude mcp add.',
      stale: false,
    };
  }

  const statuses: ConnectorStatus[] = [];
  for (const name of requested.servers) {
    const server = servers.find(
      (candidate) => candidate.name === name && candidate.scope !== CLAUDE_AI_SCOPE,
    );
    statuses.push(server ? answeredStatus(server) : unansweredStatus(name, null, timedOut));
  }

  const accountServers = servers.filter((server) => server.scope === CLAUDE_AI_SCOPE);
  if (requested.claudeAi) {
    statuses.push(...accountServers.map(answeredStatus));
    if (accountServers.length === 0) {
      statuses.push(unansweredStatus(CLAUDE_AI_CONNECTORS, CLAUDE_AI_SCOPE, timedOut));
    }
  }

  const noResults = servers.length === 0 && !timedOut;
  return {
    checkedAt,
    outcome: noResults ? 'no-results' : 'checked',
    statuses,
    counts: countStatuses(statuses),
    nextStep: noResults
      ? 'The check found no connectors. Run claude mcp list in a terminal to see what Claude Code loads.'
      : null,
    stale: false,
  };
}

/** A completion time later than the last report's, so two checks in the same millisecond still differ. */
function nextCheckedAt(): string {
  const previous = latest === null ? 0 : Date.parse(latest.report.checkedAt);
  return new Date(Math.max(Date.now(), previous + 1)).toISOString();
}

/** Connects to the connectors turned on without a model turn, and keeps the report as the latest one. */
export async function checkConnectors(): Promise<ConnectorReport> {
  const fingerprint = configFingerprint();
  const requested = requestedConnectors();

  let report: ConnectorReport;
  if (requested.servers.length === 0 && !requested.claudeAi) {
    report = buildReport(requested, [], false, nextCheckedAt());
  } else {
    report = await withConnectorSession(
      undefined,
      async function compare(
        _session: Query,
        servers: McpServerStatus[],
        timedOut: boolean,
      ): Promise<ConnectorReport> {
        return buildReport(requested, servers, timedOut, nextCheckedAt());
      },
    );
  }

  latest = { report, fingerprint };
  return report;
}

/** The last report, marked stale when the configuration changed since. Null before the first check. */
export function getConnectorReport(): ConnectorReport | null {
  if (latest === null) {
    return null;
  }
  return { ...latest.report, stale: configFingerprint() !== latest.fingerprint };
}

/** No model turn. The same session discovers and dispatches the selected operation. `timedOut` is true when a server was still connecting at the deadline, or the session never answered. */
export async function withConnectorSession<T>(
  signal: AbortSignal | undefined,
  use: (session: Query, servers: McpServerStatus[], timedOut: boolean) => Promise<T>,
): Promise<T> {
  signal?.throwIfAborted();
  let finish: () => void = () => {};
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });

  // The session needs a prompt stream to start; this one sends nothing and ends with the check, so no model turn runs.
  // oxlint-disable-next-line require-yield
  async function* noMessages(): AsyncGenerator<SDKUserMessage> {
    await finished;
  }

  const session = query({ prompt: noMessages(), options: connectorCheckOptions() });
  function close(): void {
    finish();
    session.close();
  }
  signal?.addEventListener('abort', close, { once: true });
  try {
    const deadline = Date.now() + CHECK_TIMEOUT_MS;
    let servers: McpServerStatus[] = [];
    let timedOut = false;

    let answer = await statusBefore(session, deadline);
    while (answer !== null) {
      servers = answer;
      if (!servers.some((server) => server.status === 'pending')) {
        break;
      }
      await wait(POLL_MS);
      answer = await statusBefore(session, deadline);
    }
    if (answer === null) {
      timedOut = true;
    }

    signal?.throwIfAborted();
    return await use(session, servers, timedOut);
  } finally {
    signal?.removeEventListener('abort', close);
    if (!signal?.aborted) close();
  }
}
