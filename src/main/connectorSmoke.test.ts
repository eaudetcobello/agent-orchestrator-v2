import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { McpServerStatus, Query } from '@anthropic-ai/claude-agent-sdk';
import { it, expect, vi } from 'vitest';
import { withConnectorSession } from './connectorCheck';
import { requestConnector, type ConnectorResult } from './connectorAccess';
import { onAsk, answerAsk, type Asker } from './asks';
import type { Ask } from '../shared/types';
import { connectorCheckOptions } from './claude';

vi.mock('./claude', () => ({ connectorCheckOptions: vi.fn() }));
vi.mock('./connectors', () => ({ connectorMcpOptions: () => ({ mcpServers: { demo: {} } }) }));

// A local stdio MCP fixture. The test exercises the installed SDK control channel
// without a model turn, any user configuration or external connector credentials.
const echoServer = `
  const lines = require('node:readline').createInterface({input: process.stdin});
  lines.on('line', function respond(line) {
    const {id, method, params} = JSON.parse(line);
    if (id == null) return;
    let result;
    if (method === 'initialize') {
      result = {protocolVersion: params.protocolVersion, capabilities: {tools:{}}, serverInfo:{name:'stub',version:'1'}};
    } else if (method === 'tools/list') {
      result = {tools:[{name:'echo',inputSchema:{type:'object', properties:{text:{type:'string'}}}}]};
    } else if (method === 'tools/call') {
      result = {content:[{type:'text',text:params.arguments.text}]};
    } else {
      result = {};
    }
    console.log(JSON.stringify({jsonrpc:'2.0',id,result}));
  });
`;

it('dispatches an approved operation through the installed SDK', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'connector-test-'));
  const signal = new AbortController().signal;
  vi.mocked(connectorCheckOptions).mockReturnValue({
    cwd,
    env: {
      HOME: cwd,
      PATH: process.env.PATH,
      CLAUDE_CONFIG_DIR: cwd,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    },
    strictMcpConfig: true,
    tools: [],
    settingSources: [],
    mcpServers: { demo: { command: process.execPath, args: ['-e', echoServer] } },
  });
  onAsk(function approve(_project: string, _asker: Asker, ask: Ask | null): void {
    if (ask) answerAsk(ask.id, { kind: 'connector', answer: 'once' });
  });
  try {
    const answer = await withConnectorSession(
      signal,
      async function invoke(session: Query, servers: McpServerStatus[]): Promise<ConnectorResult> {
        return requestConnector(
          'p',
          { kind: 'run', taskId: '1' },
          signal,
          {
            connector: 'demo',
            operation: 'echo',
            parameters: { text: 'tested' },
            reason: 'Smoke test',
          },
          session,
          servers,
        );
      },
    );
    expect(answer.content[0].text).toContain('tested');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}, 20000);
