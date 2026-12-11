import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  ApprovedFolder,
  ConnectorGrant,
  ChatMessage,
  ChatSubject,
  Model,
  ModelKind,
  ProgressItem,
  Project,
  Run,
  TaskMerge,
  TaskModels,
  WorkLogAction,
  WorkLogEntry,
  WorkLogRecap,
} from '../shared/types';
import { MODELS } from '../shared/types';
import type { PlanReview } from './verdict';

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
  db.exec('BEGIN');
  try {
    createSchema();
    failInterruptedRuns();
    stopProgress();
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  return db;
}

// Creates the tables, after moving the chats of the first schema into the shared chat tables.
function createSchema(): void {
  // The task chat table of the first schema has the name of the shared one: move it aside first.
  const legacyTaskChat = hasTable('chat_messages') && hasColumn('chat_messages', 'task_id');
  if (legacyTaskChat) {
    db.exec('ALTER TABLE chat_messages RENAME TO legacy_task_chat_messages');
  }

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

    CREATE TABLE IF NOT EXISTS plan_reviews(
      project_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      plan_hash TEXT NOT NULL,
      verdict TEXT NOT NULL,
      reviewed_at TEXT DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (project_id, task_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS work_log(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      at TEXT NOT NULL,
      action TEXT NOT NULL,
      task_id TEXT,
      detail TEXT NOT NULL,
      error TEXT
    ) STRICT;

    CREATE TABLE IF NOT EXISTS chat_messages(
      project_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      id INTEGER NOT NULL,
      role TEXT NOT NULL,
      text TEXT NOT NULL,
      error TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (project_id, kind, subject_id, id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS task_merges(
      project_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      branch TEXT NOT NULL,
      commit_id TEXT NOT NULL,
      merged_at TEXT NOT NULL,
      PRIMARY KEY (project_id, task_id, commit_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS work_log_recaps(
      project_id TEXT NOT NULL,
      day TEXT NOT NULL,
      markdown TEXT NOT NULL,
      from_at TEXT NOT NULL,
      entry_count INTEGER NOT NULL,
      generated_at TEXT NOT NULL,
      PRIMARY KEY (project_id, day)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS chat_sessions(
      project_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (project_id, kind, subject_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS progress(
      project_id TEXT PRIMARY KEY,
      items TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS runs(
      project_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      run TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (project_id, task_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS chat_models(
      project_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      model TEXT NOT NULL,
      PRIMARY KEY (project_id, kind, subject_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS project_connectors(
      project_id TEXT NOT NULL,
      connector TEXT NOT NULL,
      account TEXT NOT NULL,
      operation TEXT NOT NULL,
      PRIMARY KEY (project_id, connector, account, operation)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS project_folders(
      project_id TEXT NOT NULL,
      path TEXT NOT NULL,
      added_at TEXT NOT NULL,
      PRIMARY KEY (project_id, path)
    ) STRICT;
  `);

  migrateChats();
  migratePlanChats();
  migratePlanApprovals();
  migrateWorkLogMilestones();
  migrateWorkLogEvents();
}

/** Adds the milestone column to the work log once, filled for the milestone chat messages logged before it. */
function migrateWorkLogMilestones(): void {
  if (hasColumn('work_log', 'milestone_id')) {
    return;
  }
  db.exec('ALTER TABLE work_log ADD COLUMN milestone_id TEXT');

  // Their detail reads `Asked the chat of milestone <id>: <message>`.
  const prefix = 'Asked the chat of milestone ';
  db.prepare(
    `UPDATE work_log
      SET milestone_id = substr(detail, ?, instr(detail, ':') - ?)
      WHERE action = 'chat' AND detail LIKE ? AND instr(detail, ':') > ?`,
  ).run(prefix.length + 1, prefix.length + 1, `${prefix}%`, prefix.length + 1);
}

/** Adds the cause and merge commit columns to the work log once. Older entries were all the user's, and keep no commit. */
function migrateWorkLogEvents(): void {
  if (!hasColumn('work_log', 'cause')) {
    db.exec(`ALTER TABLE work_log ADD COLUMN cause TEXT NOT NULL DEFAULT 'user'`);
  }
  if (!hasColumn('work_log', 'commit_id')) {
    db.exec('ALTER TABLE work_log ADD COLUMN commit_id TEXT');
  }
}

/** Copies the rows of the approval-only table into plan_reviews as approvals, then drops it. Does nothing once it is gone. */
function migratePlanApprovals(): void {
  if (!hasTable('plan_approvals')) {
    return;
  }
  db.exec(`INSERT OR IGNORE INTO plan_reviews (project_id, task_id, plan_hash, verdict, reviewed_at)
    SELECT project_id, task_id, plan_hash, 'approved', approved_at FROM plan_approvals`);
  db.exec('DROP TABLE plan_approvals');
}

/** Renames the stored chats of kind 'task' to 'plan' once: they were the plan chats of the review dialog, before plain task chats existed. */
function migratePlanChats(): void {
  const version = Number(db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
  if (version >= 1) {
    return;
  }
  db.exec("UPDATE chat_messages SET kind = 'plan' WHERE kind = 'task'");
  db.exec('PRAGMA user_version = 1');
}

function hasTable(table: string): boolean {
  const row = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table);
  return row !== undefined;
}

function hasColumn(table: string, column: string): boolean {
  const rows = db.prepare(`SELECT name FROM pragma_table_info(?)`).all(table);
  return rows.some((row) => row.name === column);
}

/** Copies the chats of the first schema, one table per kind of chat, into chat_messages and chat_sessions, then drops the old tables. Does nothing once they are gone. */
function migrateChats(): void {
  const copies: { table: string; insert: string }[] = [
    {
      table: 'legacy_task_chat_messages',
      insert: `INSERT INTO chat_messages (project_id, kind, subject_id, id, role, text, error, created_at)
        SELECT project_id, 'plan', task_id, id, role, text, error, created_at FROM legacy_task_chat_messages`,
    },
    {
      table: 'milestone_chat_messages',
      insert: `INSERT INTO chat_messages (project_id, kind, subject_id, id, role, text, error, created_at)
        SELECT project_id, 'milestone', milestone_id, id, role, text, error, created_at FROM milestone_chat_messages`,
    },
    {
      table: 'project_chat_messages',
      insert: `INSERT INTO chat_messages (project_id, kind, subject_id, id, role, text, error, created_at)
        SELECT project_id, 'project', project_id, id, role, text, error, created_at FROM project_chat_messages`,
    },
    {
      table: 'milestone_sessions',
      insert: `INSERT INTO chat_sessions (project_id, kind, subject_id, session_id, updated_at)
        SELECT project_id, 'milestone', milestone_id, session_id, updated_at FROM milestone_sessions`,
    },
    {
      table: 'project_sessions',
      insert: `INSERT INTO chat_sessions (project_id, kind, subject_id, session_id, updated_at)
        SELECT project_id, 'project', project_id, session_id, updated_at FROM project_sessions`,
    },
  ];

  for (const copy of copies) {
    if (hasTable(copy.table)) {
      db.exec(copy.insert);
      db.exec(`DROP TABLE ${copy.table}`);
    }
  }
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

/** Points a project at another folder and renames it after that folder. */
export function updateProjectPath(projectId: string, path: string, name: string): void {
  db.prepare('UPDATE projects SET path = ?, name = ? WHERE id = ?').run(path, name, projectId);
}

/** The ids of every agent session a chat of the project can resume: research sessions and chat sessions. */
export function listSessionIds(projectId: string): string[] {
  const rows = db
    .prepare(
      `SELECT session_id FROM task_sessions WHERE project_id = ?
        UNION SELECT session_id FROM chat_sessions WHERE project_id = ? AND session_id != ''`,
    )
    .all(projectId, projectId);
  return rows.map((row) => String(row.session_id));
}

/** Deletes a project and everything the app stored about its tasks. */
export function deleteProject(projectId: string): void {
  const tables = [
    'projects',
    'task_sessions',
    'task_models',
    'plan_reviews',
    'work_log',
    'chat_messages',
    'chat_sessions',
    'chat_models',
    'task_merges',
    'work_log_recaps',
    'progress',
    'runs',
    'project_folders',
    'project_connectors',
  ];
  for (const table of tables) {
    const column = table === 'projects' ? 'id' : 'project_id';
    db.prepare(`DELETE FROM ${table} WHERE ${column} = ?`).run(projectId);
  }
}

// Progress card.

/** The progress card lines of a project, in no particular order. */
export function getProgress(projectId: string): ProgressItem[] {
  const row = db.prepare('SELECT items FROM progress WHERE project_id = ?').get(projectId);
  if (row === undefined) {
    return [];
  }
  return JSON.parse(String(row.items)) as ProgressItem[];
}

export function saveProgress(projectId: string, items: ProgressItem[]): void {
  db.prepare(
    'INSERT INTO progress (project_id, items) VALUES (?, ?) ON CONFLICT (project_id) DO UPDATE SET items = excluded.items',
  ).run(projectId, JSON.stringify(items));
}

// Sequences and chat answers live in memory only, so a line still running when the app quit shows as stopped. A run shows as failed, with why.
function stopProgress(): void {
  const rows = db.prepare('SELECT project_id, items FROM progress').all();
  for (const row of rows) {
    const items = JSON.parse(String(row.items)) as ProgressItem[];
    saveProgress(String(row.project_id), items.map(stopItem));
  }
}

function stopItem(item: ProgressItem): ProgressItem {
  if (item.kind === 'run' && item.run.state === 'running') {
    return { ...item, run: appClosedRun(item.run) };
  }
  if (item.kind === 'sequence' && item.sequence.state === 'running') {
    return { ...item, sequence: { ...item.sequence, state: 'stopped' } };
  }
  if (item.kind === 'chat' && item.answering) {
    return { ...item, answering: false, activity: null };
  }
  return item;
}

// Runs.

/** The error of a run that the app ended, with the reason and the agent's last step. */
export function endedByAppError(reason: string, step: string): string {
  const lastStep = step.trim();
  return lastStep === '' ? `${reason}.` : `${reason}. Last step: ${lastStep}`;
}

/** A running run failed because the app closed under it. One the user asked to stop counts as stopped. */
function appClosedRun(run: Run): Run {
  if (run.stopRequested) {
    return { ...run, state: 'stopped', ask: null };
  }
  const error = endedByAppError('The app closed while the agent was running', run.step);
  return { ...run, state: 'failed', error, ask: null };
}

/** Saves the last run of a task, replacing the one before. */
export function saveRun(run: Run): void {
  const query = `INSERT INTO runs (project_id, task_id, run, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (project_id, task_id) DO UPDATE SET run = excluded.run, updated_at = excluded.updated_at`;
  db.prepare(query).run(
    run.projectId,
    run.taskId,
    JSON.stringify(run.ask?.kind === 'connector' ? { ...run, ask: null } : run),
    new Date().toISOString(),
  );
}

/** The saved last run of each task of a project. */
export function listSavedRuns(projectId: string): Run[] {
  const rows = db.prepare('SELECT run FROM runs WHERE project_id = ?').all(projectId);
  // Runs saved before agent questions have no ask, those of the first folder requests an askedFolder, and those before run ids no id, start time or stop request.
  return rows.map((row) => {
    const { askedFolder: _old, ...run } = JSON.parse(String(row.run)) as Partial<Run> &
      Omit<Run, 'id' | 'startedAt' | 'stopRequested'> & { askedFolder?: unknown };
    return {
      ...run,
      id: run.id ?? randomUUID(),
      startedAt: run.startedAt ?? null,
      stopRequested: run.stopRequested ?? false,
      ask: run.ask ?? null,
    };
  });
}

// A run still running at open had its agent killed with the app, which never logged its end: fail it and log why.
function failInterruptedRuns(): void {
  const rows = db.prepare('SELECT run FROM runs').all();
  for (const row of rows) {
    const run = JSON.parse(String(row.run)) as Run;
    if (run.state !== 'running') {
      continue;
    }

    const failed = appClosedRun(run);
    saveRun(failed);
    saveWorkLogEntry({
      projectId: failed.projectId,
      at: new Date().toISOString(),
      action: 'runEnded',
      taskId: failed.taskId,
      milestoneId: null,
      detail: runEndedDetail(failed),
      error: failed.error,
      cause: 'user',
      commit: null,
    });
  }
}

const RUN_NAMES: Record<Run['kind'], string> = { research: 'Research', work: 'Work' };

/** What the work log says when a run ends, for example `Work failed`. */
export function runEndedDetail(run: Run): string {
  return `${RUN_NAMES[run.kind]} ${run.state}`;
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

  // A plan chat cleared before this research resumes the new research session again.
  db.prepare(
    "DELETE FROM chat_sessions WHERE project_id = ? AND kind = 'plan' AND subject_id = ?",
  ).run(projectId, taskId);
}

/** Saves the session a chat started on a task that had none. The research model stays as it is. */
export function saveTaskChatSession(projectId: string, taskId: string, sessionId: string): void {
  const query = `INSERT INTO task_sessions (project_id, task_id, session_id, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT (project_id, task_id)
      DO UPDATE SET session_id = excluded.session_id, updated_at = excluded.updated_at`;

  db.prepare(query).run(projectId, taskId, sessionId);
}

// The session of a chat cleared before its next answer. Its row marks a plan chat that no longer resumes the research session.
const CLEARED_SESSION = '';

/** The row of a chat in chat_sessions, undefined when it has none. */
function chatSessionRow(projectId: string, subject: ChatSubject): string | undefined {
  const row = db
    .prepare(
      'SELECT session_id FROM chat_sessions WHERE project_id = ? AND kind = ? AND subject_id = ?',
    )
    .get(projectId, subject.kind, subject.id);
  return row === undefined ? undefined : String(row.session_id);
}

/** The agent session of a chat, null before its first answer or after it was cleared. A plan chat has one only once cleared: before that it resumes the session of its task, in task_sessions. */
export function getChatSession(projectId: string, subject: ChatSubject): string | null {
  const sessionId = chatSessionRow(projectId, subject);
  return sessionId === undefined || sessionId === CLEARED_SESSION ? null : sessionId;
}

/** True when a plan chat was cleared since the last research run of its task, so it keeps a session of its own. */
export function hasOwnPlanSession(projectId: string, taskId: string): boolean {
  return chatSessionRow(projectId, { kind: 'plan', id: taskId }) !== undefined;
}

export function saveChatSession(projectId: string, subject: ChatSubject, sessionId: string): void {
  const query = `INSERT INTO chat_sessions (project_id, kind, subject_id, session_id, updated_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT (project_id, kind, subject_id)
      DO UPDATE SET session_id = excluded.session_id, updated_at = excluded.updated_at`;

  db.prepare(query).run(projectId, subject.kind, subject.id, sessionId);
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

// Chat models.

/** The model a chat chose for itself, null when it uses the default. */
export function getChatModel(projectId: string, subject: ChatSubject): Model | null {
  const row = db
    .prepare('SELECT model FROM chat_models WHERE project_id = ? AND kind = ? AND subject_id = ?')
    .get(projectId, subject.kind, subject.id);
  const model = row === undefined ? null : String(row.model);
  return (MODELS as readonly string[]).includes(model ?? '') ? (model as Model) : null;
}

/** Sets the model of a chat. Null goes back to the default and deletes the row. */
export function setChatModel(projectId: string, subject: ChatSubject, model: Model | null): void {
  if (model === null) {
    db.prepare('DELETE FROM chat_models WHERE project_id = ? AND kind = ? AND subject_id = ?').run(
      projectId,
      subject.kind,
      subject.id,
    );
    return;
  }

  const query = `INSERT INTO chat_models (project_id, kind, subject_id, model)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (project_id, kind, subject_id) DO UPDATE SET model = excluded.model`;
  db.prepare(query).run(projectId, subject.kind, subject.id, model);
}

// Plan reviews.

/** Task id, upper case, to the last verdict on its plan and the hash of the plan it was given on, for every reviewed task of a project. */
export function listPlanReviews(projectId: string): Map<string, PlanReview> {
  const rows = db
    .prepare('SELECT task_id, plan_hash, verdict FROM plan_reviews WHERE project_id = ?')
    .all(projectId);

  const reviews = new Map<string, PlanReview>();
  for (const row of rows) {
    const verdict = row.verdict === 'approved' ? 'approved' : 'disapproved';
    reviews.set(String(row.task_id).toUpperCase(), { planHash: String(row.plan_hash), verdict });
  }
  return reviews;
}

/** Saves the verdict on a task's plan, replacing the previous one. */
export function savePlanReview(projectId: string, taskId: string, review: PlanReview): void {
  const query = `INSERT INTO plan_reviews (project_id, task_id, plan_hash, verdict, reviewed_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT (project_id, task_id)
      DO UPDATE SET plan_hash = excluded.plan_hash, verdict = excluded.verdict,
        reviewed_at = excluded.reviewed_at`;
  db.prepare(query).run(projectId, taskId.toUpperCase(), review.planHash, review.verdict);
}

// Merges.

/** Records the merge commit of a task branch. */
export function saveMerge(projectId: string, merge: TaskMerge): void {
  const query = `INSERT OR REPLACE INTO task_merges (project_id, task_id, branch, commit_id, merged_at)
    VALUES (?, ?, ?, ?, ?)`;
  db.prepare(query).run(
    projectId,
    merge.taskId.toUpperCase(),
    merge.branch,
    merge.commit,
    merge.mergedAt,
  );
}

/** The recorded merges of a task, newest first. */
export function listMerges(projectId: string, taskId: string): TaskMerge[] {
  const rows = db
    .prepare(
      `SELECT task_id, branch, commit_id, merged_at FROM task_merges
        WHERE project_id = ? AND task_id = ? ORDER BY merged_at DESC`,
    )
    .all(projectId, taskId.toUpperCase());
  return rows.map(toMerge);
}

/** The newest recorded merge of a task, null when it was never merged by the app. */
export function lastMerge(projectId: string, taskId: string): TaskMerge | null {
  return listMerges(projectId, taskId)[0] ?? null;
}

/** The recorded merge of a task with that merge commit, null when the task has none. */
export function findMerge(projectId: string, taskId: string, commit: string): TaskMerge | null {
  const merges = listMerges(projectId, taskId);
  return merges.find((merge) => merge.commit === commit) ?? null;
}

function toMerge(row: Record<string, unknown>): TaskMerge {
  return {
    taskId: String(row.task_id),
    branch: String(row.branch),
    commit: String(row.commit_id),
    mergedAt: String(row.merged_at),
  };
}

// Work log.

/** The most entries the work log of a project returns. */
const WORK_LOG_LIMIT = 500;

/** Saves an entry of the work log and returns it with its id. */
export function saveWorkLogEntry(entry: Omit<WorkLogEntry, 'id'>): WorkLogEntry {
  const query = `INSERT INTO work_log
    (project_id, at, action, task_id, milestone_id, detail, error, cause, commit_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  const result = db
    .prepare(query)
    .run(
      entry.projectId,
      entry.at,
      entry.action,
      entry.taskId,
      entry.milestoneId,
      entry.detail,
      entry.error,
      entry.cause,
      entry.commit,
    );
  return { ...entry, id: Number(result.lastInsertRowid) };
}

/** The last entries of a project's work log, newest first. */
export function listWorkLog(projectId: string): WorkLogEntry[] {
  const query = `SELECT * FROM work_log WHERE project_id = ? ORDER BY id DESC LIMIT ?`;
  const rows = db.prepare(query).all(projectId, WORK_LOG_LIMIT);
  return rows.map(toWorkLogEntry);
}

/** Every entry of a project's work log at or after `since`, an ISO 8601 time, oldest first. */
export function listWorkLogSince(projectId: string, since: string): WorkLogEntry[] {
  const query = `SELECT * FROM work_log WHERE project_id = ? AND at >= ? ORDER BY id ASC`;
  const rows = db.prepare(query).all(projectId, since);
  return rows.map(toWorkLogEntry);
}

/** The time of the newest entry of a project's work log before `before`, an ISO 8601 time, or null when there is none. */
export function lastWorkLogTimeBefore(projectId: string, before: string): string | null {
  const query = `SELECT max(at) AS at FROM work_log WHERE project_id = ? AND at < ?`;
  const row = db.prepare(query).get(projectId, before) as { at: string | null } | undefined;
  return row?.at ?? null;
}

/** The stored daily recap of a project for `day`, a local `YYYY-MM-DD` date, or null when none was written that day. */
export function getWorkLogRecap(projectId: string, day: string): WorkLogRecap | null {
  const query = `SELECT * FROM work_log_recaps WHERE project_id = ? AND day = ?`;
  const row = db.prepare(query).get(projectId, day);
  if (row === undefined) {
    return null;
  }

  return {
    markdown: String(row.markdown),
    from: String(row.from_at),
    entryCount: Number(row.entry_count),
    generatedAt: String(row.generated_at),
  };
}

/** Stores the daily recap of a project for `day`, a local `YYYY-MM-DD` date, replacing the one of that day. */
export function saveWorkLogRecap(projectId: string, day: string, recap: WorkLogRecap): void {
  const query = `INSERT OR REPLACE INTO work_log_recaps
    (project_id, day, markdown, from_at, entry_count, generated_at) VALUES (?, ?, ?, ?, ?, ?)`;
  db.prepare(query).run(
    projectId,
    day,
    recap.markdown ?? '',
    recap.from,
    recap.entryCount,
    recap.generatedAt,
  );
}

/** Every entry of the work log on one task, newest first. */
export function listTaskWorkLog(projectId: string, taskId: string): WorkLogEntry[] {
  const query = `SELECT * FROM work_log WHERE project_id = ? AND upper(task_id) = ? ORDER BY id DESC`;
  const rows = db.prepare(query).all(projectId, taskId.toUpperCase());
  return rows.map(toWorkLogEntry);
}

function toWorkLogEntry(row: Record<string, unknown>): WorkLogEntry {
  return {
    id: Number(row.id),
    projectId: String(row.project_id),
    at: String(row.at),
    action: String(row.action) as WorkLogAction,
    taskId: row.task_id === null ? null : String(row.task_id),
    milestoneId: row.milestone_id === null ? null : String(row.milestone_id),
    detail: String(row.detail),
    error: row.error === null ? null : String(row.error),
    cause: row.cause === 'sequence' ? 'sequence' : 'user',
    commit: row.commit_id === null ? null : String(row.commit_id),
  };
}

// Chat messages.

export function listChatMessages(projectId: string, subject: ChatSubject): ChatMessage[] {
  const query = `SELECT id, role, text, error FROM chat_messages
    WHERE project_id = ? AND kind = ? AND subject_id = ? ORDER BY id`;
  const rows = db.prepare(query).all(projectId, subject.kind, subject.id);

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
  const query = `INSERT INTO chat_messages (project_id, kind, subject_id, id, role, text, error)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (project_id, kind, subject_id, id)
      DO UPDATE SET text = excluded.text, error = excluded.error`;
  db.prepare(query).run(
    projectId,
    subject.kind,
    subject.id,
    message.id,
    message.role,
    message.text,
    message.error,
  );
}

/** Deletes the messages and the session of a chat, so its next message starts a new session. A plan chat stops resuming the research session. Its model stays. */
export function clearChat(projectId: string, subject: ChatSubject): void {
  db.exec('BEGIN');
  try {
    db.prepare(
      'DELETE FROM chat_messages WHERE project_id = ? AND kind = ? AND subject_id = ?',
    ).run(projectId, subject.kind, subject.id);
    saveChatSession(projectId, subject, CLEARED_SESSION);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

// Approved folders. Only FolderAccess reads and writes them.

/** The folders the user approved for the agents of a project, oldest first. */
export function listProjectFolders(projectId: string): ApprovedFolder[] {
  const rows = db
    .prepare(
      'SELECT path, added_at FROM project_folders WHERE project_id = ? ORDER BY added_at, path',
    )
    .all(projectId);
  return rows.map((row) => ({ path: String(row.path), addedAt: String(row.added_at) }));
}

/** Saves an approved folder of a project. A folder approved before keeps its first date. */
export function addProjectFolder(projectId: string, path: string): void {
  db.prepare(
    'INSERT INTO project_folders (project_id, path, added_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
  ).run(projectId, path, new Date().toISOString());
}

export function removeProjectFolder(projectId: string, path: string): void {
  db.prepare('DELETE FROM project_folders WHERE project_id = ? AND path = ?').run(projectId, path);
}

export function listConnectorGrants(projectId: string): ConnectorGrant[] {
  const rows = db
    .prepare(
      'SELECT connector, account, operation FROM project_connectors WHERE project_id = ? ORDER BY connector, account, operation',
    )
    .all(projectId);
  return rows.map((row) => ({
    connector: String(row.connector),
    account: String(row.account),
    operation: String(row.operation),
  }));
}

export function rememberConnector(projectId: string, grant: ConnectorGrant): void {
  db.prepare(
    'INSERT INTO project_connectors (project_id, connector, account, operation) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
  ).run(projectId, grant.connector, grant.account, grant.operation);
}

export function revokeConnector(projectId: string, grant: ConnectorGrant): ConnectorGrant[] {
  db.prepare(
    'DELETE FROM project_connectors WHERE project_id = ? AND connector = ? AND account = ? AND operation = ?',
  ).run(projectId, grant.connector, grant.account, grant.operation);
  return listConnectorGrants(projectId);
}
