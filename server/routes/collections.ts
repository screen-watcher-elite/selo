import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type {
  Collection,
  CollectionCellValue,
  CollectionColumn,
  CollectionColumnType,
  CollectionRow,
} from '../../shared/types';
import { HttpError } from '../app';
import { newId, nowIso, parseJson, withTransaction } from '../db';
import { removeSearchIndex, syncSearchIndex } from '../db/search';

interface CollectionDbRow {
  id: string;
  title: string;
  description: string;
  icon: string;
  columns: string;
  row_count?: number;
  created_at: string;
  updated_at: string;
}

interface CollectionRowDbRow {
  id: string;
  collection_id: string;
  data: string;
  position: number;
  created_at: string;
  updated_at: string;
}

const VALID_COLUMN_TYPES = new Set<CollectionColumnType>([
  'text',
  'number',
  'date',
  'select',
  'checkbox',
  'url',
  'rating',
]);

function mapCollection(row: CollectionDbRow): Collection {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    icon: row.icon,
    columns: parseJson<CollectionColumn[]>(row.columns, []),
    rowCount: typeof row.row_count === 'number' ? row.row_count : 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCollectionRow(row: CollectionRowDbRow): CollectionRow {
  return {
    id: row.id,
    collectionId: row.collection_id,
    data: parseJson<Record<string, CollectionCellValue>>(row.data, {}),
    position: row.position,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeColumns(raw: unknown): CollectionColumn[] {
  if (!Array.isArray(raw)) return [];
  const usedIds = new Set<string>();
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((col, idx) => {
      const name = String(col.name ?? `Column ${idx + 1}`).trim() || `Column ${idx + 1}`;
      let id = String(col.id ?? '').trim();
      if (!id) {
        id = name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '') || `col_${idx + 1}`;
      }
      while (usedIds.has(id)) {
        id = `${id}_${idx + 1}`;
      }
      usedIds.add(id);

      const rawType = String(col.type ?? 'text') as CollectionColumnType;
      const type: CollectionColumnType = VALID_COLUMN_TYPES.has(rawType) ? rawType : 'text';

      const normalized: CollectionColumn = { id, name, type };
      if (type === 'select' && Array.isArray(col.options)) {
        normalized.options = col.options.map((o) => String(o).trim()).filter(Boolean);
      } else if (Array.isArray(col.options) && col.options.length > 0) {
        normalized.options = col.options.map((o) => String(o).trim()).filter(Boolean);
      }
      return normalized;
    });
}

function syncCollectionFts(db: DatabaseSync, collection: Collection): void {
  const colNames = collection.columns
    .map((col) => col.name || '')
    .filter(Boolean)
    .join(' ');
  syncSearchIndex(
    db,
    'collection',
    collection.id,
    collection.title,
    `${collection.description} ${colNames}`,
    ['collection'],
  );
}

function getCollectionOrThrow(db: DatabaseSync, id: string): Collection {
  const row = db
    .prepare(
      `
      SELECT c.*,
        (SELECT COUNT(*) FROM collection_rows r WHERE r.collection_id = c.id) AS row_count
      FROM collections c
      WHERE c.id = ?
    `,
    )
    .get(id) as CollectionDbRow | undefined;

  if (!row) {
    throw new HttpError(404, 'Collection not found');
  }
  return mapCollection(row);
}

function escapeCsvCell(value: CollectionCellValue | undefined): string {
  if (value === null || value === undefined) return '';
  const str = typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * RFC-4180 compliant CSV parser handling quoted fields, escaped quotes (""),
 * embedded newlines, and CRLF / LF line endings.
 */
function parseCsvRfc4180(rawCsv: string): string[][] {
  const text = rawCsv.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < text.length && text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
      i += 1;
      continue;
    }

    if (ch === ',') {
      row.push(field);
      field = '';
      i += 1;
      continue;
    }

    if (ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += i + 1 < text.length && text[i + 1] === '\n' ? 2 : 1;
      continue;
    }

    if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 1;
      continue;
    }

    field += ch;
    i += 1;
  }

  if (inQuotes) {
    throw new HttpError(400, 'Malformed CSV: unclosed quoted field');
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
}

function coerceCellValue(raw: string, col: CollectionColumn): CollectionCellValue {
  const trimmed = raw.trim();
  if (col.type === 'number' || col.type === 'rating') {
    if (trimmed === '') return null;
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : trimmed;
  }
  if (col.type === 'checkbox') {
    const lower = trimmed.toLowerCase();
    return lower === 'true' || lower === '1' || lower === 'yes' || lower === 'x';
  }
  return raw;
}

export function createCollectionsRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const rows = db
      .prepare(
        `
        SELECT c.*,
          (SELECT COUNT(*) FROM collection_rows r WHERE r.collection_id = c.id) AS row_count
        FROM collections c
        ORDER BY c.created_at ASC
      `,
      )
      .all() as unknown as CollectionDbRow[];
    res.json(rows.map(mapCollection));
  });

  router.post('/', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) {
      throw new HttpError(400, 'Collection title is required');
    }

    const id = newId();
    const now = nowIso();
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const icon = typeof body.icon === 'string' && body.icon.trim() ? body.icon.trim() : 'table';
    const columns = normalizeColumns(body.columns);

    withTransaction(db, () => {
      db.prepare(
        `
        INSERT INTO collections (id, title, description, icon, columns, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
      ).run(id, title, description, icon, JSON.stringify(columns), now, now);

      const created = getCollectionOrThrow(db, id);
      syncCollectionFts(db, created);
    });

    res.status(201).json(getCollectionOrThrow(db, id));
  });

  router.patch('/:id', (req, res) => {
    const existing = getCollectionOrThrow(db, req.params.id);
    const body = (req.body ?? {}) as Record<string, unknown>;

    const title =
      body.title !== undefined ? String(body.title).trim() : existing.title;
    if (!title) {
      throw new HttpError(400, 'Collection title cannot be empty');
    }

    const description =
      body.description !== undefined ? String(body.description) : existing.description;
    const icon =
      body.icon !== undefined && String(body.icon).trim()
        ? String(body.icon).trim()
        : existing.icon;
    const columns =
      body.columns !== undefined ? normalizeColumns(body.columns) : existing.columns;
    const now = nowIso();

    withTransaction(db, () => {
      db.prepare(
        `
        UPDATE collections
        SET title = ?, description = ?, icon = ?, columns = ?, updated_at = ?
        WHERE id = ?
      `,
      ).run(title, description, icon, JSON.stringify(columns), now, existing.id);

      const updated = getCollectionOrThrow(db, existing.id);
      syncCollectionFts(db, updated);
    });

    res.json(getCollectionOrThrow(db, existing.id));
  });

  router.delete('/:id', (req, res) => {
    const existing = getCollectionOrThrow(db, req.params.id);
    withTransaction(db, () => {
      db.prepare('DELETE FROM collections WHERE id = ?').run(existing.id);
      removeSearchIndex(db, 'collection', existing.id);
    });
    res.json({ deleted: true, id: existing.id });
  });

  router.get('/:id/rows', (req, res) => {
    const col = getCollectionOrThrow(db, req.params.id);
    const rows = db
      .prepare(
        `
        SELECT * FROM collection_rows
        WHERE collection_id = ?
        ORDER BY position ASC, created_at ASC
      `,
      )
      .all(col.id) as unknown as CollectionRowDbRow[];
    res.json(rows.map(mapCollectionRow));
  });

  router.post('/:id/rows', (req, res) => {
    const col = getCollectionOrThrow(db, req.params.id);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawData =
      body.data && typeof body.data === 'object' && !Array.isArray(body.data)
        ? (body.data as Record<string, CollectionCellValue>)
        : {};

    const maxRow = db
      .prepare('SELECT COALESCE(MAX(position), -1) AS max_pos FROM collection_rows WHERE collection_id = ?')
      .get(col.id) as { max_pos: number };
    const position =
      typeof body.position === 'number' && Number.isFinite(body.position)
        ? Math.floor(body.position)
        : maxRow.max_pos + 1;

    const id = newId();
    const now = nowIso();

    withTransaction(db, () => {
      db.prepare(
        `
        INSERT INTO collection_rows (id, collection_id, data, position, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `,
      ).run(id, col.id, JSON.stringify(rawData), position, now, now);

      db.prepare('UPDATE collections SET updated_at = ? WHERE id = ?').run(now, col.id);
    });

    const created = db
      .prepare('SELECT * FROM collection_rows WHERE id = ?')
      .get(id) as unknown as CollectionRowDbRow;
    res.status(201).json(mapCollectionRow(created));
  });

  router.patch('/:id/rows/:rowId', (req, res) => {
    const col = getCollectionOrThrow(db, req.params.id);
    const existing = db
      .prepare('SELECT * FROM collection_rows WHERE id = ? AND collection_id = ?')
      .get(req.params.rowId, col.id) as CollectionRowDbRow | undefined;

    if (!existing) {
      throw new HttpError(404, 'Collection row not found');
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const currentData = parseJson<Record<string, CollectionCellValue>>(existing.data, {});
    const nextData =
      body.data && typeof body.data === 'object' && !Array.isArray(body.data)
        ? { ...currentData, ...(body.data as Record<string, CollectionCellValue>) }
        : currentData;
    const position =
      typeof body.position === 'number' && Number.isFinite(body.position)
        ? Math.floor(body.position)
        : existing.position;
    const now = nowIso();

    withTransaction(db, () => {
      db.prepare(
        `
        UPDATE collection_rows
        SET data = ?, position = ?, updated_at = ?
        WHERE id = ? AND collection_id = ?
      `,
      ).run(JSON.stringify(nextData), position, now, existing.id, col.id);

      db.prepare('UPDATE collections SET updated_at = ? WHERE id = ?').run(now, col.id);
    });

    const updated = db
      .prepare('SELECT * FROM collection_rows WHERE id = ?')
      .get(existing.id) as unknown as CollectionRowDbRow;
    res.json(mapCollectionRow(updated));
  });

  router.delete('/:id/rows/:rowId', (req, res) => {
    const col = getCollectionOrThrow(db, req.params.id);
    const existing = db
      .prepare('SELECT id FROM collection_rows WHERE id = ? AND collection_id = ?')
      .get(req.params.rowId, col.id) as { id: string } | undefined;

    if (!existing) {
      throw new HttpError(404, 'Collection row not found');
    }

    const now = nowIso();
    withTransaction(db, () => {
      db.prepare('DELETE FROM collection_rows WHERE id = ? AND collection_id = ?').run(
        existing.id,
        col.id,
      );
      db.prepare('UPDATE collections SET updated_at = ? WHERE id = ?').run(now, col.id);
    });

    res.json({ deleted: true, id: existing.id });
  });

  router.get('/:id/export.csv', (req, res) => {
    const col = getCollectionOrThrow(db, req.params.id);
    const rows = db
      .prepare(
        `
        SELECT * FROM collection_rows
        WHERE collection_id = ?
        ORDER BY position ASC, created_at ASC
      `,
      )
      .all(col.id) as unknown as CollectionRowDbRow[];

    const headerLine = col.columns.map((c) => escapeCsvCell(c.name)).join(',');
    const dataLines = rows.map((row) => {
      const parsed = parseJson<Record<string, CollectionCellValue>>(row.data, {});
      return col.columns.map((c) => escapeCsvCell(parsed[c.id])).join(',');
    });

    const csvContent = [headerLine, ...dataLines].join('\r\n');
    const safeFilename =
      col.title.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'collection';

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeFilename}.csv"`,
    );
    res.send(csvContent);
  });

  router.post('/:id/import.csv', (req, res) => {
    const col = getCollectionOrThrow(db, req.params.id);
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.csv !== 'string') {
      throw new HttpError(400, 'CSV payload string is required');
    }

    const parsedRows = parseCsvRfc4180(body.csv);
    if (parsedRows.length === 0) {
      res.json({ imported: 0, rows: [] });
      return;
    }

    const headers = parsedRows[0].map((h) => h.trim());
    const columnByIndex = headers.map((header) => {
      const lower = header.toLowerCase();
      return (
        col.columns.find((c) => c.name.toLowerCase() === lower) ??
        col.columns.find((c) => c.id.toLowerCase() === lower) ??
        null
      );
    });

    const dataRows = parsedRows.slice(1);
    const insertedRows: CollectionRow[] = [];
    const now = nowIso();

    withTransaction(db, () => {
      const maxRow = db
        .prepare(
          'SELECT COALESCE(MAX(position), -1) AS max_pos FROM collection_rows WHERE collection_id = ?',
        )
        .get(col.id) as { max_pos: number };
      let nextPos = maxRow.max_pos + 1;

      const insertStmt = db.prepare(
        `
        INSERT INTO collection_rows (id, collection_id, data, position, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `,
      );

      for (const cells of dataRows) {
        const record: Record<string, CollectionCellValue> = {};
        columnByIndex.forEach((mappedCol, idx) => {
          if (!mappedCol) return;
          const rawVal = cells[idx] ?? '';
          record[mappedCol.id] = coerceCellValue(rawVal, mappedCol);
        });

        const rowId = newId();
        const pos = nextPos++;
        insertStmt.run(rowId, col.id, JSON.stringify(record), pos, now, now);
        insertedRows.push({
          id: rowId,
          collectionId: col.id,
          data: record,
          position: pos,
          createdAt: now,
          updatedAt: now,
        });
      }

      db.prepare('UPDATE collections SET updated_at = ? WHERE id = ?').run(now, col.id);
    });

    res.json({ imported: insertedRows.length, rows: insertedRows });
  });

  return router;
}
