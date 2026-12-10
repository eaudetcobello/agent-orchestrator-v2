import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { query } from '@anthropic-ai/claude-agent-sdk';
import type { Query, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { Project } from '../shared/types';
import { runBacklogProjectCmd } from './backlog';
import { slackImportOptions, slackImportPrompt } from './claude';
import { importProject, InvalidProjectError } from './projects';
import { getDefaultModel } from './settings';

const run = promisify(execFile);

/** A Slack message link, as "Copy link" gives it. */
const SLACK_LINK = /^https:\/\/[\w-]+\.slack\.com\/archives\/\S+$/;

/** The project name the agent may give: lowercase words joined by hyphens. */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const SLUG_MAX = 30;

/** The name the CLI gives the Slack connector of claude.ai. */
const SLACK_SERVER = 'claude.ai Slack';

/** How long to wait for the Slack connector to connect before the agent starts. */
const SLACK_CONNECT_TIMEOUT_MS = 30_000;

const SLACK_POLL_MS = 500;

/** One task the agent splits the thread into. `dependsOn` holds 1-based positions of earlier tasks. */
type PlannedTask = {
  title: string;
  description: string;
  acceptanceCriteria: string[];
  dependsOn: number[];
};

/** The structured answer of the agent. */
type SlackPlan = {
  slug: string;
  tasks: PlannedTask[];
  error?: string;
};

const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    slug: { type: 'string', pattern: SLUG.source, maxLength: SLUG_MAX },
    tasks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          description: { type: 'string' },
          acceptanceCriteria: { type: 'array', items: { type: 'string' } },
          dependsOn: { type: 'array', items: { type: 'integer', minimum: 1 } },
        },
        required: ['title', 'description', 'acceptanceCriteria', 'dependsOn'],
        additionalProperties: false,
      },
    },
    error: { type: 'string' },
  },
  required: ['slug', 'tasks'],
  additionalProperties: false,
};

/**
 * Waits until the Slack connector of claude.ai is connected. The CLI connects the claude.ai connectors in the background,
 * so a prompt sent at once reaches an agent with no Slack tools. Rejects when the connector is missing or cannot connect.
 */
async function waitForSlack(messages: Query): Promise<void> {
  const deadline = Date.now() + SLACK_CONNECT_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const servers = await messages.mcpServerStatus();
    const slack = servers.find((server) => server.name === SLACK_SERVER);

    if (slack?.status === 'connected') {
      return;
    }
    if (slack?.status === 'needs-auth') {
      throw new InvalidProjectError(
        'The Slack connector of claude.ai needs you to sign in to Slack again',
      );
    }
    if (slack?.status === 'failed' || slack?.status === 'disabled') {
      throw new InvalidProjectError(`The Slack connector of claude.ai is ${slack.status}`);
    }
    await new Promise((resolve) => setTimeout(resolve, SLACK_POLL_MS));
  }
  throw new InvalidProjectError(
    'The Slack connector of claude.ai did not connect. Add it in claude.ai settings under Connectors',
  );
}

/** The prompt as an input stream that sends its one message only once `ready` resolves. */
async function* promptWhenReady(
  text: string,
  ready: Promise<void>,
): AsyncGenerator<SDKUserMessage> {
  await ready;
  yield { type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null };
}

/** Asks Claude to read the thread through the Slack connector and split it into tasks. Rejects with the agent's error. */
async function planFromThread(threadUrl: string, cwd: string): Promise<SlackPlan> {
  const options = slackImportOptions(cwd, getDefaultModel('research'), PLAN_SCHEMA);

  let markReady: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    markReady = resolve;
  });
  const messages = query({ prompt: promptWhenReady(slackImportPrompt(threadUrl), ready), options });

  try {
    await waitForSlack(messages);
  } catch (error) {
    messages.close();
    throw error;
  }
  markReady();

  for await (const message of messages) {
    if (message.type !== 'result') {
      continue;
    }
    if (message.subtype !== 'success' || message.is_error) {
      const text = message.subtype === 'success' ? message.result : message.errors.join('\n');
      throw new Error(text || message.subtype);
    }
    if (message.structured_output === undefined) {
      throw new Error('The agent gave no plan');
    }
    return message.structured_output as SlackPlan;
  }
  throw new Error('The agent ended without a result');
}

/** A folder in `parent` named after the slug that does not exist yet: the slug, or the slug with -2, -3 and so on. */
function freeFolder(parent: string, slug: string): string {
  let folder = path.join(parent, slug);
  let suffix = 2;

  while (existsSync(folder)) {
    folder = path.join(parent, `${slug}-${suffix}`);
    suffix += 1;
  }
  return folder;
}

/** The task id `backlog task create --plain` prints, as in "Task TASK-3 - Title". */
function createdTaskId(stdout: string): string {
  const match = /^Task (\S+) - /m.exec(stdout);
  if (match === null) {
    throw new Error(`Cannot read the id of the created task: ${stdout.slice(0, 200)}`);
  }
  return match[1];
}

/** Creates the tasks in order, so each dependency points at a task created before it. */
async function createTasks(folder: string, tasks: PlannedTask[]): Promise<void> {
  const ids: string[] = [];

  for (const task of tasks) {
    const args = ['task', 'create', task.title, '--description', task.description, '--plain'];

    for (const criterion of task.acceptanceCriteria) {
      args.push('--ac', criterion.replace(/\s*\n\s*/g, ' '));
    }

    const dependencies = task.dependsOn
      .filter((position) => position >= 1 && position <= ids.length)
      .map((position) => ids[position - 1]);
    if (dependencies.length > 0) {
      args.push('--dep', dependencies.join(','));
    }

    const { stdout } = await runBacklogProjectCmd(folder, ...args);
    ids.push(createdTaskId(stdout));
  }
}

/** Creates the project folder as a git repository with a Backlog.md backlog and a first commit, so work runs can branch from it. */
async function createProjectFolder(folder: string, slug: string): Promise<void> {
  await mkdir(folder, { recursive: true });
  await run('git', ['init', '--quiet'], { cwd: folder });
  await runBacklogProjectCmd(folder, 'init', slug, '--defaults', '--integration-mode', 'none');
}

async function commitBacklog(folder: string): Promise<void> {
  await run('git', ['add', '--all'], { cwd: folder });
  await run('git', ['commit', '--quiet', '--message', 'Create the backlog from a Slack thread'], {
    cwd: folder,
  });
}

/**
 * Has Claude read a Slack thread and split it into Backlog.md tasks, then creates the project in a new folder of `parent`, named by the slug Claude chose, and imports it.
 * Throws InvalidProjectError when the link is not a Slack link or the agent cannot plan the work.
 */
export async function importFromSlack(threadUrl: string, parent: string): Promise<Project> {
  const link = threadUrl.trim();
  if (!SLACK_LINK.test(link)) {
    throw new InvalidProjectError(`Not a Slack message link: ${link}`);
  }

  const plan = await planFromThread(link, parent);
  if (plan.error || plan.tasks.length === 0) {
    throw new InvalidProjectError(plan.error || 'The thread asks for no work');
  }

  const slug = SLUG.test(plan.slug) ? plan.slug : 'slack-import';
  const folder = freeFolder(parent, slug);

  await createProjectFolder(folder, slug);
  await createTasks(folder, plan.tasks);
  await commitBacklog(folder);

  return importProject(folder);
}
