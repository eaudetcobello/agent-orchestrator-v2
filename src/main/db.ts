import { DatabaseSync } from 'node:sqlite';
import type {
  ChatMessage,
  ChatSubject,
  Model,
  ModelKind,
  Project,
  TaskModels,
} from '../shared/types';
import { MODELS } from '../shared/types';

let db: DatabaseSync;

/** The agent session of a task: the research run that wrote its plan, resumed by its chat. */
export type TaskSession = {
  projectId: string;
  taskId: string;
  sessionId: string;
  /** The model of the research run, null when the chat started the session. */
  researchModel: string | null;
};

export function open(path: string): DatabaseSync {
  db = new DatabaseSync(path);

  db.exec(`
    CREATE TABLE IF NOT EXISTS projects(
      id TEXT PRIMARY KEY,
      path TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    ) STRICT;

    CREATE TABLE IF NOT EXISTS settings(
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS task_sessions(
      project_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      research_model TEXT,
      updated_at TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (project_id, task_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS task_models(
      project_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      research_model TEXT,
      work_model TEXT,
      PRIMARY KEY (project_id, task_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS chat_messages(
      project_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      id INTEGER NOT NULL,
      role TEXT NOT NULL,
      text TEXT NOT NULL,
      error TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (project_id, task_id, id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS milestone_chat_messages(
      project_id TEXT NOT NULL,
      milestone_id TEXT NOT NULL,
      id INTEGER NOT NULL,
      role TEXT NOT NULL,
      text TEXT NOT NULL,
      error TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (project_id, milestone_id, id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS project_chat_messages(
      project_id TEXT NOT NULL,
      id INTEGER NOT NULL,
      role TEXT NOT NULL,
      text TEXT NOT NULL,
      error TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (project_id, id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS project_sessions(
      project_id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS milestone_sessions(
      project_id TEXT NOT NULL,
      milestone_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (project_id, milestone_id)
    ) STRICT;
  `);

  return db;
}

// Projects.

export function listProjects(): Project[] {
  const rows = db.prepare('SELECT id, name, path FROM projects ORDER BY name COLLATE NOCASE').all();
  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    path: String(row.path),
  }));
}

export function findProject(projectId: string): Project | null {
  const row = db.prepare('SELECT id, name, path FROM projects WHERE id = ?').get(projectId);
  if (row === undefined) {
    return null;
  }
  return { id: String(row.id), name: String(row.name), path: String(row.path) };
}

export function findProjectByPath(path: string): Project | null {
  const row = db.prepare('SELECT id FROM projects WHERE path = ?').get(path);
  return row === undefined ? null : findProject(String(row.id));
}

export function insertProject(project: Project): void {
  db.prepare('INSERT INTO projects (id, path, name) VALUES (?, ?, ?)').run(
    project.id,
    project.path,
    project.name,
  );
}

/** Deletes a project and everything the app stored about its tasks. */
export function deleteProject(projectId: string): void {
  const tables = [
    'projects',
    'task_sessions',
    'task_models',
    'chat_messages',
    'milestone_chat_messages',
    'milestone_sessions',
    'project_chat_messages',
    'project_sessions',
  ];
  for (const table of tables) {
    const column = table === 'projects' ? 'id' : 'project_id';
    db.prepare(`DELETE FROM ${table} WHERE ${column} = ?`).run(projectId);
  }
}

// Settings.

export function getSetting(key: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row === undefined ? null : String(row.value);
}

