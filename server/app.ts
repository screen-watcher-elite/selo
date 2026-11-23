import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { nowIso } from './db';

export interface CreateAppOptions {
  dbPath?: string;
  uploadsDir?: string;
  distDir?: string;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'HttpError';
  }
}

export function createApp(
  db: DatabaseSync,
  options: CreateAppOptions = {},
): express.Express {
  const app = express();
  const uploadsDir =
    options.uploadsDir ?? path.resolve(process.cwd(), 'data', 'uploads');
  const distDir = options.distDir ?? path.resolve(process.cwd(), 'dist');

  fs.mkdirSync(uploadsDir, { recursive: true });

  app.use(cors());
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Attach shared database & path context for downstream routers
  app.locals.db = db;
  app.locals.dbPath = options.dbPath ?? '';
  app.locals.uploadsDir = uploadsDir;

  // Healthcheck
  app.get('/api/health', (_req: Request, res: Response) => {
    try {
      db.prepare('SELECT 1 AS ok').get();
      res.json({
        ok: true,
        status: 'healthy',
        timestamp: nowIso(),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        status: 'error',
        error: err instanceof Error ? err.message : 'Database check failed',
      });
    }
  });

  // -------------------------------------------------------------------------
  // Stage 3 feature routers will be mounted below:
  // e.g. app.use('/api/settings', createSettingsRouter(db, options))
  // -------------------------------------------------------------------------

  // Ensure unmatched /api/* endpoints always return JSON 404 rather than SPA HTML
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Serve built frontend static assets and SPA fallback when dist/ exists
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api')) {
        return next();
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        return res.sendFile(indexFile);
      }
      return next();
    });
  }

  // Centralized JSON error handler
  app.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      const status =
        err instanceof HttpError
          ? err.status
          : typeof (err as { status?: unknown })?.status === 'number'
            ? (err as { status: number }).status
            : typeof (err as { statusCode?: unknown })?.statusCode === 'number'
              ? (err as { statusCode: number }).statusCode
              : 500;

      const message =
        err instanceof Error ? err.message : 'Internal server error';

      if (status >= 500) {
        console.error('[server error]', err);
      }
      res.status(status).json({ error: message });
    },
  );

  return app;
}
