import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_SETTINGS,
  getSettings,
  initSchema,
  saveSettings,
} from './schema';
import {
  addDaysIso,
  newId,
  nowIso,
  parseJson,
  todayIso,
  toBool,
  toInt,
  withTransaction,
} from './helpers';

export type { DatabaseSync };
export {
  DEFAULT_SETTINGS,
  getSettings,
  initSchema,
  saveSettings,
  addDaysIso,
  newId,
  nowIso,
  parseJson,
  todayIso,
  toBool,
  toInt,
  withTransaction,
};

/**
 * Opens or creates the SQLite database at `dbPath`, configures WAL + foreign keys,
 * and initializes all 18 tables, indexes, and the FTS5 virtual search table.
 */
export function initDb(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath, {
    timeout: 5000,
    readBigInts: false,
    enableForeignKeyConstraints: true,
  });

  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = FULL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  initSchema(db);
  return db;
}
