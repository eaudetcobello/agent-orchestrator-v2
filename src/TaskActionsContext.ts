import { createContext } from 'react';
import type { Model, ModelKind, TaskStatus } from './shared/types';

/** What a task node can ask the app to do. App provides it; task nodes call it. */
export type TaskActions = {
  research(taskId: string): void;
  review(taskId: string): void;
  start(taskId: string): void;
  stop(taskId: string): void;
  merge(taskId: string): void;
  setStatus(taskId: string, status: TaskStatus): void;
  archive(taskId: string): void;
  setModel(taskId: string, kind: ModelKind, model: Model | null): void;
  /** Hides every task that depends on this one. */
  hideDependents(taskId: string): void;
  showDependents(taskId: string): void;
};

function ignore(): void {}

export const TaskActionsContext = createContext<TaskActions>({
  research: ignore,
  review: ignore,
  start: ignore,
  stop: ignore,
  merge: ignore,
  setStatus: ignore,
  archive: ignore,
  setModel: ignore,
  hideDependents: ignore,
  showDependents: ignore,
});
