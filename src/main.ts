import { app, BrowserWindow } from 'electron';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import { ipcMain, type IpcMainInvokeEvent } from 'electron/main';
import { archiveTask, getTask, listTasks, setTaskStatus, watchTasks } from './main/backlog';
import { chatTask, researchTask } from './main/claude';
import { getTaskRecord, open } from './main/db';
import type { Task } from './shared/types';
import { appendFileSync } from 'node:fs';

const PROJECT_PATH = app.getAppPath();
const BACKLOG_FOLDER = 'backlog/';

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

const createWindow = () => {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 1920,
    height: 1080,
    // The renderer draws its own title bar; Windows and Linux keep native buttons via the overlay.
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform !== 'darwin',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
  }
};

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  const dbPath = path.join(app.getPath('userData'), 'app.db');
  console.log(`Using database at: ${dbPath}`);

  open(dbPath);

  const running = new Map<string, AbortController>();

  ipcMain.handle('tasks:get', async (_event: IpcMainInvokeEvent, taskId: string): Promise<Task> => {
    const backlogTask = await getTask(PROJECT_PATH, taskId);
    const taskRecord = getTaskRecord(taskId);
    return {
      ...backlogTask,
      researchModel: taskRecord?.researchModel ?? null,
    };
  });
  ipcMain.handle('tasks:list', () => listTasks(PROJECT_PATH));
  ipcMain.handle('tasks:setStatus', (_, taskId, status) =>
    setTaskStatus(PROJECT_PATH, taskId, status),
  );
  ipcMain.handle('tasks:archive', (_, taskId) => archiveTask(PROJECT_PATH, taskId));
  ipcMain.handle('agent:research', async (event, taskId) => {
    if (running.has(taskId)) {
      throw new Error('Agent already running.');
    }

    const controller = new AbortController();
    running.set(taskId, controller);

    const send = (msg: unknown) => event.sender.send('agent:message', taskId, msg);
    try {
      return await researchTask(PROJECT_PATH, taskId, send, controller);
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
      return await chatTask(PROJECT_PATH, taskId, text, send, controller);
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

  watchTasks(PROJECT_PATH, BACKLOG_FOLDER, (tasks) => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send('tasks:changed', tasks);
    }
  });

  createWindow();

  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.
