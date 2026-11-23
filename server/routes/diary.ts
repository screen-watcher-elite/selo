import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type {
  DiaryActivity,
  DiaryEntry,
  DiaryHeatmapDay,
  DiaryMood,
  FocusMode,
} from '../../shared/types';
import { newId, nowIso, parseJson, toBool, toInt, withTransaction } from '../db';
import { removeSearchIndex, syncSearchIndex } from '../db/search';
import { HttpError } from '../app';
import {
  assertEnum,
  escapeLike,
  normalizeStringArray,
  runRoute,
} from './tasks';

const DIARY_MOODS: ReadonlySet<DiaryMood> = new Set([
  'great',
  'good',
  'okay',
  'low',
  'rough',
]);

export interface DiaryRow {
  id: string;
  entry_date: string;
  title: string;
  content: string;
  mood: string;
  energy: number;
  weather: string;
  gratitude: string;
  highlights: string;
  tags: string;
  word_count: number;
  is_pinned: number;
  created_at: string;
  updated_at: string;
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function mapDiaryRow(row: DiaryRow): DiaryEntry {
  return {
    id: row.id,
    entryDate: row.entry_date,
    title: row.title,
    content: row.content,
    mood: row.mood as DiaryMood,
    energy: Number(row.energy ?? 3),
    weather: row.weather,
    gratitude: parseJson<string[]>(row.gratitude, []),
    highlights: parseJson<string[]>(row.highlights, []),
    tags: parseJson<string[]>(row.tags, []),
    wordCount: Number(row.word_count ?? 0),
    isPinned: toBool(row.is_pinned),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function assertIsoDate(value: string, label = 'date'): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, `Invalid ${label} format; expected YYYY-MM-DD`);
  }
  return value;
}

function clampEnergy(value: unknown, fallback: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) {
    throw new HttpError(400, 'energy must be a number between 1 and 5');
  }
  return Math.max(1, Math.min(5, Math.round(n)));
}

/**
 * Express router factory for `/api/diary`.
 */
