import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import type { DatabaseSync } from 'node:sqlite';
import type { VaultFile } from '../../shared/types';
import { HttpError } from '../app';
import { newId, nowIso, parseJson, withTransaction } from '../db';
import { removeSearchIndex, syncSearchIndex } from '../db/search';

interface FileDbRow {
  id: string;
  original_name: string;
  stored_name: string;
  mime_type: string;
  size_bytes: number;
  category: string;
  description: string;
  tags: string;
  project_id: string | null;
  created_at: string;
}

function mapFile(row: FileDbRow): VaultFile {
  return {
    id: row.id,
    originalName: row.original_name,
    storedName: row.stored_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    category: row.category,
    description: row.description,
    tags: parseJson<string[]>(row.tags, []),
    projectId: row.project_id,
    createdAt: row.created_at,
  };
}

function normalizeTags(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((t) => String(t).trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      const parsed = parseJson<unknown>(trimmed, null);
      if (Array.isArray(parsed)) {
        return parsed.map((t) => String(t).trim()).filter(Boolean);
      }
    }
    return trimmed
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
  }
  return [];
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function resolveSafeUploadPath(uploadsDir: string, storedName: string): string {
  if (!storedName || storedName.includes('/') || storedName.includes('\\')) {
    throw new HttpError(400, 'Invalid stored file path');
  }
  const baseDir = path.resolve(uploadsDir);
  const targetPath = path.resolve(baseDir, storedName);
  const relative = path.relative(baseDir, targetPath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new HttpError(403, 'Access outside uploads directory is forbidden');
  }
  return targetPath;
}

