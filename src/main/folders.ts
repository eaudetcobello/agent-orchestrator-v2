import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import type { FolderAnswer } from '../shared/types';
import type { Asker } from './asks';
import { AskCancelledError, askUser } from './asks';
import type { FolderQuestion } from './folderAccess';
import {
  createFolderAccess,
  FolderDeniedError,
  FolderPathError,
  FolderRequestCancelledError,
} from './folderAccess';

/** Puts a folder question to the user through the ask layer, in the run or chat of the agent. */
async function askFolderInApp(
  question: FolderQuestion,
  signal: AbortSignal,
): Promise<FolderAnswer> {
  const body = { kind: 'folder' as const, path: question.path, reason: question.reason };

  try {
    const answer = await askUser(
      { projectId: question.projectId, asker: question.asker, body },
      signal,
    );
    if (answer.kind !== 'folder') {
      throw new Error(`A folder question got a ${answer.kind} answer`);
    }
    return answer.answer;
  } catch (error) {
    if (error instanceof AskCancelledError) {
      throw new FolderRequestCancelledError(question.path);
    }
    throw error;
  }
}

/** The folder access of the app: it asks the user in the run or chat of the agent. */
export const folderAccess = createFolderAccess(askFolderInApp);

/** The MCP server that gives an agent the request_folder tool. */
export type FolderServer = McpSdkServerConfigWithInstance;

/** The name of the server in the SDK options. */
export const FOLDER_SERVER = 'folders';

/** The full name of the request_folder tool, for allowedTools. */
export const FOLDER_TOOL = `mcp__${FOLDER_SERVER}__request_folder`;

/** How long a request may wait for the user: one day. It overrides an MCP_TOOL_TIMEOUT of the user's environment and stays under the 2^31 ms limit of a timer. */
const REQUEST_TIMEOUT_MS = 24 * 60 * 60 * 1000;

const DESCRIPTION =
  'Ask the user for access to a folder outside your working folder, and wait for the answer. ' +
  'Call it before you read, search or change any file outside your working folder. ' +
  'Folders of the project and folders the user approved before are allowed at once.';

type ToolAnswer = { content: { type: 'text'; text: string }[]; isError?: boolean };

function answer(text: string, isError: boolean): ToolAnswer {
  return { content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) };
}

/** What the agent reads when a request does not give it the folder. */
function refusal(error: unknown): ToolAnswer {
  if (error instanceof FolderDeniedError || error instanceof FolderRequestCancelledError) {
    return answer(
      `${error.message}. Do not read or change it. Stop, and tell the user what you needed from it and why.`,
      true,
    );
  }
  if (error instanceof FolderPathError) {
    return answer(
      `${error.message}. Call request_folder again with an absolute path that exists.`,
      true,
    );
  }
  return answer(error instanceof Error ? error.message : String(error), true);
}

/** The request_folder server of one agent of a project. A request waits until the user answers or the signal aborts (the run stops or the chat answer ends). */
export function folderServer(projectId: string, asker: Asker, signal: AbortSignal): FolderServer {
  async function requestFolder(args: { path: string; reason: string }): Promise<ToolAnswer> {
    try {
      const folder = await folderAccess.obtain({ projectId, asker, ...args }, signal);
      return answer(`Approved. You may use ${folder}. Use absolute paths there.`, false);
    } catch (error) {
      return refusal(error);
    }
  }

  const requestTool = tool(
    'request_folder',
    DESCRIPTION,
    {
      path: z.string().describe('Absolute path of the folder or file you need'),
      reason: z.string().describe('Why you need it, in one sentence the user reads'),
    },
    requestFolder,
  );

  return createSdkMcpServer({
    name: FOLDER_SERVER,
    tools: [requestTool],
    alwaysLoad: true,
    timeout: REQUEST_TIMEOUT_MS,
  });
}
