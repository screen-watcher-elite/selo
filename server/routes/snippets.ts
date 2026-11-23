import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { Snippet } from '../../shared/types';
import { HttpError } from '../app';
import { newId, nowIso, parseJson, toBool, toInt, withTransaction } from '../db';
import { removeSearchIndex, syncSearchIndex } from '../db/search';

interface SnippetDbRow {
  id: string;
  title: string;
  language: string;
  code: string;
  description: string;
  tags: string;
  is_pinned: number;
  created_at: string;
  updated_at: string;
}

function mapSnippet(row: SnippetDbRow): Snippet {
  return {
    id: row.id,
    title: row.title,
    language: row.language,
    code: row.code,
    description: row.description,
    tags: parseJson<string[]>(row.tags, []),
    isPinned: toBool(row.is_pinned),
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

function syncSnippetFts(db: DatabaseSync, snippet: Snippet): void {
  syncSearchIndex(
    db,
    'snippet',
    snippet.id,
    snippet.title,
    `${snippet.language} ${snippet.description} ${snippet.code}`,
    snippet.tags,
  );
}

export function createSnippetsRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    const language = typeof req.query.language === 'string' ? req.query.language.trim() : '';
    if (language && language !== 'all') {
      clauses.push('LOWER(language) = LOWER(?)');
      params.push(language);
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
        "(title LIKE ? ESCAPE '\\' OR language LIKE ? ESCAPE '\\' OR code LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\')",
      );
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `
        SELECT * FROM snippets
        ${whereSql}
        ORDER BY is_pinned DESC, updated_at DESC, created_at DESC
      `,
      )
      .all(...params) as unknown as SnippetDbRow[];

    res.json(rows.map(mapSnippet));
  });

  router.post('/', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) {
      throw new HttpError(400, 'Snippet title is required');
    }

    const language =
      typeof body.language === 'string' && body.language.trim()
        ? body.language.trim()
        : 'typescript';
    const code = typeof body.code === 'string' ? body.code : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const tags = normalizeTags(body.tags);
    const isPinned = toBool(body.isPinned);
    const id = newId();
    const now = nowIso();

    const created: Snippet = {
      id,
      title,
      language,
      code,
      description,
      tags,
      isPinned,
      createdAt: now,
      updatedAt: now,
    };

    withTransaction(db, () => {
      db.prepare(
        `
        INSERT INTO snippets (
          id, title, language, code, description, tags, is_pinned, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      ).run(
        id,
        title,
        language,
        code,
        description,
        JSON.stringify(tags),
        toInt(isPinned),
        now,
        now,
      );
      syncSnippetFts(db, created);
    });

    res.status(201).json(created);
  });

  router.patch('/:id', (req, res) => {
    const row = db
      .prepare('SELECT * FROM snippets WHERE id = ?')
      .get(req.params.id) as SnippetDbRow | undefined;
    if (!row) {
      throw new HttpError(404, 'Snippet not found');
    }

    const existing = mapSnippet(row);
    const body = (req.body ?? {}) as Record<string, unknown>;

    const title = body.title !== undefined ? String(body.title).trim() : existing.title;
    if (!title) {
      throw new HttpError(400, 'Snippet title cannot be empty');
    }

    const language =
      body.language !== undefined && String(body.language).trim()
        ? String(body.language).trim()
        : existing.language;
    const code = body.code !== undefined ? String(body.code) : existing.code;
    const description =
      body.description !== undefined ? String(body.description) : existing.description;
    const tags = body.tags !== undefined ? normalizeTags(body.tags) : existing.tags;
    const isPinned = body.isPinned !== undefined ? toBool(body.isPinned) : existing.isPinned;
    const now = nowIso();

    const updated: Snippet = {
      ...existing,
      title,
      language,
      code,
      description,
      tags,
      isPinned,
      updatedAt: now,
    };

    withTransaction(db, () => {
      db.prepare(
        `
        UPDATE snippets
        SET title = ?, language = ?, code = ?, description = ?, tags = ?, is_pinned = ?, updated_at = ?
        WHERE id = ?
      `,
      ).run(
        updated.title,
        updated.language,
        updated.code,
        updated.description,
        JSON.stringify(updated.tags),
        toInt(updated.isPinned),
        now,
        existing.id,
      );
      syncSnippetFts(db, updated);
    });

    res.json(updated);
  });

  router.delete('/:id', (req, res) => {
    const existing = db
      .prepare('SELECT id FROM snippets WHERE id = ?')
      .get(req.params.id) as { id: string } | undefined;
    if (!existing) {
      throw new HttpError(404, 'Snippet not found');
    }

    withTransaction(db, () => {
      db.prepare('DELETE FROM snippets WHERE id = ?').run(existing.id);
      removeSearchIndex(db, 'snippet', existing.id);
    });

    res.json({ deleted: true, id: existing.id });
  });

  return router;
}
