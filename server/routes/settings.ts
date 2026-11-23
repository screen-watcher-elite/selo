import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { AppSettings, StorageStats } from '../../shared/types';
import { HttpError } from '../app';
import {
  getSettings,
  nowIso,
  parseJson,
  saveSettings,
  toBool,
  withTransaction,
} from '../db';
import { rebuildSearchIndex } from '../db/search';
import { clearAllData, resetDemoData } from '../db/seed';

interface TableSpec {
  name: string;
  alias?: string;
  columns: readonly string[];
}

const BACKUP_TABLES: readonly TableSpec[] = [
  {
    name: 'projects',
    columns: [
      'id',
      'title',
      'description',
      'status',
      'color',
      'icon',
      'area',
      'target_date',
      'progress',
      'is_pinned',
      'position',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'milestones',
    columns: [
      'id',
      'project_id',
      'title',
      'description',
      'due_date',
      'completed',
      'completed_at',
      'position',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'tasks',
    columns: [
      'id',
      'title',
      'description',
      'status',
      'priority',
      'quadrant',
      'project_id',
      'milestone_id',
      'parent_task_id',
      'due_date',
      'scheduled_start',
      'estimated_minutes',
      'actual_minutes',
      'recurrence',
      'tags',
      'position',
      'completed_at',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'diary_entries',
    alias: 'diaryEntries',
    columns: [
      'id',
      'entry_date',
      'title',
      'content',
      'mood',
      'energy',
      'weather',
      'gratitude',
      'highlights',
      'tags',
      'word_count',
      'is_pinned',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'notes',
    columns: [
      'id',
      'title',
      'content',
      'folder',
      'project_id',
      'tags',
      'is_pinned',
      'is_template',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'note_links',
    alias: 'noteLinks',
    columns: ['source_note_id', 'target_note_id'],
  },
  {
    name: 'collections',
    columns: [
      'id',
      'title',
      'description',
      'icon',
      'columns',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'collection_rows',
    alias: 'collectionRows',
    columns: [
      'id',
      'collection_id',
      'data',
      'position',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'bookmarks',
    columns: [
      'id',
      'title',
      'url',
      'description',
      'category',
      'tags',
      'project_id',
      'is_pinned',
      'is_read',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'snippets',
    columns: [
      'id',
      'title',
      'language',
      'code',
      'description',
      'tags',
      'is_pinned',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'files',
    columns: [
      'id',
      'original_name',
      'stored_name',
      'mime_type',
      'size_bytes',
      'category',
      'description',
      'tags',
      'project_id',
      'created_at',
    ],
  },
  {
    name: 'habits',
    columns: [
      'id',
      'title',
      'description',
      'frequency',
      'target_per_day',
      'unit',
      'color',
      'icon',
      'is_archived',
      'position',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'habit_logs',
    alias: 'habitLogs',
    columns: ['id', 'habit_id', 'log_date', 'count', 'note', 'created_at'],
  },
  {
    name: 'goals',
    columns: [
      'id',
      'title',
      'description',
      'timeframe',
      'progress',
      'status',
      'project_id',
      'key_results',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'focus_sessions',
    alias: 'focusSessions',
    columns: [
      'id',
      'mode',
      'label',
      'task_id',
      'project_id',
      'started_at',
      'ended_at',
      'duration_minutes',
      'completed',
      'notes',
      'created_at',
    ],
  },
  {
    name: 'calendar_events',
    alias: 'calendarEvents',
    columns: [
      'id',
      'title',
      'description',
      'event_date',
      'start_time',
      'end_time',
      'all_day',
      'color',
      'category',
      'project_id',
      'task_id',
      'created_at',
      'updated_at',
    ],
  },
  {
    name: 'inbox_items',
    alias: 'inboxItems',
    columns: [
      'id',
      'content',
      'source',
      'processed',
      'processed_type',
      'processed_id',
      'created_at',
    ],
  },
];

function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(pin, salt, 64);
  return `${salt.toString('hex')}:${derived.toString('hex')}`;
}

function verifyPinHash(pin: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [saltHex, hashHex] = parts;
  if (!saltHex || !hashHex) return false;
  try {
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    if (salt.length === 0 || expected.length === 0) return false;
    const actual = crypto.scryptSync(pin, salt, expected.length);
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function getStoredPinHash(db: DatabaseSync): string | null {
  const row = db
    .prepare("SELECT value FROM settings WHERE key = 'pinHash'")
    .get() as { value: string } | undefined;
  return row?.value ?? null;
}

function getDirectorySizeBytes(dirPath: string): number {
  if (!dirPath || !fs.existsSync(dirPath)) return 0;
  let total = 0;
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        total += getDirectorySizeBytes(fullPath);
      } else if (entry.isFile()) {
        try {
          total += fs.statSync(fullPath).size;
        } catch {
          // ignore transient file errors
        }
      }
    }
  } catch {
    return 0;
  }
  return total;
}

function getDbFileSizeBytes(dbPath: string): number {
  if (!dbPath || dbPath === ':memory:') return 0;
  let total = 0;
  for (const suffix of ['', '-wal', '-shm']) {
    const target = `${dbPath}${suffix}`;
    try {
      if (fs.existsSync(target)) {
        total += fs.statSync(target).size;
      }
    } catch {
      // ignore stat errors
    }
  }
  return total;
}

function getStorageStats(
  db: DatabaseSync,
  dbPath: string,
  uploadsDir: string,
): StorageStats {
  const row = db
    .prepare(
      `
      SELECT
        (SELECT COUNT(*) FROM projects) AS projects,
        (SELECT COUNT(*) FROM milestones) AS milestones,
        (SELECT COUNT(*) FROM tasks) AS tasks,
        (SELECT COUNT(*) FROM diary_entries) AS diary_entries,
        (SELECT COUNT(*) FROM notes) AS notes,
        (SELECT COUNT(*) FROM collections) AS collections,
        (SELECT COUNT(*) FROM collection_rows) AS collection_rows,
        (SELECT COUNT(*) FROM bookmarks) AS bookmarks,
        (SELECT COUNT(*) FROM snippets) AS snippets,
        (SELECT COUNT(*) FROM files) AS files,
        (SELECT COUNT(*) FROM habits) AS habits,
        (SELECT COUNT(*) FROM goals) AS goals,
        (SELECT COUNT(*) FROM focus_sessions) AS focus_sessions,
        (SELECT COUNT(*) FROM calendar_events) AS calendar_events,
        (SELECT COUNT(*) FROM inbox_items) AS inbox_items
    `,
    )
    .get() as Record<string, number>;

  return {
    dbSizeBytes: getDbFileSizeBytes(dbPath),
    uploadsSizeBytes: getDirectorySizeBytes(uploadsDir),
    counts: {
      projects: row.projects ?? 0,
      milestones: row.milestones ?? 0,
      tasks: row.tasks ?? 0,
      diaryEntries: row.diary_entries ?? 0,
      notes: row.notes ?? 0,
      collections: row.collections ?? 0,
      collectionRows: row.collection_rows ?? 0,
      bookmarks: row.bookmarks ?? 0,
      snippets: row.snippets ?? 0,
      files: row.files ?? 0,
      habits: row.habits ?? 0,
      goals: row.goals ?? 0,
      focusSessions: row.focus_sessions ?? 0,
      calendarEvents: row.calendar_events ?? 0,
      inboxItems: row.inbox_items ?? 0,
    },
  };
}

function sortTasksParentFirst(
  rows: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  const byId = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    if (typeof r.id === 'string') {
      byId.set(r.id, r);
    }
  }
  const visited = new Set<string>();
  const ordered: Array<Record<string, unknown>> = [];

  const visit = (row: Record<string, unknown>, stack: Set<string>): void => {
    const id = typeof row.id === 'string' ? row.id : '';
    if (id && visited.has(id)) return;
    if (id && stack.has(id)) return;
    if (id) stack.add(id);

    const parentId =
      typeof row.parent_task_id === 'string' ? row.parent_task_id : null;
    if (parentId && byId.has(parentId) && !visited.has(parentId)) {
      visit(byId.get(parentId)!, stack);
    }
    if (id) {
      visited.add(id);
      stack.delete(id);
    }
    ordered.push(row);
  };

  for (const row of rows) {
    visit(row, new Set());
  }
  return ordered;
}

export function createSettingsRouter(
  db: DatabaseSync,
  dbPath: string,
  uploadsDir: string,
): Router {
  const router = Router();

  const buildSettingsResponse = (): AppSettings => ({
    ...getSettings(db),
    storageStats: getStorageStats(db, dbPath, uploadsDir),
  });

  router.get('/', (_req, res) => {
    res.json(buildSettingsResponse());
  });

  const handleUpdateSettings = (
    req: { body?: unknown },
    res: { json: (body: unknown) => void },
  ): void => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new HttpError(400, 'Settings payload must be an object');
    }

    const patch: Partial<AppSettings> = {};
    if (typeof body.userName === 'string') patch.userName = body.userName;
    if (body.theme === 'light' || body.theme === 'dark' || body.theme === 'system') {
      patch.theme = body.theme;
    }
    if (
      body.accent === 'ink' ||
      body.accent === 'sage' ||
      body.accent === 'terracotta' ||
      body.accent === 'cobalt' ||
      body.accent === 'amber'
    ) {
      patch.accent = body.accent;
    }
    if (body.density === 'comfortable' || body.density === 'compact') {
      patch.density = body.density;
    }
    if (
      typeof body.pomodoroMinutes === 'number' &&
      Number.isFinite(body.pomodoroMinutes) &&
      body.pomodoroMinutes > 0
    ) {
      patch.pomodoroMinutes = Math.round(body.pomodoroMinutes);
    }
    if (
      typeof body.shortBreakMinutes === 'number' &&
      Number.isFinite(body.shortBreakMinutes) &&
      body.shortBreakMinutes > 0
    ) {
      patch.shortBreakMinutes = Math.round(body.shortBreakMinutes);
    }
    if (
      typeof body.longBreakMinutes === 'number' &&
      Number.isFinite(body.longBreakMinutes) &&
      body.longBreakMinutes > 0
    ) {
      patch.longBreakMinutes = Math.round(body.longBreakMinutes);
    }
    if (typeof body.dailyIntention === 'string') {
      patch.dailyIntention = body.dailyIntention;
    }
    if (typeof body.dailyIntentionDate === 'string') {
      patch.dailyIntentionDate = body.dailyIntentionDate;
    }
    if (typeof body.diaryLocked === 'boolean') {
      patch.diaryLocked = body.diaryLocked;
    }
    if (typeof body.sidebarCollapsed === 'boolean') {
      patch.sidebarCollapsed = body.sidebarCollapsed;
    }
    if (typeof body.pinEnabled === 'boolean') {
      const hasPinHash = getStoredPinHash(db) !== null;
      if (!body.pinEnabled && hasPinHash) {
        throw new HttpError(
          403,
          'Cannot disable PIN lock via settings; use POST /api/settings/pin',
        );
      }
      if (body.pinEnabled && !hasPinHash) {
        throw new HttpError(
          403,
          'Cannot enable PIN lock without setting a PIN via POST /api/settings/pin',
        );
      }
      patch.pinEnabled = body.pinEnabled;
    }

    saveSettings(db, patch);
    res.json(buildSettingsResponse());
  };

  router.put('/', handleUpdateSettings);
  router.patch('/', handleUpdateSettings);

  router.post('/pin', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const action = typeof body.action === 'string' ? body.action.trim() : '';
    if (action !== 'set' && action !== 'disable') {
      throw new HttpError(400, 'PIN action must be "set" or "disable"');
    }

    const existingHash = getStoredPinHash(db);

    if (action === 'set') {
      const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
      if (pin.length < 4 || pin.length > 16) {
        throw new HttpError(400, 'PIN must be between 4 and 16 characters');
      }

      if (existingHash) {
        const currentPin =
          typeof body.currentPin === 'string' ? body.currentPin.trim() : '';
        if (!currentPin || !verifyPinHash(currentPin, existingHash)) {
          throw new HttpError(401, 'Current PIN is required and must match');
        }
      }

      const hashed = hashPin(pin);
      const now = nowIso();
      withTransaction(db, () => {
        db.prepare(
          `
          INSERT INTO settings (key, value, updated_at)
          VALUES ('pinHash', ?, ?)
          ON CONFLICT(key) DO UPDATE SET
            value = excluded.value,
            updated_at = excluded.updated_at
        `,
        ).run(hashed, now);
        saveSettings(db, { pinEnabled: true });
      });

      res.json({ pinEnabled: true });
      return;
    }

    // action === 'disable'
    if (existingHash) {
      const candidate =
        body.currentPin !== undefined
          ? String(body.currentPin)
          : typeof body.pin === 'string'
            ? body.pin
            : '';
      if (!candidate || !verifyPinHash(candidate, existingHash)) {
        throw new HttpError(401, 'Invalid PIN');
      }
    }

    withTransaction(db, () => {
      db.prepare("DELETE FROM settings WHERE key = 'pinHash'").run();
      saveSettings(db, { pinEnabled: false });
    });

    res.json({ pinEnabled: false });
  });

  router.post('/verify-pin', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const currentSettings = getSettings(db);
    const storedHash = getStoredPinHash(db);

    if (!currentSettings.pinEnabled || !storedHash) {
      res.json({ valid: true, ok: true });
      return;
    }

    const candidate = typeof body.pin === 'string' ? body.pin : '';
    const valid = candidate.length > 0 && verifyPinHash(candidate, storedHash);
    res.json({ valid, ok: valid });
  });

  router.get('/backup/export', (_req, res) => {
    const settings = getSettings(db);
    const tables: Record<string, unknown[]> = {};

    for (const spec of BACKUP_TABLES) {
      tables[spec.name] = db.prepare(`SELECT * FROM ${spec.name}`).all();
    }

    res.json({
      version: 1,
      exportedAt: nowIso(),
      settings,
      tables,
    });
  });

  router.post('/backup/import', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      body.version !== 1 ||
      !body.tables ||
      typeof body.tables !== 'object' ||
      Array.isArray(body.tables)
    ) {
      throw new HttpError(400, 'Invalid backup payload');
    }

    const rawTables = body.tables as Record<string, unknown>;

    for (const spec of BACKUP_TABLES) {
      const candidate =
        rawTables[spec.name] !== undefined
          ? rawTables[spec.name]
          : spec.alias && rawTables[spec.alias] !== undefined
            ? rawTables[spec.alias]
            : undefined;
      if (candidate !== undefined && !Array.isArray(candidate)) {
        throw new HttpError(400, `Invalid backup table "${spec.name}": expected array`);
      }
    }

    withTransaction(db, () => {
      clearAllData(db);

      for (const spec of BACKUP_TABLES) {
        const rawList = (rawTables[spec.name] ??
          (spec.alias ? rawTables[spec.alias] : undefined)) as unknown;
        if (!Array.isArray(rawList) || rawList.length === 0) continue;

        let rows = rawList.map((item) => {
          if (!item || typeof item !== 'object' || Array.isArray(item)) {
            throw new HttpError(400, `Invalid row object in backup table "${spec.name}"`);
          }
          return item as Record<string, unknown>;
        });

        if (spec.name === 'tasks') {
          rows = sortTasksParentFirst(rows);
        }

        const placeholders = spec.columns.map(() => '?').join(', ');
        const stmt = db.prepare(
          `INSERT INTO ${spec.name} (${spec.columns.join(', ')}) VALUES (${placeholders})`,
        );

        for (const row of rows) {
          const values: SQLInputValue[] = spec.columns.map((col) => {
            const val = row[col];
            if (val === undefined) return null;
            if (typeof val === 'boolean') return val ? 1 : 0;
            if (
              val === null ||
              typeof val === 'string' ||
              typeof val === 'number'
            ) {
              return val;
            }
            return JSON.stringify(val);
          });
          try {
            stmt.run(...values);
          } catch (err) {
            throw new HttpError(
              400,
              `Failed importing row into "${spec.name}": ${
                err instanceof Error ? err.message : 'invalid row'
              }`,
            );
          }
        }
      }

      if (body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings)) {
        const importedSettings = body.settings as Partial<AppSettings>;
        const hasPinHash = getStoredPinHash(db) !== null;
        saveSettings(db, {
          ...importedSettings,
          pinEnabled: hasPinHash ? Boolean(importedSettings.pinEnabled) : false,
        });
      }

      rebuildSearchIndex(db);
    });

    res.json({
      restored: true,
      settings: buildSettingsResponse(),
    });
  });

  router.get('/export/markdown', (_req, res) => {
    const diaryRows = db
      .prepare('SELECT * FROM diary_entries ORDER BY entry_date DESC')
      .all() as Array<{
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
    }>;

    const noteRows = db
      .prepare('SELECT * FROM notes ORDER BY folder ASC, title ASC')
      .all() as Array<{
      id: string;
      title: string;
      content: string;
      folder: string;
      project_id: string | null;
      tags: string;
      is_pinned: number;
      is_template: number;
      created_at: string;
      updated_at: string;
    }>;

    const diarySections = diaryRows.map((d) => {
      const gratitude = parseJson<string[]>(d.gratitude, []);
      const highlights = parseJson<string[]>(d.highlights, []);
      const tags = parseJson<string[]>(d.tags, []);
      const lines = [
        `## ${d.entry_date}${d.title ? ` — ${d.title}` : ''}`,
        '',
        `**Mood:** ${d.mood} · **Energy:** ${d.energy}/5${d.weather ? ` · **Weather:** ${d.weather}` : ''}${tags.length > 0 ? ` · **Tags:** ${tags.join(', ')}` : ''}`,
        '',
        d.content.trim(),
      ];
      if (highlights.length > 0) {
        lines.push('', '### Highlights', ...highlights.map((h) => `- ${h}`));
      }
      if (gratitude.length > 0) {
        lines.push('', '### Gratitude', ...gratitude.map((g) => `- ${g}`));
      }
      return lines.join('\n');
    });

    const diaryMarkdown =
      diarySections.length > 0
        ? `# Journal & Diary\n\n${diarySections.join('\n\n---\n\n')}`
        : '# Journal & Diary\n\n(No diary entries)';

    const notes = noteRows.map((n) => ({
      id: n.id,
      title: n.title,
      folder: n.folder,
      content: n.content,
      tags: parseJson<string[]>(n.tags, []),
      isPinned: toBool(n.is_pinned),
      isTemplate: toBool(n.is_template),
      createdAt: n.created_at,
      updatedAt: n.updated_at,
    }));

    const notesSection =
      notes.length > 0
        ? `# Knowledge Base Notes\n\n${notes
            .map(
              (n) =>
                `## ${n.title}\n\n**Folder:** ${n.folder}${n.tags.length > 0 ? ` · **Tags:** ${n.tags.join(', ')}` : ''}\n\n${n.content.trim()}`,
            )
            .join('\n\n---\n\n')}`
        : '# Knowledge Base Notes\n\n(No notes)';

    const combinedMarkdown = `${diaryMarkdown}\n\n---\n\n${notesSection}\n`;

    res.json({
      diaryMarkdown,
      notes,
      combinedMarkdown,
    });
  });

  router.post('/demo/reset', (_req, res) => {
    resetDemoData(db);
    res.json({ reset: true });
  });

  router.post('/demo/clear', (_req, res) => {
    clearAllData(db);
    res.json({ cleared: true });
  });

  return router;
}