function sanitizeHeaderFilename(name: string): string {
  return name.replace(/["\r\n\\/]/g, '_').trim() || 'download';
}

function syncFileFts(db: DatabaseSync, file: VaultFile): void {
  syncSearchIndex(
    db,
    'file',
    file.id,
    file.originalName,
    `${file.category} ${file.mimeType} ${file.description}`,
    file.tags,
  );
}

function safeUnlink(filePath: string): void {
  try {
    fs.unlinkSync(filePath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== 'ENOENT') {
      throw err;
    }
  }
}

export function createFilesRouter(db: DatabaseSync, uploadsDir: string): Router {
  const router = Router();
  const resolvedUploadsDir = path.resolve(uploadsDir);
  fs.mkdirSync(resolvedUploadsDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      fs.mkdirSync(resolvedUploadsDir, { recursive: true });
      cb(null, resolvedUploadsDir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(path.basename(file.originalname || '')).slice(0, 32);
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  });

  const upload = multer({
    storage,
    limits: { fileSize: 50 * 1024 * 1024 },
  });

  const handleSingleUpload = (req: Request, res: Response, next: NextFunction): void => {
    upload.single('file')(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }
      if (err instanceof multer.MulterError) {
        next(
          new HttpError(
            err.code === 'LIMIT_FILE_SIZE' ? 413 : 400,
            err.message,
          ),
        );
        return;
      }
      next(err);
    });
  };

  router.get('/', (req, res) => {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    if (category && category !== 'all') {
      clauses.push('category = ?');
      params.push(category);
    }

    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId.trim() : '';
    if (projectId) {
      clauses.push('project_id = ?');
      params.push(projectId);
    }

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search) {
      const pattern = `%${escapeLike(search)}%`;
      clauses.push(
        "(original_name LIKE ? ESCAPE '\\' OR mime_type LIKE ? ESCAPE '\\' OR category LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\')",
      );
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `
        SELECT * FROM files
        ${whereSql}
        ORDER BY created_at DESC
      `,
      )
      .all(...params) as unknown as FileDbRow[];

    res.json(rows.map(mapFile));
  });

  router.post('/upload', handleSingleUpload, (req, res) => {
    const uploaded = req.file;
    if (!uploaded) {
      throw new HttpError(400, 'File is required under field "file"');
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawProjectId =
      typeof body.projectId === 'string' ? body.projectId.trim() : '';
    const projectId =
      rawProjectId && rawProjectId !== 'null' && rawProjectId !== 'undefined'
        ? rawProjectId
        : null;

    try {
      if (projectId) {
        const proj = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
        if (!proj) {
          throw new HttpError(400, 'Referenced project does not exist');
        }
      }

      const id = newId();
      const now = nowIso();
      const originalName = uploaded.originalname || uploaded.filename;
      const mimeType = uploaded.mimetype || 'application/octet-stream';
      const sizeBytes = uploaded.size ?? 0;
      const category =
        typeof body.category === 'string' && body.category.trim()
          ? body.category.trim()
          : 'Documents';
      const description = typeof body.description === 'string' ? body.description.trim() : '';
      const tags = normalizeTags(body.tags);

      const created: VaultFile = {
        id,
        originalName,
        storedName: uploaded.filename,
        mimeType,
        sizeBytes,
        category,
        description,
        tags,
        projectId,
        createdAt: now,
      };

      withTransaction(db, () => {
        db.prepare(
          `
          INSERT INTO files (
            id, original_name, stored_name, mime_type, size_bytes,
            category, description, tags, project_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        ).run(
          id,
          created.originalName,
          created.storedName,
          created.mimeType,
          created.sizeBytes,
          created.category,
          created.description,
          JSON.stringify(created.tags),
          created.projectId,
          now,
        );
        syncFileFts(db, created);
      });

      res.status(201).json(created);
    } catch (err) {
      safeUnlink(uploaded.path);
      throw err;
    }
  });

  router.patch('/:id', (req, res) => {
    const row = db
      .prepare('SELECT * FROM files WHERE id = ?')
      .get(req.params.id) as FileDbRow | undefined;
    if (!row) {
      throw new HttpError(404, 'File not found');
    }

    const existing = mapFile(row);
    const body = (req.body ?? {}) as Record<string, unknown>;

    const category =
      body.category !== undefined && String(body.category).trim()
        ? String(body.category).trim()
        : existing.category;
    const description =
      body.description !== undefined ? String(body.description) : existing.description;
    const tags = body.tags !== undefined ? normalizeTags(body.tags) : existing.tags;
    const projectId =
      body.projectId !== undefined
        ? typeof body.projectId === 'string' && body.projectId.trim()
          ? body.projectId.trim()
          : null
        : existing.projectId;

    if (projectId) {
      const proj = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
      if (!proj) {
        throw new HttpError(400, 'Referenced project does not exist');
      }
    }

    const updated: VaultFile = {
      ...existing,
      category,
      description,
      tags,
      projectId,
    };

    withTransaction(db, () => {
      db.prepare(
        `
        UPDATE files
        SET category = ?, description = ?, tags = ?, project_id = ?
        WHERE id = ?
      `,
      ).run(
        updated.category,
        updated.description,
        JSON.stringify(updated.tags),
        updated.projectId,
        existing.id,
      );
      syncFileFts(db, updated);
    });

    res.json(updated);
  });

  const streamFile = (disposition: 'inline' | 'attachment') =>
    (req: Request, res: Response, next: NextFunction) => {
      const row = db
        .prepare('SELECT * FROM files WHERE id = ?')
        .get(req.params.id) as FileDbRow | undefined;
      if (!row) {
        throw new HttpError(404, 'File not found');
      }

      const file = mapFile(row);
      const targetPath = resolveSafeUploadPath(resolvedUploadsDir, file.storedName);

      if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
        throw new HttpError(404, 'Stored file missing on disk');
      }

      const safeName = sanitizeHeaderFilename(file.originalName);
      const encodedName = encodeURIComponent(file.originalName);

      res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `${disposition}; filename="${safeName}"; filename*=UTF-8''${encodedName}`,
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');

      const stream = fs.createReadStream(targetPath);
      stream.on('error', (err) => {
        if (!res.headersSent) {
          next(err);
        } else {
          res.destroy(err);
        }
      });
      stream.pipe(res);
    };

  router.get('/:id/content', streamFile('inline'));
  router.get('/:id/download', streamFile('attachment'));

  router.delete('/:id', (req, res) => {
    const row = db
      .prepare('SELECT * FROM files WHERE id = ?')
      .get(req.params.id) as FileDbRow | undefined;
    if (!row) {
      throw new HttpError(404, 'File not found');
    }

    const targetPath = resolveSafeUploadPath(resolvedUploadsDir, row.stored_name);

    withTransaction(db, () => {
      db.prepare('DELETE FROM files WHERE id = ?').run(row.id);
      removeSearchIndex(db, 'file', row.id);
    });

    safeUnlink(targetPath);
    res.json({ deleted: true, id: row.id });
  });

  return router;
}
