import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { Bookmark } from '../../shared/types';
import { HttpError } from '../app';
import { newId, nowIso, parseJson, toBool, toInt, withTransaction } from '../db';
import { removeSearchIndex, syncSearchIndex } from '../db/search';

interface BookmarkDbRow {
  id: string;
  title: string;
  url: string;
  description: string;
  category: string;
  tags: string;
  project_id: string | null;
  is_pinned: number;
  is_read: number;
  created_at: string;
  updated_at: string;
}

function mapBookmark(row: BookmarkDbRow): Bookmark {
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    description: row.description,
    category: row.category,
    tags: parseJson<string[]>(row.tags, []),
    projectId: row.project_id,
    isPinned: toBool(row.is_pinned),
    isRead: toBool(row.is_read),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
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

function assertProjectExists(db: DatabaseSync, projectId: string | null): void {
  if (!projectId) return;
  const row = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
  if (!row) {
    throw new HttpError(400, 'Referenced project does not exist');
  }
}

function syncBookmarkFts(db: DatabaseSync, bookmark: Bookmark): void {
  syncSearchIndex(
    db,
    'bookmark',
    bookmark.id,
    bookmark.title,
    `${bookmark.category} ${bookmark.url} ${bookmark.description}`,
    bookmark.tags,
  );
}

export function createBookmarksRouter(db: DatabaseSync): Router {
  const router = Router();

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

    const unread = typeof req.query.unread === 'string' ? req.query.unread.trim().toLowerCase() : '';
    if (unread === 'true' || unread === '1') {
      clauses.push('is_read = 0');
    } else if (unread === 'false' || unread === '0') {
      clauses.push('is_read = 1');
    }

    const pinned = typeof req.query.pinned === 'string' ? req.query.pinned.trim().toLowerCase() : '';
    if (pinned === 'true' || pinned === '1') {
      clauses.push('is_pinned = 1');
    } else if (pinned === 'false' || pinned === '0') {
      clauses.push('is_pinned = 0');
    }

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search) {
      const pattern = `%${escapeLike(search)}%`;
      clauses.push(
        "(title LIKE ? ESCAPE '\\' OR url LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR category LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\')",
      );
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `
        SELECT * FROM bookmarks
        ${whereSql}
        ORDER BY is_pinned DESC, created_at DESC
      `,
      )
      .all(...params) as unknown as BookmarkDbRow[];

    res.json(rows.map(mapBookmark));
  });

  router.post('/', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const url = typeof body.url === 'string' ? body.url.trim() : '';
    if (!url) {
      throw new HttpError(400, 'Bookmark URL is required');
    }

    const title =
      typeof body.title === 'string' && body.title.trim() ? body.title.trim() : url;
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const category =
      typeof body.category === 'string' && body.category.trim()
        ? body.category.trim()
        : 'General';
    const tags = normalizeTags(body.tags);
    const projectId =
      typeof body.projectId === 'string' && body.projectId.trim()
        ? body.projectId.trim()
        : null;
    assertProjectExists(db, projectId);

    const isPinned = toBool(body.isPinned);
    const isRead = body.isRead !== undefined ? toBool(body.isRead) : false;
    const id = newId();
    const now = nowIso();

    const created: Bookmark = {
      id,
      title,
      url,
      description,
      category,
      tags,
      projectId,
      isPinned,
      isRead,
      createdAt: now,
      updatedAt: now,
    };

    withTransaction(db, () => {
      db.prepare(
        `
        INSERT INTO bookmarks (
          id, title, url, description, category, tags, project_id,
          is_pinned, is_read, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      ).run(
        id,
        title,
        url,
        description,
        category,
        JSON.stringify(tags),
        projectId,
        toInt(isPinned),
        toInt(isRead),
        now,
        now,
      );
      syncBookmarkFts(db, created);
    });

    res.status(201).json(created);
  });

  router.patch('/:id', (req, res) => {
    const row = db
      .prepare('SELECT * FROM bookmarks WHERE id = ?')
      .get(req.params.id) as BookmarkDbRow | undefined;
    if (!row) {
      throw new HttpError(404, 'Bookmark not found');
    }

    const existing = mapBookmark(row);
    const body = (req.body ?? {}) as Record<string, unknown>;

    const url = body.url !== undefined ? String(body.url).trim() : existing.url;
    if (!url) {
      throw new HttpError(400, 'Bookmark URL cannot be empty');
    }

    const title =
      body.title !== undefined ? String(body.title).trim() || url : existing.title;
    const description =
      body.description !== undefined ? String(body.description) : existing.description;
    const category =
      body.category !== undefined && String(body.category).trim()
        ? String(body.category).trim()
        : existing.category;
    const tags = body.tags !== undefined ? normalizeTags(body.tags) : existing.tags;
    const projectId =
      body.projectId !== undefined
        ? typeof body.projectId === 'string' && body.projectId.trim()
          ? body.projectId.trim()
          : null
        : existing.projectId;
    assertProjectExists(db, projectId);

    const isPinned = body.isPinned !== undefined ? toBool(body.isPinned) : existing.isPinned;
    const isRead = body.isRead !== undefined ? toBool(body.isRead) : existing.isRead;
    const now = nowIso();

    const updated: Bookmark = {
      ...existing,
      title,
      url,
      description,
      category,
      tags,
      projectId,
      isPinned,
      isRead,
      updatedAt: now,
    };

    withTransaction(db, () => {
      db.prepare(
        `
        UPDATE bookmarks
        SET title = ?, url = ?, description = ?, category = ?, tags = ?,
            project_id = ?, is_pinned = ?, is_read = ?, updated_at = ?
        WHERE id = ?
      `,
      ).run(
        updated.title,
        updated.url,
        updated.description,
        updated.category,
        JSON.stringify(updated.tags),
        updated.projectId,
        toInt(updated.isPinned),
        toInt(updated.isRead),
        now,
        existing.id,
      );
      syncBookmarkFts(db, updated);
    });

    res.json(updated);
  });

  router.delete('/:id', (req, res) => {
    const existing = db
      .prepare('SELECT id FROM bookmarks WHERE id = ?')
      .get(req.params.id) as { id: string } | undefined;
    if (!existing) {
      throw new HttpError(404, 'Bookmark not found');
    }

    withTransaction(db, () => {
      db.prepare('DELETE FROM bookmarks WHERE id = ?').run(existing.id);
      removeSearchIndex(db, 'bookmark', existing.id);
    });

    res.json({ deleted: true, id: existing.id });
  });

  return router;
}
