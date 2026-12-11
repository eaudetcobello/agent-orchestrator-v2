import { createContext } from 'react';
import type { AskAnswer, BacklogTask, Model, ModelKind, TaskStatus } from './shared/types';

/** What a task node can ask the app to do. App provides it; task nodes call it. */
export type TaskActions = {
  research(taskId: string): void;
  review(taskId: string): void;
  start(taskId: string): void;
  /** Asks the run `runId` of the task to stop. A run that already ended or was replaced keeps going. */
  stop(taskId: string, runId: string): void;
  /** Answers what a running agent asks. */
  answerAsk(askId: string, answer: AskAnswer): void;
  /** Opens the dialog that answers what the running agent of the task asks. */
  openAsk(taskId: string): void;
  /** Shows the changes of the task branch: before Merge, from which the user merges it, or after its last merge. */
  showChanges(taskId: string): void;
  /** Shows the user's actions on the task and the merges of its branch. */
  showHistory(taskId: string): void;
  setStatus(taskId: string, status: TaskStatus): void;
  archive(taskId: string): void;
  setModel(taskId: string, kind: ModelKind, model: Model | null): void;
  /** Available in the all-tasks view. Filters the graph to one milestone. */
  focusMilestone?(milestoneId: string): void;
  /** Hides every task that depends on this one. */
  hideDependents(taskId: string): void;
  showDependents(taskId: string): void;
  /** Opens a chat about the task alone. */
  chatAboutTask(task: BacklogTask): void;
  /** Opens the chat of the task's milestone. */
  chatAboutMilestone(task: BacklogTask): void;
};

function ignore(): void {}

export const TaskActionsContext = createContext<TaskActions>({
  research: ignore,
  review: ignore,
  start: ignore,
  stop: ignore,
  answerAsk: ignore,
  openAsk: ignore,
  showChanges: ignore,
  showHistory: ignore,
  setStatus: ignore,
  archive: ignore,
  setModel: ignore,
  hideDependents: ignore,
  showDependents: ignore,
  chatAboutTask: ignore,
  chatAboutMilestone: ignore,
});
