import { execFile } from 'node:child_process';
import { existsSync, watch } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { AcceptanceCriterion, BacklogTask, Milestone, TaskStatus } from '../shared/types';

const run = promisify(execFile);

/** Quiet time after the last file event before the task list is read again. */
const WATCH_DEBOUNCE_MS = 200;

/** A task as `backlog task list --json` and `backlog task view --json` print it. Only the fields the app reads. */
type CliTask = {
  id: string;
  title: string;
  status: string;
  dependencies: string[];
  parentTaskId: string | null;
  isReady: boolean;
  milestone: string | null;
  description?: string | null;
  implementationPlan?: string | null;
  acceptanceCriteria?: AcceptanceCriterion[];
};

/** A task from `backlog task view`, with the content the plan view shows. */
export type BacklogTaskDetail = BacklogTask & {
  description: string | null;
  implementationPlan: string | null;
  acceptanceCriteria: AcceptanceCriterion[];
};

export async function runBacklogProjectCmd(projectPath: string, ...args: string[]) {
  return run('backlog', args, {
    cwd: projectPath,
  });
}

/** The backlog folder of a project, `backlog` or `.backlog`, or null when it holds none. */
export function findBacklogDir(projectPath: string): string | null {
  for (const name of ['backlog', '.backlog']) {
    if (existsSync(path.join(projectPath, name, 'config.yml'))) {
      return path.join(projectPath, name);
    }
  }
  return null;
}

export async function getTask(projectPath: string, taskId: string): Promise<BacklogTaskDetail> {
  const { stdout } = await runBacklogProjectCmd(projectPath, 'task', 'view', taskId, '--json');
  const task: CliTask = JSON.parse(stdout).task;
  const milestones = await readMilestones(projectPath);

  return {
    ...toBacklogTask(task, Boolean(task.implementationPlan?.trim()), milestones),
    description: task.description ?? null,
    implementationPlan: task.implementationPlan ?? null,
    acceptanceCriteria: task.acceptanceCriteria ?? [],
  };
}

export async function listTasks(projectPath: string): Promise<BacklogTask[]> {
  const { stdout } = await runBacklogProjectCmd(projectPath, 'task', 'list', '--json');
  const tasks: CliTask[] = JSON.parse(stdout).tasks;

  // The list output has no plan and no milestone title, so both come from the files.
  const planned = await readTasksWithPlan(projectPath);
  const milestones = await readMilestones(projectPath);

  return tasks.map((task) => toBacklogTask(task, planned.has(task.id.toUpperCase()), milestones));
}

export async function archiveTask(projectPath: string, taskId: string): Promise<void> {
  await runBacklogProjectCmd(projectPath, 'task', 'archive', taskId);
}

export async function setTaskStatus(
  projectPath: string,
  taskId: string,
  status: TaskStatus,
): Promise<void> {
  await runBacklogProjectCmd(projectPath, 'task', 'edit', taskId, '-s', status);
}

/** Calls back with the fresh task list after each change of the backlog files. Returns the function that stops watching. */
export function watchTasks(
  projectPath: string,
  onChange: (tasks: BacklogTask[]) => void,
): () => void {
  const backlogDir = findBacklogDir(projectPath);
  if (backlogDir === null) {
    return () => {};
  }

  let timer: NodeJS.Timeout | undefined;
  let closed = false;

  function readAndNotify(): void {
    listTasks(projectPath).then((tasks) => {
      if (!closed) {
        onChange(tasks);
      }
    }, console.error);
  }

  function handleFileEvent(): void {
    clearTimeout(timer);
    timer = setTimeout(readAndNotify, WATCH_DEBOUNCE_MS);
  }

  try {
    const watcher = watch(backlogDir, { recursive: true }, handleFileEvent);
    watcher.on('error', console.error);

    function stopWatching(): void {
      closed = true;
      clearTimeout(timer);
      watcher.close();
    }
    return stopWatching;
  } catch (error) {
    console.error(`Cannot watch ${backlogDir}:`, error);
    return () => {};
  }
}

function toBacklogTask(task: CliTask, hasPlan: boolean, milestones: Milestone[]): BacklogTask {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    dependencies: task.dependencies ?? [],
    parentTaskId: task.parentTaskId ?? null,
    isReady: task.isReady,
    hasPlan,
    milestone: resolveMilestone(task.milestone, milestones),
  };
}

/** Finds the milestone a task field names, by id (case ignored) then by title. An unknown name is its own id and title. */
function resolveMilestone(value: string | null, milestones: Milestone[]): Milestone | null {
  const name = value?.trim() ?? '';
  if (name === '') {
    return null;
  }

  const lower = name.toLowerCase();
  const byId = milestones.find((milestone) => milestone.id.toLowerCase() === lower);
  const byTitle = milestones.find((milestone) => milestone.title.trim().toLowerCase() === lower);
  return byId ?? byTitle ?? { id: name, title: name };
}

/** The value of a top-level frontmatter field, without quotes, or null when the file has no such field. */
function frontmatterField(content: string, field: string): string | null {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1] ?? '';
  const match = new RegExp(`^${field}:[ \\t]*(.*)$`, 'm').exec(frontmatter);
  if (!match) {
    return null;
  }
  return match[1].trim().replace(/^(['"])(.*)\1$/, '$2');
}

/** The ids of the task files whose implementation plan section is not empty. */
async function readTasksWithPlan(projectPath: string): Promise<Set<string>> {
  const planned = new Set<string>();
  const backlogDir = findBacklogDir(projectPath);
  if (backlogDir === null) {
    return planned;
  }

  const plan = /<!-- SECTION:PLAN:BEGIN -->([\s\S]*?)<!-- SECTION:PLAN:END -->/;
  for (const content of await readMarkdownFiles(path.join(backlogDir, 'tasks'))) {
    const id = frontmatterField(content, 'id');
    if (id !== null && plan.exec(content)?.[1].trim()) {
      planned.add(id.toUpperCase());
    }
  }
  return planned;
}

/** The milestones of the active and archived milestone files. */
async function readMilestones(projectPath: string): Promise<Milestone[]> {
  const backlogDir = findBacklogDir(projectPath);
  if (backlogDir === null) {
    return [];
  }

  const folders = [
    path.join(backlogDir, 'milestones'),
    path.join(backlogDir, 'archive', 'milestones'),
  ];
  const milestones: Milestone[] = [];
  for (const folder of folders) {
    for (const content of await readMarkdownFiles(folder)) {
      const id = frontmatterField(content, 'id');
      const title = frontmatterField(content, 'title');
      if (id !== null && title !== null) {
        milestones.push({ id, title });
      }
    }
  }
  return milestones;
}

/** The content of each .md file of a folder. A missing folder or an unreadable file gives nothing. */
async function readMarkdownFiles(folder: string): Promise<string[]> {
  let names: string[];
  try {
    names = await readdir(folder);
  } catch {
    return [];
  }

  const contents: string[] = [];
  for (const name of names.filter((fileName) => fileName.endsWith('.md'))) {
    try {
      contents.push(await readFile(path.join(folder, name), 'utf8'));
    } catch (error) {
      console.warn(`Skipping ${name}:`, error);
    }
  }
  return contents;
}
