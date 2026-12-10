import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import type { Project } from '../shared/types';
import { findBacklogDir, runBacklogProjectCmd } from './backlog';
import {
  deleteProject,
  findProject,
  findProjectByPath,
  getSetting,
  insertProject,
  listSessionIds,
  setSetting,
  updateProjectPath,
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

/** Throws InvalidProjectError when the folder is not one the app can read a backlog from. */
async function checkProjectFolder(projectPath: string): Promise<void> {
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
}

/** Imports a folder that holds a Backlog.md backlog, or returns the project already imported from it. Throws InvalidProjectError when the folder has no backlog or the backlog CLI cannot read it. */
export async function importProject(folder: string): Promise<Project> {
  const projectPath = path.resolve(folder);
  const existing = findProjectByPath(projectPath);
  if (existing !== null) {
    return existing;
  }

  await checkProjectFolder(projectPath);

  const project = { id: randomUUID(), name: path.basename(projectPath), path: projectPath };
  insertProject(project);
  return project;
}

/** The folder where Claude Code keeps the session transcripts of agents that ran in this folder. */
function claudeSessionsDir(cwd: string): string {
  const configDir = process.env.CLAUDE_CONFIG_DIR ?? path.join(homedir(), '.claude');
  return path.join(configDir, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
}

/** Copies the session transcripts of the project's chats to where Claude Code looks for them from the new folder, so the chats resume after the move. A transcript that is missing is skipped. */
function copyClaudeSessions(projectId: string, oldPath: string, newPath: string): void {
  const from = claudeSessionsDir(oldPath);
  const to = claudeSessionsDir(newPath);
  if (from === to) {
    return;
  }

  for (const sessionId of listSessionIds(projectId)) {
    const source = path.join(from, `${sessionId}.jsonl`);
    const target = path.join(to, `${sessionId}.jsonl`);
    if (existsSync(source) && !existsSync(target)) {
      mkdirSync(to, { recursive: true });
      copyFileSync(source, target);
    }
  }
}

/** Points a project at another folder, for example after the folder moved, and renames it after that folder. Its tasks, chats and work log stay. Throws InvalidProjectError when the folder has no readable backlog or another project already uses it. */
export async function changeProjectFolder(projectId: string, folder: string): Promise<Project> {
  const project = getProject(projectId);
  const projectPath = path.resolve(folder);
  if (projectPath === project.path) {
    return project;
  }

  const other = findProjectByPath(projectPath);
  if (other !== null) {
    throw new InvalidProjectError(`The project ${other.name} already uses ${projectPath}`);
  }
  await checkProjectFolder(projectPath);

  copyClaudeSessions(project.id, project.path, projectPath);
  updateProjectPath(project.id, projectPath, path.basename(projectPath));
  return getProject(project.id);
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
