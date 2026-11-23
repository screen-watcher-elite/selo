import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app';
import { initDb, todayIso, type DatabaseSync } from './db';
import { ensureDefaultSettings } from './db/seed';

const DAILY_BACKUP_REGEX = /^self-manage-\d{4}-\d{2}-\d{2}\.db$/;
const MAX_DAILY_BACKUPS = 7;

function createDailyBackupIfNeeded(db: DatabaseSync, dataDir: string): void {
  try {
    const backupsDir = path.join(dataDir, 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });

    const backupFile = `self-manage-${todayIso()}.db`;
    const backupPath = path.join(backupsDir, backupFile);
    if (!fs.existsSync(backupPath)) {
      const escapedPath = backupPath.replace(/'/g, "''");
      db.exec(`VACUUM INTO '${escapedPath}'`);
    }

    const dailyBackups = fs
      .readdirSync(backupsDir)
      .filter((name) => DAILY_BACKUP_REGEX.test(name))
      .sort();

    while (dailyBackups.length > MAX_DAILY_BACKUPS) {
      const oldest = dailyBackups.shift();
      if (oldest) {
        try {
          fs.unlinkSync(path.join(backupsDir, oldest));
        } catch {
          // Ignore non-fatal cleanup error
        }
      }
    }
  } catch (err) {
    console.warn('[backup] Unable to write daily SQLite snapshot:', err);
  }
}

const dataDir = path.resolve(process.cwd(), 'data');
const uploadsDir = path.join(dataDir, 'uploads');
const dbPath =
  process.env.DB_PATH || path.join(dataDir, 'self-manage.db');
const distDir = path.resolve(process.cwd(), 'dist');

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(uploadsDir, { recursive: true });

const db = initDb(dbPath);
ensureDefaultSettings(db);
createDailyBackupIfNeeded(db, dataDir);

const app = createApp(db, { dbPath, uploadsDir, distDir });
const port = Number(process.env.PORT || 3001);

const server = app.listen(port, () => {
  console.log(`Selo API listening on http://localhost:${port}`);
});

function shutdown(signal: string): void {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(() => {
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore checkpoint errors
    }
    try {
      db.close();
    } catch {
      // ignore close errors
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
