import { execFile } from 'node:child_process';
import { watch } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Task } from '../shared/types';

const run = promisify(execFile);

export async function listTasks(projectPath: string): Promise<Task[]> {
  const { stdout } = await run('backlog', ['task', 'list', '--json'], {
    cwd: projectPath,
  });
  return JSON.parse(stdout).tasks;
}

export function watchTasks(
  projectPath: string,
  backlogFolder: string,
  onChange: (tasks: Task[]) => void,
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
