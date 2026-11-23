import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app';
import { initDb } from './db';
import { seedIfEmpty } from './db/seed';

const dataDir = path.resolve(process.cwd(), 'data');
const uploadsDir = path.join(dataDir, 'uploads');
const dbPath =
  process.env.DB_PATH || path.join(dataDir, 'self-manage.db');
const distDir = path.resolve(process.cwd(), 'dist');

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(uploadsDir, { recursive: true });

const db = initDb(dbPath);
seedIfEmpty(db);

const app = createApp(db, { dbPath, uploadsDir, distDir });
const port = Number(process.env.PORT || 3001);

const server = app.listen(port, () => {
  console.log(`Self-Manage API listening on http://localhost:${port}`);
});

function shutdown(signal: string): void {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(() => {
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
