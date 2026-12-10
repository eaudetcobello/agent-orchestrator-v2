import { DEFAULT_MODEL_KINDS, FALLBACK_MODELS, MODELS } from '../shared/types';
import type { AppSettings, DefaultModelKind, Model, ModelKind } from '../shared/types';
import { getModels, getSetting, setSetting } from './db';

/** The settings key of the default model of each kind. */
const DEFAULT_MODEL_KEYS: Record<DefaultModelKind, string> = {
  research: 'defaultResearchModel',
  work: 'defaultWorkModel',
  taskChat: 'defaultTaskChatModel',
  milestoneChat: 'defaultMilestoneChatModel',
  projectChat: 'defaultProjectChatModel',
  recap: 'defaultRecapModel',
};

function toModel(value: string | null): Model | null {
  return (MODELS as readonly string[]).includes(value ?? '') ? (value as Model) : null;
}

/** The default model of a kind, or its fallback. Null leaves the Claude Code default. */
export function getDefaultModel(kind: DefaultModelKind): Model | null {
  return toModel(getSetting(DEFAULT_MODEL_KEYS[kind])) ?? FALLBACK_MODELS[kind] ?? null;
}

export function getAppSettings(): AppSettings {
  const defaultModels = {} as AppSettings['defaultModels'];
  for (const kind of DEFAULT_MODEL_KINDS) {
    defaultModels[kind] = getDefaultModel(kind);
  }
  return { defaultModels };
}

/** Sets the default model of a kind. Null goes back to the Claude Code default, and is refused for a kind with a fallback model. */
export function setDefaultModel(kind: DefaultModelKind, model: Model | null): AppSettings {
  if (model === null && FALLBACK_MODELS[kind] !== undefined) {
    throw new Error(`The ${kind} model cannot be the Claude Code default`);
  }
  setSetting(DEFAULT_MODEL_KEYS[kind], model);
  return getAppSettings();
}

/** The model a task uses for a run kind: its own choice, otherwise the default of the settings. */
export function taskModel(projectId: string, taskId: string, kind: ModelKind): Model | null {
  return getModels(projectId, taskId)[kind] ?? getDefaultModel(kind);
}

/** The model of a chat about a task: the task's own research model, otherwise the default task chat model. */
export function taskChatModel(projectId: string, taskId: string): Model | null {
  return getModels(projectId, taskId).research ?? getDefaultModel('taskChat');
}
