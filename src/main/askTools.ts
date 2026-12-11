import type { CanUseTool, McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import type { Asker } from './asks';
import type { FolderServer } from './folders';
import { connectorServer } from './connectorAccess';
import { folderServer } from './folders';
import { questionsPermission } from './questions';

/** How one agent asks the user: connector requests, folder requests and AskUserQuestion. All show their asks on the run or chat of the agent. */
export type AskTools = {
  connectors: McpSdkServerConfigWithInstance;
  folders: FolderServer;
  canUseTool: CanUseTool;
};

/** The ask tools of one agent of a project. Its asks end when the signal aborts: the run stops or the chat answer ends. */
export function askTools(projectId: string, asker: Asker, signal: AbortSignal): AskTools {
  return {
    connectors: connectorServer(projectId, asker, signal),
    folders: folderServer(projectId, asker, signal),
    canUseTool: questionsPermission(projectId, asker, signal),
  };
}
