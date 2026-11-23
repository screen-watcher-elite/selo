import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { SearchEntityType, SearchResult } from '../../shared/types';
import { searchFts } from '../db/search';
import { runRoute } from './tasks';

type EnricherFn = (
  db: DatabaseSync,
  id: string,
) => { subtitle: string; updatedAt: string } | null;

const ENRICHERS: Record<SearchEntityType, EnricherFn> = {
  project: (db, id) => {
    const r = db
      .prepare('SELECT area, status, updated_at FROM projects WHERE id = ?')
      .get(id) as { area: string; status: string; updated_at: string } | undefined;
    return r ? { subtitle: `${r.area} · ${r.status}`, updatedAt: r.updated_at } : null;
  },
  task: (db, id) => {
    const r = db
      .prepare('SELECT status, priority, due_date, updated_at FROM tasks WHERE id = ?')
      .get(id) as
      | { status: string; priority: string; due_date: string | null; updated_at: string }
      | undefined;
    return r
      ? {
          subtitle: `${r.status} · ${r.priority}${r.due_date ? ` · ${r.due_date}` : ''}`,
          updatedAt: r.updated_at,
        }
      : null;
  },
  diary: (db, id) => {
    const r = db
      .prepare('SELECT entry_date, mood, updated_at FROM diary_entries WHERE id = ?')
      .get(id) as { entry_date: string; mood: string; updated_at: string } | undefined;
    return r ? { subtitle: `${r.entry_date} · ${r.mood}`, updatedAt: r.updated_at } : null;
  },
  note: (db, id) => {
    const r = db
      .prepare('SELECT folder, updated_at FROM notes WHERE id = ?')
      .get(id) as { folder: string; updated_at: string } | undefined;
    return r ? { subtitle: r.folder, updatedAt: r.updated_at } : null;
  },
  collection: (db, id) => {
    const r = db
      .prepare('SELECT updated_at FROM collections WHERE id = ?')
      .get(id) as { updated_at: string } | undefined;
    return r ? { subtitle: 'Collection', updatedAt: r.updated_at } : null;
  },
  bookmark: (db, id) => {
    const r = db
      .prepare('SELECT category, updated_at FROM bookmarks WHERE id = ?')
      .get(id) as { category: string; updated_at: string } | undefined;
    return r ? { subtitle: r.category, updatedAt: r.updated_at } : null;
  },
  snippet: (db, id) => {
    const r = db
      .prepare('SELECT language, updated_at FROM snippets WHERE id = ?')
      .get(id) as { language: string; updated_at: string } | undefined;
    return r ? { subtitle: r.language, updatedAt: r.updated_at } : null;
  },
  file: (db, id) => {
    const r = db
      .prepare('SELECT category, mime_type, created_at FROM files WHERE id = ?')
      .get(id) as { category: string; mime_type: string; created_at: string } | undefined;
    return r
      ? { subtitle: `${r.category} · ${r.mime_type}`, updatedAt: r.created_at }
      : null;
  },
  habit: (db, id) => {
    const r = db
      .prepare('SELECT frequency, unit, updated_at FROM habits WHERE id = ?')
      .get(id) as { frequency: string; unit: string; updated_at: string } | undefined;
    return r ? { subtitle: `${r.frequency} · ${r.unit}`, updatedAt: r.updated_at } : null;
  },
  goal: (db, id) => {
    const r = db
      .prepare('SELECT timeframe, progress, updated_at FROM goals WHERE id = ?')
      .get(id) as { timeframe: string; progress: number; updated_at: string } | undefined;
    return r ? { subtitle: `${r.timeframe} · ${r.progress}%`, updatedAt: r.updated_at } : null;
  },
  event: (db, id) => {
    const r = db
      .prepare('SELECT event_date, category, updated_at FROM calendar_events WHERE id = ?')
      .get(id) as { event_date: string; category: string; updated_at: string } | undefined;
    return r ? { subtitle: `${r.event_date} · ${r.category}`, updatedAt: r.updated_at } : null;
  },
  inbox: (db, id) => {
    const r = db
      .prepare('SELECT source, created_at FROM inbox_items WHERE id = ?')
      .get(id) as { source: string; created_at: string } | undefined;
    return r ? { subtitle: `Inbox · ${r.source}`, updatedAt: r.created_at } : null;
  },
};

const SEARCH_ENTITY_TYPES = new Set<string>(Object.keys(ENRICHERS));

function enrichSearchResult(
  db: DatabaseSync,
  result: SearchResult,
): SearchResult {
  const enrich = ENRICHERS[result.entityType];
  const meta = enrich ? enrich(db, result.entityId) : null;
  return meta ? { ...result, ...meta } : result;
}

/**
 * Express router factory for `/api/search`.
 */
export function createSearchRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get(
    '/',
    runRoute((req, res) => {
      const q = String(req.query.q ?? req.query.query ?? '');
      const rawType = typeof req.query.type === 'string' ? req.query.type.trim() : '';
      const rawLimit =
        req.query.limit !== undefined ? Number(req.query.limit) : 25;

      let typeFilter: SearchEntityType | 'all';
      if (rawType === 'all' || rawType === '') {
        typeFilter = 'all';
      } else if (SEARCH_ENTITY_TYPES.has(rawType)) {
        typeFilter = rawType as SearchEntityType;
      } else {
        res.json([]);
        return;
      }

      const results = searchFts(
        db,
        q,
        typeFilter,
        Number.isFinite(rawLimit) ? rawLimit : 25,
      );
      res.json(results.map((r) => enrichSearchResult(db, r)));
    }),
  );

  return router;
}
