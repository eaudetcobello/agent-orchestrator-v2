// See the Electron documentation for details on how to use preload scripts:
// https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts

import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron/renderer';
import { EVENT_NAMES, INVOKE_NAMES, listenerName } from './shared/ipc';
import type { Api, EventName, InvokeName, StopListening } from './shared/ipc';

type Invoke = (...args: unknown[]) => Promise<unknown>;
type Listen = (callback: (payload: unknown) => void) => StopListening;

/** Calls an operation of the main process on its channel. */
function invoker(name: InvokeName): Invoke {
  function invoke(...args: unknown[]): Promise<unknown> {
    return ipcRenderer.invoke(name, ...args);
  }
  return invoke;
}

/** Calls back with the payload of each event sent on its channel, until the returned function is called. */
function listener(event: EventName): Listen {
  function listen(callback: (payload: unknown) => void): StopListening {
    function handleEvent(_event: IpcRendererEvent, payload: unknown): void {
      callback(payload);
    }
    ipcRenderer.on(event, handleEvent);

    function stopListening(): void {
      ipcRenderer.removeListener(event, handleEvent);
    }
    return stopListening;
  }
  return listen;
}

function buildApi(): Api {
  const api: Record<string, Invoke | Listen> = {};

  for (const name of INVOKE_NAMES) {
    api[name] = invoker(name);
  }
  for (const event of EVENT_NAMES) {
    api[listenerName(event)] = listener(event);
  }

  // The name lists are checked against Api, so the object has every operation and listener.
  return api as unknown as Api;
}

contextBridge.exposeInMainWorld('electronAPI', buildApi());
