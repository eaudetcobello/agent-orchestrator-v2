import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import path from 'node:path';
import type { Project } from '../shared/types';
import { findBacklogDir, runBacklogProjectCmd } from './backlog';
import {
  deleteProject,
  findProject,
  findProjectByPath,
  getSetting,
  insertProject,
  setSetting,
} from './db';

const SELECTED_PROJECT = 'selectedProject';

/** Thrown when a folder cannot be imported. The message is safe to show to the user. */
export class InvalidProjectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidProjectError';
  }
}

/** The project with this id. Throws when the app does not know it. */
export function getProject(projectId: string): Project {
  const project = findProject(projectId);
  if (project === null) {
    throw new Error(`Unknown project ${projectId}`);
  }
  return project;
}

/** Imports a folder that holds a Backlog.md backlog, or returns the project already imported from it. Throws InvalidProjectError when the folder has no backlog or the backlog CLI cannot read it. */
export async function importProject(folder: string): Promise<Project> {
  const projectPath = path.resolve(folder);
  const existing = findProjectByPath(projectPath);
  if (existing !== null) {
    return existing;
  }

  if (!statSync(projectPath, { throwIfNoEntry: false })?.isDirectory()) {
    throw new InvalidProjectError(`Not a folder: ${projectPath}`);
  }
  if (findBacklogDir(projectPath) === null) {
    throw new InvalidProjectError(
      `No backlog/ or .backlog/ folder with a config.yml in ${projectPath}`,
    );
  }

  try {
    await runBacklogProjectCmd(projectPath, 'task', 'list', '--json');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new InvalidProjectError(`The backlog CLI cannot read this project: ${message}`);
  }

  const project = { id: randomUUID(), name: path.basename(projectPath), path: projectPath };
  insertProject(project);
  return project;
}

/** Forgets a project and what the app stored about its tasks. Files on disk stay. */
export function removeProject(projectId: string): void {
  deleteProject(projectId);
  if (getSelectedProjectId() === projectId) {
    setSetting(SELECTED_PROJECT, null);
  }
}

/** The project selected when the app last ran, null when none is or its folder is gone. */
export function getSelectedProjectId(): string | null {
  const projectId = getSetting(SELECTED_PROJECT);
  if (projectId === null) {
    return null;
  }

  const project = findProject(projectId);
  if (project === null || findBacklogDir(project.path) === null) {
    return null;
  }
  return projectId;
}

export function setSelectedProjectId(projectId: string): void {
  setSetting(SELECTED_PROJECT, projectId);
}
