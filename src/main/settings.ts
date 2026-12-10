import { MODELS } from '../shared/types';
import type { AppSettings, Model, ModelKind } from '../shared/types';
import { getModels, getSetting, setSetting } from './db';

/** The settings key of the default model of each kind. */
const DEFAULT_MODEL_KEYS: Record<ModelKind, string> = {
  research: 'defaultResearchModel',
  work: 'defaultWorkModel',
};

function toModel(value: string | null): Model | null {
  return (MODELS as readonly string[]).includes(value ?? '') ? (value as Model) : null;
}

/** The model of a kind for a task left on Default. Null leaves the Claude Code default. */
export function getDefaultModel(kind: ModelKind): Model | null {
  return toModel(getSetting(DEFAULT_MODEL_KEYS[kind]));
}

export function getAppSettings(): AppSettings {
  return {
    defaultModels: {
      research: getDefaultModel('research'),
      work: getDefaultModel('work'),
    },
  };
}

/** Sets the default model of a kind. Null goes back to the Claude Code default. */
export function setDefaultModel(kind: ModelKind, model: Model | null): AppSettings {
  setSetting(DEFAULT_MODEL_KEYS[kind], model);
  return getAppSettings();
}

/** The model a task uses for a kind: its own choice, otherwise the default of the settings. */
export function taskModel(projectId: string, taskId: string, kind: ModelKind): Model | null {
  return getModels(projectId, taskId)[kind] ?? getDefaultModel(kind);
}
