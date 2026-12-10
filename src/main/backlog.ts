import { execFile } from 'node:child_process';
import { existsSync, watch } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  AcceptanceCriterion,
  BacklogTask,
  Milestone,
  Project,
  TaskStatus,
} from '../shared/types';
import { backlogCommand } from './binaries';
import { listPlanReviews, savePlanReview } from './db';
import { currentVerdict, planHash } from './verdict';
import type { PlanReview, Verdict } from './verdict';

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
  finalSummary?: string | null;
};

/** Task id, upper case, to the user's last verdict on its plan. */
type PlanReviews = ReadonlyMap<string, PlanReview>;

/** A task from `backlog task view`, with the content the plan view shows. `implementationPlan` is the plan section of its file. */
export type BacklogTaskDetail = BacklogTask & {
  description: string | null;
  implementationPlan: string | null;
  acceptanceCriteria: AcceptanceCriterion[];
  /** The Final Summary section, null when the task has none. A work run writes it when it finishes. */
  finalSummary: string | null;
};

/** Runs a Backlog.md command in a project with the binary the app ships. */
export async function runBacklogProjectCmd(projectPath: string, ...args: string[]) {
  return run(backlogCommand(), args, {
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

/** One task with its plan and the verdict on it. The plan is the plan section of the task file, never the CLI text. */
export async function getTask(project: Project, taskId: string): Promise<BacklogTaskDetail> {
  const { stdout } = await runBacklogProjectCmd(project.path, 'task', 'view', taskId, '--json');
  const task: CliTask = JSON.parse(stdout).task;
  const milestones = await readMilestones(project.path);
  const plan = await readTaskPlan(project.path, task.id);

  return {
    ...toBacklogTask(task, plan, milestones, listPlanReviews(project.id)),
    description: task.description ?? null,
    implementationPlan: plan,
    acceptanceCriteria: task.acceptanceCriteria ?? [],
    finalSummary: task.finalSummary ?? null,
  };
}

/** Every task of a project with the verdict on its plan. */
export async function listTasks(project: Project): Promise<BacklogTask[]> {
  const { stdout } = await runBacklogProjectCmd(project.path, 'task', 'list', '--json');
  const tasks: CliTask[] = JSON.parse(stdout).tasks;

  // The list output has no plan and no milestone title, so both come from the files.
  const plans = await readTaskPlans(project.path);
  const milestones = await readMilestones(project.path);
  const reviews = listPlanReviews(project.id);

  function withPlan(task: CliTask): BacklogTask {
    const plan = plans.get(task.id.toUpperCase()) ?? null;
    return toBacklogTask(task, plan, milestones, reviews);
  }
  return tasks.map(withPlan);
}

/** Approves the plan of a task. Refused when the plan is no longer `shownPlan`, the plan the user read. */
export async function approvePlan(
  project: Project,
  taskId: string,
  shownPlan: string,
): Promise<void> {
  const plan = await readTaskPlan(project.path, taskId);
  if (plan === null || plan !== shownPlan.trim()) {
    throw new Error(`The plan of ${taskId} changed. Read it again before approving it.`);
  }
  saveVerdict(project, taskId, plan, 'approved');
}

/** Disapproves the current plan of a task, which removes its approval. */
export async function disapprovePlan(project: Project, taskId: string): Promise<void> {
  const plan = await readTaskPlan(project.path, taskId);
  if (plan === null) {
    throw new Error(`Task ${taskId} has no plan to disapprove`);
  }
  saveVerdict(project, taskId, plan, 'disapproved');
}

/** Called with the project id after each verdict, so watchers send the tasks again. */
const verdictListeners = new Set<(projectId: string) => void>();

function saveVerdict(project: Project, taskId: string, plan: string, verdict: Verdict): void {
  savePlanReview(project.id, taskId, { planHash: planHash(plan), verdict });
  for (const listener of verdictListeners) {
    listener(project.id);
  }
}

/** The plan section of a task file, null when the task has none. */
async function readTaskPlan(projectPath: string, taskId: string): Promise<string | null> {
  const plans = await readTaskPlans(projectPath);
  return plans.get(taskId.toUpperCase()) ?? null;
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

/** Calls back with the fresh task list after each change of the backlog files and after each verdict on a plan of the project. Returns the function that stops watching. */
export function watchTasks(project: Project, onChange: (tasks: BacklogTask[]) => void): () => void {
  const backlogDir = findBacklogDir(project.path);
  if (backlogDir === null) {
    return () => {};
  }

  let timer: NodeJS.Timeout | undefined;
  let closed = false;

  function readAndNotify(): void {
    listTasks(project).then((tasks) => {
      if (!closed) {
        onChange(tasks);
      }
    }, console.error);
  }

  function handleFileEvent(): void {
    clearTimeout(timer);
    timer = setTimeout(readAndNotify, WATCH_DEBOUNCE_MS);
  }

  // A verdict changes no file, so the file watcher cannot see it.
  function handleVerdict(projectId: string): void {
    if (projectId === project.id) {
      readAndNotify();
    }
  }
  verdictListeners.add(handleVerdict);

  try {
    const watcher = watch(backlogDir, { recursive: true }, handleFileEvent);
    watcher.on('error', console.error);

    function stopWatching(): void {
      closed = true;
      clearTimeout(timer);
      watcher.close();
      verdictListeners.delete(handleVerdict);
    }
    return stopWatching;
  } catch (error) {
    console.error(`Cannot watch ${backlogDir}:`, error);
    function stopListening(): void {
      closed = true;
      verdictListeners.delete(handleVerdict);
    }
    return stopListening;
  }
}

/** The task the canvas shows. `plan` is the plan section of its file, null without one. */
function toBacklogTask(
  task: CliTask,
  plan: string | null,
  milestones: Milestone[],
  reviews: PlanReviews,
): BacklogTask {
  const verdict = currentVerdict(plan, reviews.get(task.id.toUpperCase()));
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    dependencies: task.dependencies ?? [],
    parentTaskId: task.parentTaskId ?? null,
    isReady: task.isReady,
    hasPlan: plan !== null,
    planApproved: verdict === 'approved',
    planDisapproved: verdict === 'disapproved',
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

/** Task id, upper case, to the trimmed plan section of its file, for each task file whose plan is not empty. */
async function readTaskPlans(projectPath: string): Promise<Map<string, string>> {
  const plans = new Map<string, string>();
  const backlogDir = findBacklogDir(projectPath);
  if (backlogDir === null) {
    return plans;
  }

  const section = /<!-- SECTION:PLAN:BEGIN -->([\s\S]*?)<!-- SECTION:PLAN:END -->/;
  for (const content of await readMarkdownFiles(path.join(backlogDir, 'tasks'))) {
    const id = frontmatterField(content, 'id');
    const plan = section.exec(content)?.[1].trim();
    if (id !== null && plan) {
      plans.set(id.toUpperCase(), plan);
    }
  }
  return plans;
}

/** The milestone of a project with that id (case ignored), or null when no milestone file has it. */
export async function findMilestone(projectPath: string, id: string): Promise<Milestone | null> {
  const milestones = await readMilestones(projectPath);
  return milestones.find((milestone) => milestone.id.toLowerCase() === id.toLowerCase()) ?? null;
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
