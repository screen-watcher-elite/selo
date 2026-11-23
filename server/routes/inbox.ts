import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { InboxItem, InboxProcessedType } from '../../shared/types';
import { HttpError } from '../app';
import {
  newId,
  nowIso,
  parseJson,
  todayIso,
  toBool,
  toInt,
  withTransaction,
} from '../db';
import { removeSearchIndex, syncSearchIndex } from '../db/search';

interface InboxDbRow {
  id: string;
  content: string;
  source: string;
  processed: number;
  processed_type: InboxProcessedType | null;
  processed_id: string | null;
  created_at: string;
}

const VALID_PROCESSED_TYPES = new Set<InboxProcessedType>([
  'task',
  'note',
  'bookmark',
  'diary',
  'archived',
]);

type PromoteTarget = 'task' | 'note' | 'bookmark' | 'diary';
const VALID_PROMOTE_TARGETS = new Set<PromoteTarget>([
  'task',
  'note',
  'bookmark',
  'diary',
]);

function mapInboxItem(row: InboxDbRow): InboxItem {
  return {
    id: row.id,
    content: row.content,
    source: row.source,
    processed: toBool(row.processed),
    processedType: row.processed_type,
    processedId: row.processed_id,
    createdAt: row.created_at,
  };
}

function syncInboxFts(db: DatabaseSync, item: InboxItem): void {
  const title =
    item.content.length > 72 ? `${item.content.slice(0, 72)}…` : item.content;
  syncSearchIndex(db, 'inbox', item.id, title, item.content, [item.source]);
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function createInboxRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    const processedParam =
      typeof req.query.processed === 'string'
        ? req.query.processed.trim().toLowerCase()
        : '';
    if (processedParam === 'true' || processedParam === '1') {
      clauses.push('processed = 1');
    } else if (processedParam === 'false' || processedParam === '0') {
      clauses.push('processed = 0');
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `
        SELECT * FROM inbox_items
        ${whereSql}
        ORDER BY processed ASC, created_at DESC
      `,
      )
      .all(...params) as unknown as InboxDbRow[];

    res.json(rows.map(mapInboxItem));
  });

  router.post('/', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    if (!content) {
      throw new HttpError(400, 'Inbox content is required');
    }

    const source =
      typeof body.source === 'string' && body.source.trim()
        ? body.source.trim()
        : 'quick_capture';
    const id = newId();
    const now = nowIso();

    const created: InboxItem = {
      id,
      content,
      source,
      processed: false,
      processedType: null,
      processedId: null,
      createdAt: now,
    };

    withTransaction(db, () => {
      db.prepare(
        `
        INSERT INTO inbox_items (
          id, content, source, processed, processed_type, processed_id, created_at
        ) VALUES (?, ?, ?, 0, NULL, NULL, ?)
      `,
      ).run(id, content, source, now);
      syncInboxFts(db, created);
    });

    res.status(201).json(created);
  });

  router.patch('/:id', (req, res) => {
    const row = db
      .prepare('SELECT * FROM inbox_items WHERE id = ?')
      .get(req.params.id) as InboxDbRow | undefined;
    if (!row) {
      throw new HttpError(404, 'Inbox item not found');
    }
    const existing = mapInboxItem(row);
    const body = (req.body ?? {}) as Record<string, unknown>;

    const content =
      body.content !== undefined ? String(body.content).trim() : existing.content;
    if (!content) {
      throw new HttpError(400, 'Inbox content cannot be empty');
    }

    const source =
      body.source !== undefined && String(body.source).trim()
        ? String(body.source).trim()
        : existing.source;
    const processed =
      body.processed !== undefined ? toBool(body.processed) : existing.processed;

    let processedType = existing.processedType;
    if (body.processedType !== undefined) {
      if (body.processedType === null || body.processedType === '') {
        processedType = null;
      } else {
        const candidate = String(body.processedType).trim() as InboxProcessedType;
        if (!VALID_PROCESSED_TYPES.has(candidate)) {
          throw new HttpError(400, 'Invalid processedType');
        }
        processedType = candidate;
      }
    }

    const processedId =
      body.processedId !== undefined
        ? typeof body.processedId === 'string' && body.processedId.trim()
          ? body.processedId.trim()
          : null
        : existing.processedId;

    const updated: InboxItem = {
      ...existing,
      content,
      source,
      processed,
      processedType,
      processedId,
    };

    withTransaction(db, () => {
      db.prepare(
        `
        UPDATE inbox_items
        SET content = ?, source = ?, processed = ?, processed_type = ?, processed_id = ?
        WHERE id = ?
      `,
      ).run(
        updated.content,
        updated.source,
        toInt(updated.processed),
        updated.processedType,
        updated.processedId,
        existing.id,
      );
      syncInboxFts(db, updated);
    });

    res.json(updated);
  });

  router.delete('/:id', (req, res) => {
    const existing = db
      .prepare('SELECT id FROM inbox_items WHERE id = ?')
      .get(req.params.id) as { id: string } | undefined;
    if (!existing) {
      throw new HttpError(404, 'Inbox item not found');
    }

    withTransaction(db, () => {
      db.prepare('DELETE FROM inbox_items WHERE id = ?').run(existing.id);
      removeSearchIndex(db, 'inbox', existing.id);
    });

    res.json({ deleted: true, id: existing.id });
  });

  router.post('/:id/promote', (req, res) => {
    const row = db
      .prepare('SELECT * FROM inbox_items WHERE id = ?')
      .get(req.params.id) as InboxDbRow | undefined;
    if (!row) {
      throw new HttpError(404, 'Inbox item not found');
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const target =
      typeof body.target === 'string' ? (body.target.trim() as PromoteTarget) : undefined;
    if (!target || !VALID_PROMOTE_TARGETS.has(target)) {
      throw new HttpError(
        400,
        'Promote target must be one of: task, note, bookmark, diary',
      );
    }

    const projectId =
      typeof body.projectId === 'string' && body.projectId.trim()
        ? body.projectId.trim()
        : null;
    if (projectId) {
      const proj = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
      if (!proj) {
        throw new HttpError(400, 'Referenced project does not exist');
      }
    }

    const dueDate =
      typeof body.dueDate === 'string' && body.dueDate.trim()
        ? body.dueDate.trim()
        : null;
    const customTitle = typeof body.title === 'string' ? body.title.trim() : '';
    const firstLine = row.content.split(/\r?\n/)[0]?.trim() || row.content;
    const derivedTitle = (customTitle || firstLine).slice(0, 140) || 'Captured Item';

    let createdId = '';
    const now = nowIso();

    const updatedItem = withTransaction(db, () => {
      if (target === 'task') {
        createdId = newId();
        const maxPosRow = db
          .prepare('SELECT COALESCE(MAX(position), -1) AS max_pos FROM tasks')
          .get() as { max_pos: number };
        const description =
          customTitle && customTitle !== row.content ? row.content : '';

        db.prepare(
          `
          INSERT INTO tasks (
            id, title, description, status, priority, quadrant,
            project_id, due_date, tags, position, created_at, updated_at
          ) VALUES (?, ?, ?, 'todo', 'medium', 'schedule', ?, ?, '[]', ?, ?, ?)
        `,
        ).run(
          createdId,
          derivedTitle,
          description,
          projectId,
          dueDate,
          maxPosRow.max_pos + 1,
          now,
          now,
        );

        syncSearchIndex(db, 'task', createdId, derivedTitle, description || row.content, []);
      } else if (target === 'note') {
        createdId = newId();
        db.prepare(
          `
          INSERT INTO notes (
            id, title, content, folder, project_id, tags, is_pinned, is_template, created_at, updated_at
          ) VALUES (?, ?, ?, 'Inbox', ?, '[]', 0, 0, ?, ?)
        `,
        ).run(createdId, derivedTitle, row.content, projectId, now, now);

        syncSearchIndex(db, 'note', createdId, derivedTitle, `Inbox ${row.content}`, []);
      } else if (target === 'bookmark') {
        const matchedUrl = row.content.match(/https?:\/\/[^\s)]+/i)?.[0] ?? '';
        const url =
          typeof body.url === 'string' && body.url.trim()
            ? body.url.trim()
            : matchedUrl;
        if (!url) {
          throw new HttpError(400, 'URL is required to promote inbox item to bookmark');
        }

        createdId = newId();
        db.prepare(
          `
          INSERT INTO bookmarks (
            id, title, url, description, category, tags, project_id,
            is_pinned, is_read, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'General', '[]', ?, 0, 0, ?, ?)
        `,
        ).run(createdId, derivedTitle, url, row.content, projectId, now, now);

        syncSearchIndex(
          db,
          'bookmark',
          createdId,
          derivedTitle,
          `General ${url} ${row.content}`,
          [],
        );
      } else if (target === 'diary') {
        const entryDate = todayIso();
        const existingDiary = db
          .prepare(
            'SELECT id, title, content, mood, tags FROM diary_entries WHERE entry_date = ?',
          )
          .get(entryDate) as
          | { id: string; title: string; content: string; mood: string; tags: string }
          | undefined;

        if (existingDiary) {
          createdId = existingDiary.id;
          const nextContent = existingDiary.content.trim()
            ? `${existingDiary.content.trimEnd()}\n\n- ${row.content}`
            : row.content;
          const nextTitle = existingDiary.title || customTitle || 'Daily Journal';
          db.prepare(
            `
            UPDATE diary_entries
            SET title = ?, content = ?, word_count = ?, updated_at = ?
            WHERE id = ?
          `,
          ).run(nextTitle, nextContent, countWords(nextContent), now, existingDiary.id);

          const tags = parseJson<string[]>(existingDiary.tags, []);
          syncSearchIndex(
            db,
            'diary',
            existingDiary.id,
            nextTitle || `Journal — ${entryDate}`,
            `${entryDate} ${existingDiary.mood} ${nextContent}`,
            tags,
          );
        } else {
          createdId = newId();
          const entryTitle = customTitle || 'Daily Journal';
          db.prepare(
            `
            INSERT INTO diary_entries (
              id, entry_date, title, content, mood, energy, weather,
              gratitude, highlights, tags, word_count, is_pinned, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'okay', 3, '', '[]', '[]', '[]', ?, 0, ?, ?)
          `,
          ).run(
            createdId,
            entryDate,
            entryTitle,
            row.content,
            countWords(row.content),
            now,
            now,
          );

          syncSearchIndex(
            db,
            'diary',
            createdId,
            entryTitle,
            `${entryDate} okay ${row.content}`,
            [],
          );
        }
      }

      db.prepare(
        `
        UPDATE inbox_items
        SET processed = 1, processed_type = ?, processed_id = ?
        WHERE id = ?
      `,
      ).run(target, createdId, row.id);

      const refreshed = db
        .prepare('SELECT * FROM inbox_items WHERE id = ?')
        .get(row.id) as unknown as InboxDbRow;
      return mapInboxItem(refreshed);
    });

    res.json({ item: updatedItem, createdId, target });
  });

  return router;
}
