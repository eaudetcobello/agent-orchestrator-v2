import { ipcMain, type IpcMainInvokeEvent } from 'electron/main';
import { archiveTask, getTask, listTasks, setTaskStatus } from './backlog';
import { chatTask, researchTask } from './claude';
import { getTaskRecord } from './db';
import type { Task } from '../shared/types';

/** Registers every handler the renderer calls through window.electronAPI. */
export function registerIpcHandlers(projectPath: string): void {
  const running = new Map<string, AbortController>();

  ipcMain.handle('tasks:get', async (_event: IpcMainInvokeEvent, taskId: string): Promise<Task> => {
    const backlogTask = await getTask(projectPath, taskId);
    const taskRecord = getTaskRecord(taskId);
    return {
      ...backlogTask,
      researchModel: taskRecord?.researchModel ?? null,
    };
  });
  ipcMain.handle('tasks:list', () => listTasks(projectPath));
  ipcMain.handle('tasks:setStatus', (_, taskId, status) =>
    setTaskStatus(projectPath, taskId, status),
  );
  ipcMain.handle('tasks:archive', (_, taskId) => archiveTask(projectPath, taskId));
  ipcMain.handle('agent:research', async (event, taskId) => {
    if (running.has(taskId)) {
      throw new Error('Agent already running.');
    }

    const controller = new AbortController();
    running.set(taskId, controller);

    const send = (msg: unknown) => event.sender.send('agent:message', taskId, msg);
    try {
      return await researchTask(projectPath, taskId, send, controller);
    } catch (error) {
      // A cancelled run returns null so the renderer does not show it as an error.
      if (controller.signal.aborted) {
        return null;
      }
      throw error;
    } finally {
      running.delete(taskId);
    }
  });
  ipcMain.handle('agent:cancel', (_event, taskId) => {
    running.get(taskId)?.abort();
  });
  ipcMain.handle('agent:chat', async (event, taskId, text) => {
    if (running.has(taskId)) {
      throw new Error('Agent already running.');
    }

    const controller = new AbortController();
    running.set(taskId, controller);

    const send = (msg: unknown) => {
      event.sender.send('agent:message', taskId, msg);
    };
    try {
      return await chatTask(projectPath, taskId, text, send, controller);
    } catch (error) {
      // A cancelled run returns null so the renderer does not show it as an error.
      if (controller.signal.aborted) {
        return null;
      }
      throw error;
    } finally {
      running.delete(taskId);
    }
  });
}
