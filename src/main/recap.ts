import { query } from '@anthropic-ai/claude-agent-sdk';
import type { Project, WorkLogEntry, WorkLogRecap } from '../shared/types';
import { getTask } from './backlog';
import type { BacklogTaskDetail } from './backlog';
import { dailyRecapPrompt, recapOptions } from './claude';
import { lastWorkLogTimeBefore, listWorkLogSince } from './db';

/** Longest task description given to the recap, so a long task does not crowd out the others. */
const DESCRIPTION_MAX = 600;

/** Local midnight of the day that holds `time`. */
function startOfDay(time: Date): Date {
  return new Date(time.getFullYear(), time.getMonth(), time.getDate());
}

/** The start of the recap period: local midnight of the last day before today with actions, or of today when there is none. A Monday recap then covers Friday. */
function periodStart(projectId: string, now: Date): Date {
  const today = startOfDay(now);
  const lastBefore = lastWorkLogTimeBefore(projectId, today.toISOString());

  if (lastBefore === null) {
    return today;
  }
  return startOfDay(new Date(lastBefore));
}

/** The task details of each task the entries name, skipping those the backlog no longer has. */
async function touchedTasks(
  project: Project,
  entries: WorkLogEntry[],
): Promise<BacklogTaskDetail[]> {
  const ids = new Set<string>();
  for (const entry of entries) {
    if (entry.taskId !== null) {
      ids.add(entry.taskId.toUpperCase());
    }
  }

  async function readTask(id: string): Promise<BacklogTaskDetail | null> {
    try {
      return await getTask(project, id);
    } catch {
      return null;
    }
  }

  const tasks = await Promise.all([...ids].map(readTask));
  return tasks.filter((task) => task !== null);
}

/** One task as the prompt lists it: id, title, status, milestone and the start of its description. */
function describeTask(task: BacklogTaskDetail): string {
  const milestone = task.milestone ? `, milestone ${task.milestone.title}` : '';
  const lines = [`- ${task.id} ${task.title} (status ${task.status}${milestone})`];

  const description = task.description?.trim();
  if (description) {
    const cut =
      description.length > DESCRIPTION_MAX
        ? `${description.slice(0, DESCRIPTION_MAX)}...`
        : description;
    lines.push(`  Description: ${cut.replace(/\s+/g, ' ')}`);
  }
  return lines.join('\n');
}

/** One entry as the prompt lists it: day, subject, what was done and its error. */
function describeEntry(entry: WorkLogEntry): string {
  const day = new Date(entry.at).toLocaleDateString(undefined, { weekday: 'short' });
  const subject =
    entry.taskId ?? (entry.milestoneId ? `milestone ${entry.milestoneId}` : 'project');
  const error = entry.error === null ? '' : ` FAILED: ${entry.error}`;
  return `- ${day} ${subject}: ${entry.detail}${error}`;
}

/** Asks Claude for the recap text and resolves with it. Rejects with the agent's error. */
async function askRecap(project: Project, prompt: string): Promise<string> {
  const messages = query({ prompt, options: recapOptions(project.path) });

  for await (const message of messages) {
    if (message.type !== 'result') {
      continue;
    }
    if (message.subtype !== 'success' || message.is_error) {
      const text = message.subtype === 'success' ? message.result : message.errors.join('\n');
      throw new Error(text || message.subtype);
    }
    return message.result.trim();
  }
  throw new Error('The agent ended without a result');
}

/** The AI daily recap of a project's work log, over today and the last earlier day with actions. */
export async function dailyRecap(project: Project): Promise<WorkLogRecap> {
  const from = periodStart(project.id, new Date());
  const entries = listWorkLogSince(project.id, from.toISOString());

  if (entries.length === 0) {
    return { markdown: null, from: from.toISOString(), entryCount: 0 };
  }

  const tasks = await touchedTasks(project, entries);
  const prompt = dailyRecapPrompt({
    projectName: project.name,
    from: from.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }),
    tasks: tasks.length > 0 ? tasks.map(describeTask).join('\n') : 'None.',
    entries: entries.map(describeEntry).join('\n'),
  });

  const markdown = await askRecap(project, prompt);
  return { markdown, from: from.toISOString(), entryCount: entries.length };
}