export function createDiaryRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get(
    '/',
    runRoute((req, res) => {
      const { search, mood, tag, limit, offset } = req.query as Record<
        string,
        string | undefined
      >;

      const clauses: string[] = [];
      const params: Array<string | number> = [];

      if (mood && mood !== 'all') {
        const validMood = assertEnum(mood, DIARY_MOODS, 'mood');
        clauses.push('mood = ?');
        params.push(validMood);
      }

      if (tag && tag.trim()) {
        clauses.push(
          'EXISTS (SELECT 1 FROM json_each(diary_entries.tags) WHERE LOWER(value) = LOWER(?))',
        );
        params.push(tag.trim());
      }

      if (search && search.trim()) {
        const pattern = `%${escapeLike(search.trim())}%`;
        clauses.push(
          `(title LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\' OR weather LIKE ? ESCAPE '\\'
            OR gratitude LIKE ? ESCAPE '\\' OR highlights LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\')`,
        );
        params.push(pattern, pattern, pattern, pattern, pattern, pattern);
      }

      const parsedLimit = limit !== undefined ? Number(limit) : 100;
      const safeLimit = Number.isFinite(parsedLimit)
        ? Math.max(1, Math.min(500, Math.floor(parsedLimit)))
        : 100;
      const parsedOffset = offset !== undefined ? Number(offset) : 0;
      const safeOffset = Number.isFinite(parsedOffset)
        ? Math.max(0, Math.floor(parsedOffset))
        : 0;

      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const rows = db
        .prepare(
          `
          SELECT * FROM diary_entries
          ${whereSql}
          ORDER BY entry_date DESC
          LIMIT ? OFFSET ?
        `,
        )
        .all(...params, safeLimit, safeOffset) as unknown as DiaryRow[];

      res.json(rows.map(mapDiaryRow));
    }),
  );

  router.get(
    '/heatmap/:year',
    runRoute((req, res) => {
      const year = req.params.year;
      if (!/^\d{4}$/.test(year)) {
        throw new HttpError(400, 'Invalid year format; expected YYYY');
      }

      const rows = db
        .prepare(
          `
          SELECT entry_date, mood, energy, word_count
          FROM diary_entries
          WHERE entry_date LIKE ?
          ORDER BY entry_date ASC
        `,
        )
        .all(`${year}-%`) as Array<{
        entry_date: string;
        mood: string | null;
        energy: number | null;
        word_count: number;
      }>;

      const days: DiaryHeatmapDay[] = rows.map((r) => ({
        date: r.entry_date,
        mood: (r.mood as DiaryMood | null) ?? null,
        energy: r.energy !== null ? Number(r.energy) : null,
        wordCount: Number(r.word_count ?? 0),
      }));

      res.json(days);
    }),
  );

  router.get(
    '/on-this-day/:date',
    runRoute((req, res) => {
      const date = assertIsoDate(req.params.date);
      const mmDd = date.slice(4); // "-MM-DD"

      const rows = db
        .prepare(
          `
          SELECT * FROM diary_entries
          WHERE entry_date LIKE ? AND entry_date < ?
          ORDER BY entry_date DESC
        `,
        )
        .all(`%${mmDd}`, date) as unknown as DiaryRow[];

      res.json(rows.map(mapDiaryRow));
    }),
  );

  router.get(
    '/:date/activity',
    runRoute((req, res) => {
      const date = assertIsoDate(req.params.date);

      const taskRows = db
        .prepare(
          `
          SELECT t.id, t.title, p.title AS project_title
          FROM tasks t
          LEFT JOIN projects p ON t.project_id = p.id
          WHERE substr(t.completed_at, 1, 10) = ?
          ORDER BY t.completed_at DESC
        `,
        )
        .all(date) as Array<{
        id: string;
        title: string;
        project_title: string | null;
      }>;

      const focusRows = db
        .prepare(
          `
          SELECT id, mode, label, duration_minutes
          FROM focus_sessions
          WHERE substr(started_at, 1, 10) = ?
          ORDER BY started_at DESC
        `,
        )
        .all(date) as Array<{
        id: string;
        mode: string;
        label: string;
        duration_minutes: number;
      }>;

      const habitRows = db
        .prepare(
          `
          SELECT h.id, h.title, h.color
          FROM habit_logs hl
          JOIN habits h ON hl.habit_id = h.id
          WHERE hl.log_date = ? AND hl.count > 0
          ORDER BY h.position ASC, h.title ASC
        `,
        )
        .all(date) as Array<{
        id: string;
        title: string;
        color: string;
      }>;

      const taskItems = taskRows.map((r) => ({
        id: r.id,
        title: r.title,
        projectTitle: r.project_title ?? null,
      }));
      const focusItems = focusRows.map((r) => ({
        id: r.id,
        label: r.label,
        durationMinutes: Number(r.duration_minutes ?? 0),
        mode: r.mode as FocusMode,
      }));
      const habitItems = habitRows.map((r) => ({
        id: r.id,
        title: r.title,
        color: r.color,
      }));

      const activity: DiaryActivity = {
        date,
        completedTasks: taskItems.length,
        focusMinutes: focusItems.reduce((sum, s) => sum + s.durationMinutes, 0),
        completedHabits: habitItems.length,
        taskItems,
        habitItems,
        focusItems,
      };

      res.json(activity);
    }),
  );

  router.get(
    '/:date',
    runRoute((req, res) => {
      const date = assertIsoDate(req.params.date);
      const row = db
        .prepare('SELECT * FROM diary_entries WHERE entry_date = ?')
        .get(date) as unknown as DiaryRow | undefined;
      if (!row) {
        throw new HttpError(404, 'No diary entry for this date');
      }
      res.json(mapDiaryRow(row));
    }),
  );

  router.put(
    '/:date',
    runRoute((req, res) => {
      const date = assertIsoDate(req.params.date);
      const body = req.body ?? {};
      const existing = db
        .prepare('SELECT * FROM diary_entries WHERE entry_date = ?')
        .get(date) as unknown as DiaryRow | undefined;

      const title =
        body.title !== undefined
          ? String(body.title)
          : (existing?.title ?? '');
      const content =
        body.content !== undefined
          ? String(body.content)
          : (existing?.content ?? '');
      const mood =
        body.mood !== undefined
          ? assertEnum(body.mood, DIARY_MOODS, 'mood')
          : ((existing?.mood as DiaryMood) ?? 'okay');
      const energy = clampEnergy(body.energy, existing?.energy ?? 3);
      const weather =
        body.weather !== undefined
          ? String(body.weather)
          : (existing?.weather ?? '');
      const gratitude =
        body.gratitude !== undefined
          ? normalizeStringArray(body.gratitude)
          : existing
            ? parseJson<string[]>(existing.gratitude, [])
            : [];
      const highlights =
        body.highlights !== undefined
          ? normalizeStringArray(body.highlights)
          : existing
            ? parseJson<string[]>(existing.highlights, [])
            : [];
      const tags =
        body.tags !== undefined
          ? normalizeStringArray(body.tags)
          : existing
            ? parseJson<string[]>(existing.tags, [])
            : [];
      const isPinned =
        body.isPinned !== undefined
          ? Boolean(body.isPinned)
          : existing
            ? toBool(existing.is_pinned)
            : false;

      const wordCount = countWords(content);
      const now = nowIso();
      const id = existing?.id ?? newId();

      withTransaction(db, () => {
        if (existing) {
          db.prepare(
            `
            UPDATE diary_entries
            SET title = ?, content = ?, mood = ?, energy = ?, weather = ?,
                gratitude = ?, highlights = ?, tags = ?, word_count = ?,
                is_pinned = ?, updated_at = ?
            WHERE id = ?
          `,
          ).run(
            title,
            content,
            mood,
            energy,
            weather,
            JSON.stringify(gratitude),
            JSON.stringify(highlights),
            JSON.stringify(tags),
            wordCount,
            toInt(isPinned),
            now,
            existing.id,
          );
        } else {
          db.prepare(
            `
            INSERT INTO diary_entries (
              id, entry_date, title, content, mood, energy, weather,
              gratitude, highlights, tags, word_count, is_pinned, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `,
          ).run(
            id,
            date,
            title,
            content,
            mood,
            energy,
            weather,
            JSON.stringify(gratitude),
            JSON.stringify(highlights),
            JSON.stringify(tags),
            wordCount,
            toInt(isPinned),
            now,
            now,
          );
        }

        const displayTitle = title || `Journal — ${date}`;
        syncSearchIndex(
          db,
          'diary',
          id,
          displayTitle,
          `${date} ${mood} ${content}`,
          tags,
        );
      });

      const saved = db
        .prepare('SELECT * FROM diary_entries WHERE id = ?')
        .get(id) as unknown as DiaryRow;
      res.json(mapDiaryRow(saved));
    }),
  );

  router.delete(
    '/:date',
    runRoute((req, res) => {
      const date = assertIsoDate(req.params.date);
      const existing = db
        .prepare('SELECT id FROM diary_entries WHERE entry_date = ?')
        .get(date) as { id: string } | undefined;
      if (!existing) {
        throw new HttpError(404, 'No diary entry for this date');
      }

      withTransaction(db, () => {
        db.prepare('DELETE FROM diary_entries WHERE id = ?').run(existing.id);
        removeSearchIndex(db, 'diary', existing.id);
      });

      res.json({ deleted: true, date });
    }),
  );

  return router;
}