export function setSetting(key: string, value: string | null): void {
  if (value === null) {
    db.prepare('DELETE FROM settings WHERE key = ?').run(key);
    return;
  }
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

// Task sessions.

/** Saves the session of a research run and the model that wrote the plan. */
export function saveResearch(
  projectId: string,
  taskId: string,
  sessionId: string,
  model: string,
): void {
  const query = `INSERT INTO task_sessions (project_id, task_id, session_id, research_model, updated_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT (project_id, task_id)
      DO UPDATE SET session_id = excluded.session_id,
        research_model = excluded.research_model, updated_at = excluded.updated_at`;

  db.prepare(query).run(projectId, taskId, sessionId, model);
}

/** Saves the session a chat started on a task that had none. The research model stays as it is. */
export function saveChatSession(projectId: string, taskId: string, sessionId: string): void {
  const query = `INSERT INTO task_sessions (project_id, task_id, session_id, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT (project_id, task_id)
      DO UPDATE SET session_id = excluded.session_id, updated_at = excluded.updated_at`;

  db.prepare(query).run(projectId, taskId, sessionId);
}

/** The agent session of a milestone chat, null before its first answer. */
export function getMilestoneSession(projectId: string, milestoneId: string): string | null {
  const row = db
    .prepare('SELECT session_id FROM milestone_sessions WHERE project_id = ? AND milestone_id = ?')
    .get(projectId, milestoneId);
  return row === undefined ? null : String(row.session_id);
}

export function saveMilestoneSession(
  projectId: string,
  milestoneId: string,
  sessionId: string,
): void {
  const query = `INSERT INTO milestone_sessions (project_id, milestone_id, session_id, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT (project_id, milestone_id)
      DO UPDATE SET session_id = excluded.session_id, updated_at = excluded.updated_at`;

  db.prepare(query).run(projectId, milestoneId, sessionId);
}

/** The agent session of the project chat, null before its first answer. */
export function getProjectSession(projectId: string): string | null {
  const row = db
    .prepare('SELECT session_id FROM project_sessions WHERE project_id = ?')
    .get(projectId);
  return row === undefined ? null : String(row.session_id);
}

export function saveProjectSession(projectId: string, sessionId: string): void {
  const query = `INSERT INTO project_sessions (project_id, session_id, updated_at)
    VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT (project_id)
      DO UPDATE SET session_id = excluded.session_id, updated_at = excluded.updated_at`;

  db.prepare(query).run(projectId, sessionId);
}

export function getTaskSession(projectId: string, taskId: string): TaskSession | null {
  const row = db
    .prepare('SELECT * FROM task_sessions WHERE project_id = ? AND task_id = ?')
    .get(projectId, taskId);
  if (row === undefined) {
    return null;
  }

  return {
    projectId: String(row.project_id),
    taskId: String(row.task_id),
    sessionId: String(row.session_id),
    researchModel: row.research_model === null ? null : String(row.research_model),
  };
}

// Task models.

function toModel(value: unknown): Model | null {
  return (MODELS as readonly unknown[]).includes(value) ? (value as Model) : null;
}

/** The model choices of every task of a project that has one. */
export function listModels(projectId: string): Record<string, TaskModels> {
  const rows = db.prepare('SELECT * FROM task_models WHERE project_id = ?').all(projectId);
  const models: Record<string, TaskModels> = {};
  for (const row of rows) {
    models[String(row.task_id)] = {
      research: toModel(row.research_model),
      work: toModel(row.work_model),
    };
  }
  return models;
}

export function getModels(projectId: string, taskId: string): TaskModels {
  return listModels(projectId)[taskId] ?? { research: null, work: null };
}

/** Sets the model of one kind for a task. A task with both models at the default has no row. */
export function setModel(
  projectId: string,
  taskId: string,
  kind: ModelKind,
  model: Model | null,
): TaskModels {
  const models = { ...getModels(projectId, taskId), [kind]: model };

  if (models.research === null && models.work === null) {
    db.prepare('DELETE FROM task_models WHERE project_id = ? AND task_id = ?').run(
      projectId,
      taskId,
    );
    return models;
  }

  const query = `INSERT INTO task_models (project_id, task_id, research_model, work_model)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (project_id, task_id)
      DO UPDATE SET research_model = excluded.research_model, work_model = excluded.work_model`;
  db.prepare(query).run(projectId, taskId, models.research, models.work);
  return models;
}

// Chat messages.

/** The table that holds the messages of a chat subject, and the columns and values that name its conversation. */
type MessagesKey = { table: string; columns: string[]; values: string[] };

function messagesKey(projectId: string, subject: ChatSubject): MessagesKey {
  switch (subject.kind) {
    case 'task':
      return {
        table: 'chat_messages',
        columns: ['project_id', 'task_id'],
        values: [projectId, subject.id],
      };
    case 'milestone':
      return {
        table: 'milestone_chat_messages',
        columns: ['project_id', 'milestone_id'],
        values: [projectId, subject.id],
      };
    case 'project':
      return { table: 'project_chat_messages', columns: ['project_id'], values: [projectId] };
  }
}

export function listChatMessages(projectId: string, subject: ChatSubject): ChatMessage[] {
  const { table, columns, values } = messagesKey(projectId, subject);
  const where = columns.map((column) => `${column} = ?`).join(' AND ');
  const rows = db
    .prepare(`SELECT id, role, text, error FROM ${table} WHERE ${where} ORDER BY id`)
    .all(...values);

  return rows.map((row) => ({
    id: Number(row.id),
    role: row.role === 'user' ? 'user' : 'assistant',
    text: String(row.text),
    error: row.error === null ? null : String(row.error),
  }));
}

export function saveChatMessage(
  projectId: string,
  subject: ChatSubject,
  message: ChatMessage,
): void {
  const { table, columns, values } = messagesKey(projectId, subject);
  const key = columns.join(', ');
  const placeholders = columns.map(() => '?').join(', ');
  const query = `INSERT INTO ${table} (${key}, id, role, text, error)
    VALUES (${placeholders}, ?, ?, ?, ?)
    ON CONFLICT (${key}, id)
      DO UPDATE SET text = excluded.text, error = excluded.error`;
  db.prepare(query).run(...values, message.id, message.role, message.text, message.error);
}
