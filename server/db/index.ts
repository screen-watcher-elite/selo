import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_SETTINGS,
  getSettings,
  initSchema,
  saveSettings,
} from './schema';

const txDepthMap = new WeakMap<DatabaseSync, number>();

export type { DatabaseSync };
export { DEFAULT_SETTINGS, getSettings, initSchema, saveSettings };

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
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  initSchema(db);
  return db;
}

/**
 * Executes `fn` inside an atomic SQLite transaction (using SAVEPOINTs if nested).
 */
export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  const depth = txDepthMap.get(db) ?? 0;
  if (depth === 0) {
    db.exec('BEGIN IMMEDIATE');
  } else {
    db.exec(`SAVEPOINT sp_${depth}`);
  }
  txDepthMap.set(db, depth + 1);

  try {
    const result = fn();
    if (depth === 0) {
      db.exec('COMMIT');
    } else {
      db.exec(`RELEASE SAVEPOINT sp_${depth}`);
    }
    return result;
  } catch (err) {
    if (depth === 0) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure if connection is already closed or rolled back
      }
    } else {
      try {
        db.exec(`ROLLBACK TO SAVEPOINT sp_${depth}`);
        db.exec(`RELEASE SAVEPOINT sp_${depth}`);
      } catch {
        // Ignore savepoint rollback failure
      }
    }
    throw err;
  } finally {
    if (depth === 0) {
      txDepthMap.delete(db);
    } else {
      txDepthMap.set(db, depth);
    }
  }
}

export function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') {
    return fallback;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Formats a Date (default: now) as local `YYYY-MM-DD`.
 */
export function todayIso(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysIso(baseDateStr: string, deltaDays: number): string {
  const [y, m, d] = baseDateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  return todayIso(dt);
}

export function newId(): string {
  return crypto.randomUUID();
}

export function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

export function toInt(value: boolean | undefined | null): number {
  return value ? 1 : 0;
}
