import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import type {
  McpServerStatus,
  McpSdkServerConfigWithInstance,
  Query,
} from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import type { Asker } from './asks';
import { askUser } from './asks';
import { connectorMcpOptions } from './connectors';
import { withConnectorSession } from './connectorCheck';
import { listConnectorGrants, rememberConnector } from './db';

type Request = {
  connector: string;
  operation: string;
  parameters: Record<string, unknown>;
  reason: string;
};

export type ConnectorResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

function message(text: string, isError = false): ConnectorResult {
  return { content: [{ type: 'text', text }], isError };
}

function toolName(server: string, operation: string): string {
  return 'mcp__' + server.replace(/[^a-zA-Z0-9_-]/g, '_') + '__' + operation;
}

// This SDK exposes mcp_call on its control channel, outside the public Query type.
// Never fall back to an unrestricted model turn if this interface changes.
async function call(
  session: Query,
  server: string,
  operation: string,
  parameters: Record<string, unknown>,
): Promise<unknown> {
  if (!('request' in session) || typeof session.request !== 'function') {
    throw new Error('This Claude SDK cannot dispatch connector requests.');
  }
  const reply: unknown = await session.request({
    subtype: 'mcp_call',
    tool: toolName(server, operation),
    arguments: parameters,
  });
  const result = z
    .object({
      subtype: z.literal('success'),
      response: z.looseObject({ isError: z.boolean().optional() }),
    })
    .safeParse(reply);
  if (!result.success || result.data.response.isError) {
    throw new Error('Connector call failed. Check the result before retrying.');
  }
  return result.data.response;
}

function resolveServer(servers: McpServerStatus[], request: Request): McpServerStatus {
  const matches = servers.filter(
    (server) => toolName(server.name, '') === toolName(request.connector, ''),
  );
  const server = matches[0];
  if (
    matches.length !== 1 ||
    server.name !== request.connector ||
    server.status !== 'connected' ||
    !/^[a-zA-Z0-9_-]+$/.test(request.operation) ||
    !server.tools?.some((entry) => entry.name === request.operation) ||
    servers.some(
      (other) =>
        other !== server &&
        other.tools?.some(
          (entry) =>
            toolName(other.name, entry.name) === toolName(request.connector, request.operation),
        ),
    )
  ) {
    throw new Error('Connector or operation unavailable or ambiguous. Stop and check connections.');
  }
  return server;
}

// Only provider-specific, authenticated self lookups can establish identity.
// A server name, a Claude login and agent-supplied arguments cannot do so.
async function verifiedAccount(session: Query, server: McpServerStatus): Promise<string | null> {
  const config = server.config;
  if (
    !/^[A-Za-z0-9_-]+$/.test(server.name) ||
    server.name.includes('__') ||
    config?.type !== 'http' ||
    !/^https:\/\/api\.githubcopilot\.com\/mcp\/?$/.test(config.url) ||
    !server.tools?.some((entry) => entry.name === 'get_me')
  ) {
    return null;
  }
  try {
    const result = await call(session, server.name, 'get_me', {});
    const response = z
      .object({ content: z.array(z.object({ type: z.literal('text'), text: z.string() })) })
      .parse(result);
    const profile = z
      .object({ login: z.string().min(1), id: z.number().int().positive() })
      .parse(JSON.parse(response.content[0].text));
    return 'GitHub @' + profile.login + ' (#' + profile.id + ')';
  } catch {
    return null;
  }
}

export async function requestConnector(
  projectId: string,
  asker: Asker,
  signal: AbortSignal,
  request: Request,
  session: Query,
  servers: McpServerStatus[],
): Promise<ConnectorResult> {
  signal.throwIfAborted();
  const server = resolveServer(servers, request);
  if (!enabledServers(servers).includes(server)) {
    return message('Connector disabled. Check Settings.', true);
  }
  const { connector, operation, reason, parameters } = request;
  // Do not execute a requested identity lookup itself before consent.
  const account = operation === 'get_me' ? null : await verifiedAccount(session, server);
  signal.throwIfAborted();
  const remembered =
    account !== null &&
    listConnectorGrants(projectId).some(
      (grant) =>
        grant.connector === connector && grant.account === account && grant.operation === operation,
    );
  if (!remembered) {
    const answer = await askUser(
      {
        projectId,
        asker,
        body: {
          kind: 'connector',
          connector,
          account,
          operation,
          reason,
          parameters: JSON.stringify(parameters, null, 2),
        },
      },
      signal,
    );
    if (answer.kind !== 'connector' || (answer.answer !== 'once' && answer.answer !== 'project')) {
      return message('Access denied. Stop and explain what you needed.', true);
    }
    signal.throwIfAborted();
    const current = resolveServer(await session.mcpServerStatus(), request);
    if (
      !enabledServers([current]).includes(current) ||
      current.source !== server.source ||
      JSON.stringify(current.config) !== JSON.stringify(server.config) ||
      (operation !== 'get_me' && (await verifiedAccount(session, current)) !== account)
    ) {
      return message('Connector or account changed. Request access again.', true);
    }
    signal.throwIfAborted();
    if (answer.answer === 'project') {
      if (account === null) return message('Cannot remember an unverified account.', true);
      rememberConnector(projectId, { connector, account, operation });
    }
  }
  signal.throwIfAborted();
  const result = await call(session, connector, operation, parameters);
  return message(JSON.stringify(result));
}

// Only expose enabled user servers and the signed-in account, never unrelated SDK/plugin servers.
function enabledServers(servers: McpServerStatus[]): McpServerStatus[] {
  const options = connectorMcpOptions();
  return servers.filter(function enabled(server: McpServerStatus): boolean {
    if (server.scope === 'claudeai') return !options.strictMcpConfig;
    return server.scope === 'dynamic' && Object.hasOwn(options.mcpServers ?? {}, server.name);
  });
}

export function connectorServer(
  projectId: string,
  asker: Asker,
  signal: AbortSignal,
): McpSdkServerConfigWithInstance {
  async function list(): Promise<ConnectorResult> {
    return withConnectorSession(
      signal,
      async function describe(
        _session: Query,
        servers: McpServerStatus[],
      ): Promise<ConnectorResult> {
        const available = enabledServers(servers).map((server) => ({
          connector: server.name,
          status: server.status,
          operations: server.tools?.map((entry) => ({
            name: entry.name,
            description: entry.description,
          })),
        }));
        return message(JSON.stringify(available));
      },
    );
  }

  async function request(args: Request): Promise<ConnectorResult> {
    try {
      return await withConnectorSession(
        signal,
        async function dispatch(
          session: Query,
          servers: McpServerStatus[],
        ): Promise<ConnectorResult> {
          return requestConnector(projectId, asker, signal, args, session, servers);
        },
      );
    } catch (error) {
      return message(error instanceof Error ? error.message : 'Connector unavailable.', true);
    }
  }

  return createSdkMcpServer({
    name: 'connectors',
    alwaysLoad: true,
    timeout: 24 * 60 * 60 * 1000,
    tools: [
      tool(
        'list_connectors',
        'List available connector names and operations without calling them.',
        {},
        list,
      ),
      tool(
        'request_connector',
        'Request and execute one connector operation. Use exact names from list_connectors.',
        {
          connector: z.string().min(1),
          operation: z.string().min(1),
          parameters: z.record(z.string(), z.unknown()).describe('Arguments to the operation'),
          reason: z
            .string()
            .trim()
            .min(1)
            .describe('One sentence explaining why you need this operation'),
        },
        request,
      ),
    ],
  });
}
