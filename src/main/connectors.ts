import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { CLAUDE_AI_CONNECTORS } from '../shared/types';
import type { Connector } from '../shared/types';
import { getSetting, setSetting } from './db';

type McpServers = NonNullable<Options['mcpServers']>;

/** The settings key of the JSON list of user MCP servers turned off. */
const DISABLED_KEY = 'disabledConnectors';

/** The settings key that is `off` when the claude.ai connectors are turned off. */
const CLAUDE_AI_KEY = 'claudeAiConnectors';

/** The MCP servers of the user scope, read from the top-level `mcpServers` of ~/.claude.json. A missing or unreadable file gives none. */
function userMcpServers(): McpServers {
  try {
    const config = JSON.parse(readFileSync(join(homedir(), '.claude.json'), 'utf8')) as {
      mcpServers?: McpServers;
    };
    return config.mcpServers ?? {};
  } catch {
    return {};
  }
}

function disabledNames(): Set<string> {
  try {
    const names: unknown = JSON.parse(getSetting(DISABLED_KEY) ?? '[]');
    return new Set(Array.isArray(names) ? names.map(String) : []);
  } catch {
    return new Set();
  }
}

function claudeAiEnabled(): boolean {
  return getSetting(CLAUDE_AI_KEY) !== 'off';
}

/** The URL of a remote server or the command line of a local one. */
function serverDetail(config: McpServers[string]): string {
  if ('url' in config && typeof config.url === 'string') {
    return config.url;
  }
  if ('command' in config && typeof config.command === 'string') {
    const args = Array.isArray(config.args) ? config.args : [];
    return [config.command, ...args].join(' ');
  }
  return config.type ?? '';
}

/** The user MCP servers in name order, then the claude.ai connectors row, each with whether the PR agent gets it. */
export function listConnectors(): Connector[] {
  const disabled = disabledNames();
  const servers = Object.entries(userMcpServers()).sort(([a], [b]) => a.localeCompare(b));

  const connectors: Connector[] = servers.map(([name, config]) => ({
    name,
    source: 'user',
    detail: serverDetail(config),
    enabled: !disabled.has(name),
  }));
  connectors.push({
    name: CLAUDE_AI_CONNECTORS,
    source: 'claudeai',
    detail: 'The connectors of the signed-in claude.ai account',
    enabled: claudeAiEnabled(),
  });
  return connectors;
}

/** Turns a connector on or off for the PR agent and returns the connectors. Throws on an unknown name. */
export function setConnectorEnabled(name: string, enabled: boolean): Connector[] {
  if (name === CLAUDE_AI_CONNECTORS) {
    setSetting(CLAUDE_AI_KEY, enabled ? null : 'off');
    return listConnectors();
  }
  if (!(name in userMcpServers())) {
    throw new Error(`Unknown connector: ${name}`);
  }

  const disabled = disabledNames();
  if (enabled) {
    disabled.delete(name);
  } else {
    disabled.add(name);
  }
  setSetting(DISABLED_KEY, disabled.size === 0 ? null : JSON.stringify([...disabled]));
  return listConnectors();
}

/** The MCP options of the connectors turned on: the user servers to pass, and whether the MCP config is strict, which keeps the claude.ai connectors out. */
export function connectorMcpOptions(): Pick<Options, 'mcpServers' | 'strictMcpConfig'> {
  const disabled = disabledNames();
  const servers: McpServers = {};
  for (const [name, config] of Object.entries(userMcpServers())) {
    if (!disabled.has(name)) {
      servers[name] = config;
    }
  }
  return { mcpServers: servers, strictMcpConfig: !claudeAiEnabled() };
}
