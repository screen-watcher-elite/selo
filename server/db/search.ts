import type { DatabaseSync } from 'node:sqlite';
import type { SearchEntityType, SearchResult } from '../../shared/types';
import { parseJson, withTransaction } from './helpers';

function normalizeTagsArray(tags?: string | string[]): string[] {
  if (!tags) return [];
  if (Array.isArray(tags)) {
    return tags.map((t) => String(t).trim()).filter(Boolean);
  }
  const trimmed = tags.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    const parsed = parseJson<unknown>(trimmed, null);
    if (Array.isArray(parsed)) {
      return parsed.map((t) => String(t).trim()).filter(Boolean);
    }
  }
  return trimmed
    .split(/[,\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * Upserts a single entity into the FTS5 virtual search index.
 */
export function syncSearchIndex(
  db: DatabaseSync,
  entityType: SearchEntityType,
  entityId: string,
  title: string,
  body: string,
  tags?: string | string[],
): void {
  const tagList = normalizeTagsArray(tags);
  const tagsJson = JSON.stringify(tagList);

  db.prepare('DELETE FROM search_fts WHERE entity_type = ? AND entity_id = ?').run(
    entityType,
    entityId,
  );
  db.prepare(
    'INSERT INTO search_fts (entity_type, entity_id, title, body, tags) VALUES (?, ?, ?, ?, ?)',
  ).run(entityType, entityId, title ?? '', body ?? '', tagsJson);
}

/**
 * Removes an entity from the FTS5 virtual search index.
 */
export function removeSearchIndex(
  db: DatabaseSync,
  entityType: SearchEntityType,
  entityId: string,
): void {
  db.prepare('DELETE FROM search_fts WHERE entity_type = ? AND entity_id = ?').run(
    entityType,
    entityId,
  );
}

/**
 * Extracts safe word tokens from arbitrary user input so SQLite FTS5
 * never throws syntax errors on characters like `-`, `:`, `*`, or `"`.
 */
function buildFtsMatchQuery(rawQuery: string): string | null {
  const tokens = rawQuery.match(/[\p{L}\p{N}_]+/gu);
  if (!tokens || tokens.length === 0) {
    return null;
  }
  const unique = Array.from(new Set(tokens)).slice(0, 12);
  return unique.map((token) => `"${token.replace(/"/g, '""')}"*`).join(' ');
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function buildExcerpt(body: string, query: string): string {
  const clean = body.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  const term = query.trim().toLowerCase();
  const idx = term ? lower.indexOf(term) : -1;
  if (idx === -1) {
    return clean.length > 140 ? `${clean.slice(0, 140)}…` : clean;
  }
  const start = Math.max(0, idx - 45);
  const end = Math.min(clean.length, idx + term.length + 85);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end)}${suffix}`;
}

function searchWithLike(
  db: DatabaseSync,
  trimmedQuery: string,
  type?: SearchEntityType | 'all',
  limit: number = 25,
): SearchResult[] {
  const tokens = trimmedQuery.match(/[\p{L}\p{N}_]+/gu) ?? [];
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (tokens.length > 0) {
    for (const token of tokens.slice(0, 8)) {
      const pattern = `%${escapeLikePattern(token)}%`;
      clauses.push(
        "(title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\')",
      );
      params.push(pattern, pattern, pattern);
    }
  } else {
    const pattern = `%${escapeLikePattern(trimmedQuery)}%`;
    clauses.push(
      "(title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\')",
    );
    params.push(pattern, pattern, pattern);
  }

  if (type && type !== 'all') {
    clauses.push('entity_type = ?');
    params.push(type);
  }

  params.push(limit);

  const sql = `
    SELECT entity_type, entity_id, title, body, tags
    FROM search_fts
    WHERE ${clauses.join(' AND ')}
    LIMIT ?
  `;
  const rows = db.prepare(sql).all(...params) as Array<{
    entity_type: SearchEntityType;
    entity_id: string;
    title: string;
    body: string;
    tags: string;
  }>;

  return rows.map((row) => ({
    entityType: row.entity_type,
    entityId: row.entity_id,
    title: row.title,
    snippet: buildExcerpt(row.body, trimmedQuery),
    tags: parseJson<string[]>(row.tags, []),
  }));
}

/**
 * Full-text search across all indexed modules. Safely sanitizes arbitrary queries
 * so FTS5 never throws syntax errors, and falls back to `LIKE` on error or substring misses.
 */
export function searchFts(
  db: DatabaseSync,
  query: string,
  type?: SearchEntityType | 'all',
  limit: number = 25,
): SearchResult[] {
  const trimmed = (query ?? '').trim();
  if (!trimmed) return [];

  const safeLimit = Math.max(1, Math.min(100, Number.isFinite(limit) ? Math.floor(limit) : 25));
  const ftsQuery = buildFtsMatchQuery(trimmed);

  if (!ftsQuery) {
    return searchWithLike(db, trimmed, type, safeLimit);
  }

  try {
    const params: Array<string | number> = [ftsQuery];
    let typeFilter = '';
    if (type && type !== 'all') {
      typeFilter = 'AND entity_type = ?';
      params.push(type);
    }
    params.push(safeLimit);

    const rows = db
      .prepare(
        `
        SELECT
          entity_type,
          entity_id,
          title,
          snippet(search_fts, 3, '', '', '…', 20) AS snippet_text,
          body,
          tags,
          bm25(search_fts, 0.0, 0.0, 10.0, 3.0, 5.0) AS rank
        FROM search_fts
        WHERE search_fts MATCH ?
          ${typeFilter}
        ORDER BY rank ASC
        LIMIT ?
      `,
      )
      .all(...params) as Array<{
      entity_type: SearchEntityType;
      entity_id: string;
      title: string;
      snippet_text: string;
      body: string;
      tags: string;
      rank: number;
    }>;

    if (rows.length === 0) {
      return searchWithLike(db, trimmed, type, safeLimit);
    }

    return rows.map((row) => ({
      entityType: row.entity_type,
      entityId: row.entity_id,
      title: row.title,
      snippet: (row.snippet_text || '').trim() || buildExcerpt(row.body, trimmed),
      tags: parseJson<string[]>(row.tags, []),
      rank: row.rank,
    }));
  } catch {
    return searchWithLike(db, trimmed, type, safeLimit);
  }
}

/**
 * Rebuilds the entire FTS5 search index from all source tables atomically.
 */
export function rebuildSearchIndex(db: DatabaseSync): void {
  withTransaction(db, () => {
    db.exec('DELETE FROM search_fts');

    const projects = db
      .prepare('SELECT id, title, description, area, status FROM projects')
      .all() as Array<{
      id: string;
      title: string;
      description: string;
      area: string;
      status: string;
    }>;
    for (const p of projects) {
      syncSearchIndex(db, 'project', p.id, p.title, `${p.area} ${p.description}`, [
        p.area,
        p.status,
      ]);
    }

    const tasks = db
      .prepare('SELECT id, title, description, tags FROM tasks')
      .all() as Array<{ id: string; title: string; description: string; tags: string }>;
    for (const t of tasks) {
      syncSearchIndex(db, 'task', t.id, t.title, t.description, parseJson<string[]>(t.tags, []));
    }

    const diary = db
      .prepare('SELECT id, entry_date, title, content, mood, tags FROM diary_entries')
      .all() as Array<{
      id: string;
      entry_date: string;
      title: string;
      content: string;
      mood: string;
      tags: string;
    }>;
    for (const d of diary) {
      const displayTitle = d.title || `Journal — ${d.entry_date}`;
      syncSearchIndex(
        db,
        'diary',
        d.id,
        displayTitle,
        `${d.entry_date} ${d.mood} ${d.content}`,
        parseJson<string[]>(d.tags, []),
      );
    }

    const notes = db
      .prepare('SELECT id, title, content, folder, tags FROM notes')
      .all() as Array<{
      id: string;
      title: string;
      content: string;
      folder: string;
      tags: string;
    }>;
    for (const n of notes) {
      syncSearchIndex(
        db,
        'note',
        n.id,
        n.title,
        `${n.folder} ${n.content}`,
        parseJson<string[]>(n.tags, []),
      );
    }

    const collections = db
      .prepare('SELECT id, title, description, columns FROM collections')
      .all() as Array<{ id: string; title: string; description: string; columns: string }>;
    for (const c of collections) {
      const cols = parseJson<Array<{ name?: string }>>(c.columns, []);
      const colNames = cols.map((col) => col.name || '').filter(Boolean).join(' ');
      syncSearchIndex(db, 'collection', c.id, c.title, `${c.description} ${colNames}`, [
        'collection',
      ]);
    }

    const bookmarks = db
      .prepare('SELECT id, title, url, description, category, tags FROM bookmarks')
      .all() as Array<{
      id: string;
      title: string;
      url: string;
      description: string;
      category: string;
      tags: string;
    }>;
    for (const b of bookmarks) {
      syncSearchIndex(
        db,
        'bookmark',
        b.id,
        b.title,
        `${b.category} ${b.url} ${b.description}`,
        parseJson<string[]>(b.tags, []),
      );
    }

    const snippets = db
      .prepare('SELECT id, title, language, code, description, tags FROM snippets')
      .all() as Array<{
      id: string;
      title: string;
      language: string;
      code: string;
      description: string;
      tags: string;
    }>;
    for (const s of snippets) {
      syncSearchIndex(
        db,
        'snippet',
        s.id,
        s.title,
        `${s.language} ${s.description} ${s.code}`,
        parseJson<string[]>(s.tags, []),
      );
    }

    const files = db
      .prepare('SELECT id, original_name, mime_type, category, description, tags FROM files')
      .all() as Array<{
      id: string;
      original_name: string;
      mime_type: string;
      category: string;
      description: string;
      tags: string;
    }>;
    for (const f of files) {
      syncSearchIndex(
        db,
        'file',
        f.id,
        f.original_name,
        `${f.category} ${f.mime_type} ${f.description}`,
        parseJson<string[]>(f.tags, []),
      );
    }

    const habits = db
      .prepare('SELECT id, title, description, frequency FROM habits')
      .all() as Array<{ id: string; title: string; description: string; frequency: string }>;
    for (const h of habits) {
      syncSearchIndex(db, 'habit', h.id, h.title, `${h.frequency} ${h.description}`, [
        h.frequency,
      ]);
    }

    const goals = db
      .prepare('SELECT id, title, description, timeframe, status, key_results FROM goals')
      .all() as Array<{
      id: string;
      title: string;
      description: string;
      timeframe: string;
      status: string;
      key_results: string;
    }>;
    for (const g of goals) {
      const krs = parseJson<Array<{ title?: string }>>(g.key_results, []);
      const krText = krs.map((kr) => kr.title || '').filter(Boolean).join(' ');
      syncSearchIndex(db, 'goal', g.id, g.title, `${g.timeframe} ${g.description} ${krText}`, [
        g.timeframe,
        g.status,
      ]);
    }

    const events = db
      .prepare('SELECT id, title, description, event_date, category FROM calendar_events')
      .all() as Array<{
      id: string;
      title: string;
      description: string;
      event_date: string;
      category: string;
    }>;
    for (const e of events) {
      syncSearchIndex(
        db,
        'event',
        e.id,
        e.title,
        `${e.event_date} ${e.category} ${e.description}`,
        [e.category],
      );
    }

    const inbox = db
      .prepare('SELECT id, content, source FROM inbox_items')
      .all() as Array<{ id: string; content: string; source: string }>;
    for (const item of inbox) {
      const title =
        item.content.length > 72 ? `${item.content.slice(0, 72)}…` : item.content;
      syncSearchIndex(db, 'inbox', item.id, title, item.content, [item.source]);
    }
  });
}
