import { DatabaseSync } from 'node:sqlite';

let db: DatabaseSync;

export function open(path: string): DatabaseSync {
  db = new DatabaseSync(path);

  db.exec(`
    CREATE TABLE IF NOT EXISTS tasks(
      task_id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      research_model TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      deleted_at TEXT
    ) STRICT
   `);

  return db;
}

export function saveResearch(taskId: string, sessionId: string, model: string): void {
  const query = `INSERT INTO tasks (task_id, session_id, research_model, updated_at)
    VALUES(?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT (task_id)
      DO UPDATE SET session_id = excluded.session_id,
        research_model = excluded.research_model, updated_at = excluded.updated_at`;

  db.prepare(query).run(taskId, sessionId, model);
}
