import { execFile } from 'node:child_process';
import { watch } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { BacklogTask, TaskStatus } from '../shared/types';

const run = promisify(execFile);

export async function runBacklogProjectCmd(projectPath: string, ...args: string[]) {
  return run('backlog', args, {
    cwd: projectPath,
  });
}

export async function getTask(projectPath: string, taskId: string): Promise<BacklogTask> {
  const { stdout } = await runBacklogProjectCmd(projectPath, 'task', 'view', taskId, '--json');
  return JSON.parse(stdout).task;
}

export async function listTasks(projectPath: string): Promise<BacklogTask[]> {
  const { stdout } = await runBacklogProjectCmd(projectPath, 'task', 'list', '--json');
  return JSON.parse(stdout).tasks;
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

export function watchTasks(
  projectPath: string,
  backlogFolder: string,
  onChange: (tasks: BacklogTask[]) => void,
) {
  let timer: NodeJS.Timeout | undefined;
  console.log(`Watching ${projectPath}`);
  watch(path.join(projectPath, backlogFolder), { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      listTasks(projectPath).then(onChange, console.error);
    }, 200);
  });
}
