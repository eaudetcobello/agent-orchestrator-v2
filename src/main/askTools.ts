import type { CanUseTool } from '@anthropic-ai/claude-agent-sdk';
import type { Asker } from './asks';
import type { FolderServer } from './folders';
import { folderServer } from './folders';
import { questionsPermission } from './questions';

/** How one agent asks the user: the request_folder server and the canUseTool that answers AskUserQuestion. Both show their asks on the run or chat of the agent. */
export type AskTools = {
  folders: FolderServer;
  canUseTool: CanUseTool;
};

/** The ask tools of one agent of a project. Its asks end when the signal aborts: the run stops or the chat answer ends. */
export function askTools(projectId: string, asker: Asker, signal: AbortSignal): AskTools {
  return {
    folders: folderServer(projectId, asker, signal),
    canUseTool: questionsPermission(projectId, asker, signal),
  };
}
