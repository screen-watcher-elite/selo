import type { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';

const txDepthMap = new WeakMap<DatabaseSync, number>();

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
