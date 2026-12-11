import { query } from '@anthropic-ai/claude-agent-sdk';
import type { McpServerStatus, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { ConnectorStatus } from '../shared/types';
import { connectorCheckOptions } from './claude';

/** How long a check waits for the servers that are still connecting. */
const CHECK_TIMEOUT_MS = 30_000;

const POLL_MS = 500;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toStatus(server: McpServerStatus): ConnectorStatus {
  return {
    name: server.name,
    scope: server.scope ?? null,
    status: server.status,
    tools: server.tools?.length ?? 0,
    error: server.error ?? null,
  };
}

/** Starts a Claude Code session with the connectors turned on, without sending it a message, and resolves with how each MCP server connected. Servers still connecting after CHECK_TIMEOUT_MS stay `pending`. */
export async function checkConnectors(): Promise<ConnectorStatus[]> {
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
  try {
    const deadline = Date.now() + CHECK_TIMEOUT_MS;
    let servers = await session.mcpServerStatus();
    while (servers.some((server) => server.status === 'pending') && Date.now() < deadline) {
      await wait(POLL_MS);
      servers = await session.mcpServerStatus();
    }
    return servers.map(toStatus);
  } finally {
    finish();
    session.close();
  }
}
