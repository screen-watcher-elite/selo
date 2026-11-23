import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { HttpError } from '../app';
import {
  addDaysIso,
  initDb,
  newId,
  nowIso,
  todayIso,
} from '../db';
import { searchFts } from '../db/search';
import { clearAllData, resetDemoData } from '../db/seed';
import { createAnalyticsRouter } from '../routes/analytics';
import { createBookmarksRouter } from '../routes/bookmarks';
import { createCalendarRouter } from '../routes/calendar';
import { createCollectionsRouter } from '../routes/collections';
import { createFilesRouter } from '../routes/files';
import { createFocusRouter } from '../routes/focus';
import { createGoalsRouter } from '../routes/goals';
import { createHabitsRouter } from '../routes/habits';
import { createInboxRouter } from '../routes/inbox';
import { createSettingsRouter } from '../routes/settings';
import { createSnippetsRouter } from '../routes/snippets';

function createTestApp(
  db: DatabaseSync,
  dbPath: string,
  uploadsDir: string,
): express.Express {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use('/api/collections', createCollectionsRouter(db));
  app.use('/api/bookmarks', createBookmarksRouter(db));
  app.use('/api/snippets', createSnippetsRouter(db));
  app.use('/api/files', createFilesRouter(db, uploadsDir));
  app.use('/api/habits', createHabitsRouter(db));
  app.use('/api/goals', createGoalsRouter(db));
  app.use('/api/focus', createFocusRouter(db));
  app.use('/api/calendar', createCalendarRouter(db));
  app.use('/api/inbox', createInboxRouter(db));
  app.use('/api/analytics', createAnalyticsRouter(db));
  app.use('/api/settings', createSettingsRouter(db, dbPath, uploadsDir));

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  app.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      const status =
        err instanceof HttpError
          ? err.status
          : typeof (err as { status?: unknown })?.status === 'number'
            ? (err as { status: number }).status
            : 500;
      const message = err instanceof Error ? err.message : 'Internal server error';
      res.status(status).json({ error: message });
    },
  );

  return app;
}

describe('Stage 2 Vault, Productivity, Analytics & Settings Routes', () => {
  let db: DatabaseSync;
  let uploadsDir: string;
  let app: express.Express;

  beforeAll(() => {
    db = initDb(':memory:');
    uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'self-manage-vault-'));
    app = createTestApp(db, ':memory:', uploadsDir);
  });

  beforeEach(() => {
    clearAllData(db);
    db.exec('DELETE FROM settings');
  });

  afterAll(() => {
    try {
      db.close();
    } catch {
      // ignore close errors
    }
    fs.rmSync(uploadsDir, { recursive: true, force: true });
  });

  // -------------------------------------------------------------------------
  // 1. Collections & RFC-4180 CSV Import/Export
  // -------------------------------------------------------------------------
  describe('Collections & CSV Import/Export', () => {
    it('supports collection CRUD, row CRUD, RFC-4180 CSV import/export, and FTS sync', async () => {
      const createRes = await request(app)
        .post('/api/collections')
        .send({
          title: 'Books Catalog',
          description: 'Curated engineering books',
          icon: 'book',
          columns: [
            { id: 'title', name: 'Title', type: 'text' },
            { id: 'rating', name: 'Rating', type: 'number' },
            { id: 'read', name: 'Read', type: 'checkbox' },
            { id: 'notes', name: 'Notes', type: 'text' },
          ],
        })
        .expect(201);

      const colId = createRes.body.id as string;
      expect(createRes.body.rowCount).toBe(0);
      expect(searchFts(db, 'Catalog', 'collection')).toHaveLength(1);

      // Update collection
      const patchColRes = await request(app)
        .patch(`/api/collections/${colId}`)
        .send({ title: 'Books & Essays Catalog' })
        .expect(200);
      expect(patchColRes.body.title).toBe('Books & Essays Catalog');

      // Add and patch row
      const rowRes = await request(app)
        .post(`/api/collections/${colId}/rows`)
        .send({
          data: { title: 'DDIA', rating: 5, read: true, notes: 'Must read' },
        })
        .expect(201);
      const rowId = rowRes.body.id as string;

      const patchRowRes = await request(app)
        .patch(`/api/collections/${colId}/rows/${rowId}`)
        .send({ data: { notes: 'Updated note' } })
        .expect(200);
      expect(patchRowRes.body.data.title).toBe('DDIA');
      expect(patchRowRes.body.data.notes).toBe('Updated note');

      // RFC-4180 CSV Import with commas, escaped quotes, and multiline field
      const csvInput = [
        'Title,Rating,Read,Notes',
        '"Designing, Building & Testing",4,true,"He said ""clean code""\nSecond line"',
        '"Local-First Software",5,false,"Plain note"',
      ].join('\r\n');

      const importRes = await request(app)
        .post(`/api/collections/${colId}/import.csv`)
        .send({ csv: csvInput })
        .expect(200);
      expect(importRes.body.imported).toBe(2);
      expect(importRes.body.rows).toHaveLength(2);
      expect(importRes.body.rows[0].data).toEqual({
        title: 'Designing, Building & Testing',
        rating: 4,
        read: true,
        notes: 'He said "clean code"\nSecond line',
      });

      // List collections includes updated rowCount
      const listRes = await request(app).get('/api/collections').expect(200);
      expect(listRes.body[0].rowCount).toBe(3);

      // Export CSV preserves RFC-4180 escaping
      const exportRes = await request(app)
        .get(`/api/collections/${colId}/export.csv`)
        .expect(200);
      expect(exportRes.headers['content-type']).toContain('text/csv');
      expect(exportRes.text).toContain('Title,Rating,Read,Notes');
      expect(exportRes.text).toContain('"Designing, Building & Testing"');
      expect(exportRes.text).toContain('"He said ""clean code""\nSecond line"');

      // Delete row
      await request(app)
        .delete(`/api/collections/${colId}/rows/${rowId}`)
        .expect(200);
      const rowsAfterDelete = await request(app)
        .get(`/api/collections/${colId}/rows`)
        .expect(200);
      expect(rowsAfterDelete.body).toHaveLength(2);

      // Delete collection
      await request(app).delete(`/api/collections/${colId}`).expect(200);
      expect(searchFts(db, 'Catalog', 'collection')).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------
  // 2. Bookmarks & Snippets
  // -------------------------------------------------------------------------
  describe('Bookmarks & Snippets', () => {
    it('supports Bookmark CRUD, filters, and FTS5 sync', async () => {
      const projId = newId();
      const now = nowIso();
      db.prepare(
        `INSERT INTO projects (id, title, created_at, updated_at) VALUES (?, 'Alpha', ?, ?)`,
      ).run(projId, now, now);

      const b1 = await request(app)
        .post('/api/bookmarks')
        .send({
          title: 'SQLite FTS5 Guide',
          url: 'https://sqlite.org/fts5.html',
          description: 'Full-text search documentation',
          category: 'Docs',
          tags: ['sqlite', 'fts5'],
          projectId: projId,
          isPinned: true,
          isRead: false,
        })
        .expect(201);

      await request(app)
        .post('/api/bookmarks')
        .send({
          title: 'Typography Manual',
          url: 'https://practicaltypography.com/',
          category: 'Design',
          isPinned: false,
          isRead: true,
        })
        .expect(201);

      expect(searchFts(db, 'sqlite', 'bookmark')).toHaveLength(1);

      const unreadRes = await request(app)
        .get('/api/bookmarks?unread=true&pinned=true')
        .expect(200);
      expect(unreadRes.body).toHaveLength(1);
      expect(unreadRes.body[0].id).toBe(b1.body.id);

      const projFiltered = await request(app)
        .get(`/api/bookmarks?projectId=${projId}&search=FTS5`)
        .expect(200);
      expect(projFiltered.body).toHaveLength(1);

      const updated = await request(app)
        .patch(`/api/bookmarks/${b1.body.id}`)
        .send({ isRead: true, title: 'SQLite FTS5 Reference' })
        .expect(200);
      expect(updated.body.isRead).toBe(true);
      expect(searchFts(db, 'Reference', 'bookmark')).toHaveLength(1);

      await request(app).delete(`/api/bookmarks/${b1.body.id}`).expect(200);
      expect(searchFts(db, 'Reference', 'bookmark')).toHaveLength(0);
    });

    it('supports Snippet CRUD, filters, and FTS5 sync', async () => {
      const s1 = await request(app)
        .post('/api/snippets')
        .send({
          title: 'Debounce Helper',
          language: 'typescript',
          code: 'export const debounce = () => {};',
          description: 'Simple debounce utility',
          tags: ['utils', 'ts'],
          isPinned: true,
        })
        .expect(201);

      await request(app)
        .post('/api/snippets')
        .send({
          title: 'Warm Paper CSS',
          language: 'css',
          code: ':root { --canvas: #FAF9F6; }',
          isPinned: false,
        })
        .expect(201);

      expect(searchFts(db, 'Debounce', 'snippet')).toHaveLength(1);

      const filtered = await request(app)
        .get('/api/snippets?language=typescript&pinned=true&search=utility')
        .expect(200);
      expect(filtered.body).toHaveLength(1);
      expect(filtered.body[0].id).toBe(s1.body.id);

      const updated = await request(app)
        .patch(`/api/snippets/${s1.body.id}`)
        .send({ title: 'Typed Debounce Helper', isPinned: false })
        .expect(200);
      expect(updated.body.isPinned).toBe(false);

      await request(app).delete(`/api/snippets/${s1.body.id}`).expect(200);
      expect(searchFts(db, 'Debounce', 'snippet')).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------
  // 3. Files Vault (Disk Storage, Content Streaming, Download, Delete)
  // -------------------------------------------------------------------------
  describe('Files Vault', () => {
    it('uploads, filters, updates, streams inline/download, guards traversal, and deletes safely', async () => {
      const uploadRes = await request(app)
        .post('/api/files/upload')
        .field('category', 'Specs')
        .field('description', 'Architecture overview text')
        .field('tags', 'spec, architecture')
        .attach('file', Buffer.from('Hello Vault World!', 'utf8'), {
          filename: 'architecture.txt',
          contentType: 'text/plain',
        })
        .expect(201);

      const fileId = uploadRes.body.id as string;
      const storedName = uploadRes.body.storedName as string;
      expect(uploadRes.body.originalName).toBe('architecture.txt');
      expect(uploadRes.body.tags).toEqual(['spec', 'architecture']);
      expect(fs.existsSync(path.join(uploadsDir, storedName))).toBe(true);
      expect(searchFts(db, 'architecture', 'file')).toHaveLength(1);

      const listRes = await request(app)
        .get('/api/files?category=Specs&search=overview')
        .expect(200);
      expect(listRes.body).toHaveLength(1);

      const patchRes = await request(app)
        .patch(`/api/files/${fileId}`)
        .send({ description: 'Updated spec notes', tags: ['v1'] })
        .expect(200);
      expect(patchRes.body.description).toBe('Updated spec notes');
      expect(patchRes.body.tags).toEqual(['v1']);

      const contentRes = await request(app)
        .get(`/api/files/${fileId}/content`)
        .expect(200);
      expect(contentRes.headers['content-type']).toContain('text/plain');
      expect(contentRes.headers['content-disposition']).toContain('inline');
      expect(contentRes.text).toBe('Hello Vault World!');

      const downloadRes = await request(app)
        .get(`/api/files/${fileId}/download`)
        .expect(200);
      expect(downloadRes.headers['content-disposition']).toContain('attachment');
      expect(downloadRes.headers['content-disposition']).toContain('architecture.txt');
      expect(downloadRes.text).toBe('Hello Vault World!');

      // Traversal guard check if DB stored_name were tampered
      const evilId = newId();
      db.prepare(
        `INSERT INTO files (id, original_name, stored_name, mime_type, size_bytes, created_at)
         VALUES (?, 'evil.txt', '../evil.txt', 'text/plain', 10, ?)`,
      ).run(evilId, nowIso());
      await request(app).get(`/api/files/${evilId}/content`).expect(400);
      db.prepare('DELETE FROM files WHERE id = ?').run(evilId);

      // Delete removes DB row, FTS entry, and file on disk
      await request(app).delete(`/api/files/${fileId}`).expect(200);
      expect(fs.existsSync(path.join(uploadsDir, storedName))).toBe(false);
      expect(searchFts(db, 'architecture', 'file')).toHaveLength(0);

      // Deleting when disk file already removed does not fail (ENOENT ignored)
      const ghostRes = await request(app)
        .post('/api/files/upload')
        .attach('file', Buffer.from('temp'), 'temp.txt')
        .expect(201);
      fs.unlinkSync(path.join(uploadsDir, ghostRes.body.storedName as string));
      await request(app).delete(`/api/files/${ghostRes.body.id}`).expect(200);
    });
  });

  // -------------------------------------------------------------------------
  // 4. Habits & Streak Math
  // -------------------------------------------------------------------------
  describe('Habits & Streak Math', () => {
    it('computes currentStreak, longestStreak, 90-day logs window, and completionRate accurately', async () => {
      const today = todayIso();
      const habitRes = await request(app)
        .post('/api/habits')
        .send({
          title: 'Deep Reading',
          frequency: 'daily',
          targetPerDay: 20,
          unit: 'min',
        })
        .expect(201);
      const habitId = habitRes.body.id as string;

      // Insert an old 4-day streak 110 days ago (outside 90-day logs array, but counts for longestStreak)
      for (const offset of [-113, -112, -111, -110]) {
        await request(app)
          .post(`/api/habits/${habitId}/log`)
          .send({ date: addDaysIso(today, offset), count: 25 })
          .expect(200);
      }

      // Log yesterday and day before (today NOT logged yet -> streak still 2)
      await request(app)
        .post(`/api/habits/${habitId}/log`)
        .send({ date: addDaysIso(today, -2), count: 20 })
        .expect(200);
      const beforeTodayRes = await request(app)
        .post(`/api/habits/${habitId}/log`)
        .send({ date: addDaysIso(today, -1), count: 30 })
        .expect(200);

      expect(beforeTodayRes.body.todayCount).toBe(0);
      expect(beforeTodayRes.body.currentStreak).toBe(2);
      expect(beforeTodayRes.body.longestStreak).toBe(4);
      expect(beforeTodayRes.body.logs).toHaveLength(2); // only last 90 days

      // Log today below target (10 < 20): todayCount updates, streak stays 2 from yesterday
      const partialRes = await request(app)
        .post(`/api/habits/${habitId}/log`)
        .send({ date: today, count: 10 })
        .expect(200);
      expect(partialRes.body.todayCount).toBe(10);
      expect(partialRes.body.currentStreak).toBe(2);

      // Log today meeting target (20): currentStreak becomes 3
      const completeTodayRes = await request(app)
        .post(`/api/habits/${habitId}/log`)
        .send({ date: today, count: 20 })
        .expect(200);
      expect(completeTodayRes.body.todayCount).toBe(20);
      expect(completeTodayRes.body.currentStreak).toBe(3);
      expect(completeTodayRes.body.longestStreak).toBe(4);

      // Clearing log with count <= 0 removes today's log cleanly
      const clearedRes = await request(app)
        .post(`/api/habits/${habitId}/log`)
        .send({ date: today, count: 0 })
        .expect(200);
      expect(clearedRes.body.todayCount).toBe(0);
      expect(clearedRes.body.currentStreak).toBe(2);

      // Archive filtering
      await request(app)
        .patch(`/api/habits/${habitId}`)
        .send({ isArchived: true })
        .expect(200);
      const activeList = await request(app).get('/api/habits').expect(200);
      expect(activeList.body).toHaveLength(0);
      const allList = await request(app)
        .get('/api/habits?includeArchived=true')
        .expect(200);
      expect(allList.body).toHaveLength(1);
    });

    it('preserves weekdays habit streak across weekends', async () => {
      const weekdayHabit = await request(app)
        .post('/api/habits')
        .send({ title: 'Weekday Review', frequency: 'weekdays', targetPerDay: 1 })
        .expect(201);
      const id = weekdayHabit.body.id as string;

      // Pick a known recent Friday and following Monday on or before today
      const today = todayIso();
      let cursor = today;
      while (true) {
        const [y, m, d] = cursor.split('-').map(Number);
        if (new Date(y, m - 1, d).getDay() === 1) break; // Monday
        cursor = addDaysIso(cursor, -1);
      }
      const monday = cursor;
      const friday = addDaysIso(monday, -3);

      await request(app)
        .post(`/api/habits/${id}/log`)
        .send({ date: friday, count: 1 })
        .expect(200);
      const monRes = await request(app)
        .post(`/api/habits/${id}/log`)
        .send({ date: monday, count: 1 })
        .expect(200);

      expect(monRes.body.longestStreak).toBe(2);
    });
  });

  // -------------------------------------------------------------------------
  // 5. Goals & Key Result Progress
  // -------------------------------------------------------------------------
  describe('Goals & Key Results', () => {
    it('auto-computes progress from keyResults and respects explicit progress override', async () => {
      const createRes = await request(app)
        .post('/api/goals')
        .send({
          title: 'Launch v1',
          timeframe: 'Q4 2026',
          keyResults: [
            { title: 'Modules', current: 5, target: 10, unit: 'mods' },
            { title: 'Specs', current: 1, target: 4, unit: 'specs' },
          ],
        })
        .expect(201);

      expect(createRes.body.progress).toBe(38); // (0.5 + 0.25)/2 = 37.5 -> 38
      const goalId = createRes.body.id as string;

      // Update keyResults -> progress auto-recomputes to 75
      const krUpdateRes = await request(app)
        .patch(`/api/goals/${goalId}`)
        .send({
          keyResults: [
            { title: 'Modules', current: 10, target: 10, unit: 'mods' },
            { title: 'Specs', current: 2, target: 4, unit: 'specs' },
          ],
        })
        .expect(200);
      expect(krUpdateRes.body.progress).toBe(75);

      // Explicit progress override
      const forcedRes = await request(app)
        .patch(`/api/goals/${goalId}`)
        .send({ progress: 90 })
        .expect(200);
      expect(forcedRes.body.progress).toBe(90);

      const listRes = await request(app)
        .get('/api/goals?status=active&timeframe=Q4%202026')
        .expect(200);
      expect(listRes.body).toHaveLength(1);
      expect(searchFts(db, 'Launch', 'goal')).toHaveLength(1);

      await request(app).delete(`/api/goals/${goalId}`).expect(200);
      expect(searchFts(db, 'Launch', 'goal')).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------
  // 6. Focus Sessions & Task Actual Minutes
  // -------------------------------------------------------------------------
  describe('Focus Sessions', () => {
    it('creates sessions, atomically increments task actual_minutes, and computes stats', async () => {
      const now = nowIso();
      const projId = newId();
      const taskId = newId();
      db.prepare(
        `INSERT INTO projects (id, title, created_at, updated_at) VALUES (?, 'Focus Proj', ?, ?)`,
      ).run(projId, now, now);
      db.prepare(
        `INSERT INTO tasks (id, title, project_id, actual_minutes, created_at, updated_at)
         VALUES (?, 'Build API', ?, 0, ?, ?)`,
      ).run(taskId, projId, now, now);

      const s1 = await request(app)
        .post('/api/focus/sessions')
        .send({
          mode: 'pomodoro',
          label: 'Build API sprint 1',
          taskId,
          durationMinutes: 25,
          completed: true,
        })
        .expect(201);

      expect(s1.body.taskTitle).toBe('Build API');
      expect(s1.body.projectTitle).toBe('Focus Proj');
      expect(s1.body.projectId).toBe(projId);

      await request(app)
        .post('/api/focus/sessions')
        .send({
          mode: 'deep_work',
          label: 'Build API sprint 2',
          taskId,
          durationMinutes: 15,
        })
        .expect(201);

      const taskRow = db
        .prepare('SELECT actual_minutes FROM tasks WHERE id = ?')
        .get(taskId) as { actual_minutes: number };
      expect(taskRow.actual_minutes).toBe(40);

      const sessionsRes = await request(app)
        .get(`/api/focus/sessions?projectId=${projId}&limit=5`)
        .expect(200);
      expect(sessionsRes.body).toHaveLength(2);

      const statsRes = await request(app).get('/api/focus/stats').expect(200);
      expect(statsRes.body.todayMinutes).toBe(40);
      expect(statsRes.body.todaySessions).toBe(2);
      expect(statsRes.body.weekMinutes).toBe(40);
      expect(statsRes.body.totalMinutes).toBe(40);
    });
  });

  // -------------------------------------------------------------------------
  // 7. Unified Calendar
  // -------------------------------------------------------------------------
  describe('Unified Calendar', () => {
    it('manages events and returns unified events, tasks, milestones, and diary summaries', async () => {
      const today = todayIso();
      const now = nowIso();
      const projId = newId();
      db.prepare(
        `INSERT INTO projects (id, title, color, created_at, updated_at) VALUES (?, 'Calendar Proj', '#3B6E52', ?, ?)`,
      ).run(projId, now, now);
      db.prepare(
        `INSERT INTO milestones (id, project_id, title, due_date, created_at, updated_at)
         VALUES (?, ?, 'Ship Beta', ?, ?, ?)`,
      ).run(newId(), projId, today, now, now);
      db.prepare(
        `INSERT INTO tasks (id, title, project_id, due_date, created_at, updated_at)
         VALUES (?, 'Due Task', ?, ?, ?, ?)`,
      ).run(newId(), projId, today, now, now);
      db.prepare(
        `INSERT INTO diary_entries (id, entry_date, title, content, mood, energy, created_at, updated_at)
         VALUES (?, ?, 'Good Day', 'Writing...', 'great', 5, ?, ?)`,
      ).run(newId(), today, now, now);

      const evRes = await request(app)
        .post('/api/calendar/events')
        .send({
          title: 'Design Sync',
          eventDate: today,
          startTime: '10:00',
          endTime: '11:00',
          projectId: projId,
        })
        .expect(201);
      const evId = evRes.body.id as string;
      expect(searchFts(db, 'Design Sync', 'event')).toHaveLength(1);

      await request(app)
        .patch(`/api/calendar/events/${evId}`)
        .send({ title: 'Architecture Sync' })
        .expect(200);

      const unifiedRes = await request(app)
        .get(`/api/calendar/unified?start=${addDaysIso(today, -1)}&end=${addDaysIso(today, 1)}`)
        .expect(200);

      expect(unifiedRes.body.events).toHaveLength(1);
      expect(unifiedRes.body.events[0].title).toBe('Architecture Sync');
      expect(unifiedRes.body.tasks).toHaveLength(1);
      expect(unifiedRes.body.milestones).toHaveLength(1);
      expect(unifiedRes.body.milestones[0].projectTitle).toBe('Calendar Proj');
      expect(unifiedRes.body.diaryEntries).toHaveLength(1);
      expect(unifiedRes.body.diaryEntries[0].mood).toBe('great');

      await request(app).delete(`/api/calendar/events/${evId}`).expect(200);
      expect(searchFts(db, 'Architecture Sync', 'event')).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------
  // 8. Inbox & Promotion (including Diary create + append)
  // -------------------------------------------------------------------------
  describe('Inbox & Promotion', () => {
    it('promotes inbox items to task, note, bookmark, and creates/appends diary entry', async () => {
      const i1 = await request(app)
        .post('/api/inbox')
        .send({ content: 'Ship inbox promotion tests' })
        .expect(201);
      const i2 = await request(app)
        .post('/api/inbox')
        .send({ content: 'Read https://sqlite.org/fts5.html on FTS5' })
        .expect(201);
      const i3 = await request(app)
        .post('/api/inbox')
        .send({ content: 'First diary thought from inbox' })
        .expect(201);
      const i4 = await request(app)
        .post('/api/inbox')
        .send({ content: 'Second diary thought appended today' })
        .expect(201);

      const pendingRes = await request(app)
        .get('/api/inbox?processed=false')
        .expect(200);
      expect(pendingRes.body).toHaveLength(4);

      const promoTask = await request(app)
        .post(`/api/inbox/${i1.body.id}/promote`)
        .send({ target: 'task' })
        .expect(200);
      expect(promoTask.body.target).toBe('task');
      expect(promoTask.body.item.processed).toBe(true);
      expect(searchFts(db, 'promotion', 'task')).toHaveLength(1);

      const promoBookmark = await request(app)
        .post(`/api/inbox/${i2.body.id}/promote`)
        .send({ target: 'bookmark' })
        .expect(200);
      expect(promoBookmark.body.target).toBe('bookmark');
      expect(searchFts(db, 'fts5', 'bookmark')).toHaveLength(1);

      // First promote to diary creates today's diary entry
      const promoDiary1 = await request(app)
        .post(`/api/inbox/${i3.body.id}/promote`)
        .send({ target: 'diary' })
        .expect(200);
      // Second promote to diary appends to the SAME today entry
      const promoDiary2 = await request(app)
        .post(`/api/inbox/${i4.body.id}/promote`)
        .send({ target: 'diary' })
        .expect(200);
      expect(promoDiary2.body.createdId).toBe(promoDiary1.body.createdId);

      const diaryRow = db
        .prepare('SELECT content FROM diary_entries WHERE id = ?')
        .get(promoDiary1.body.createdId) as { content: string };
      expect(diaryRow.content).toContain('First diary thought from inbox');
      expect(diaryRow.content).toContain('Second diary thought appended today');

      const processedRes = await request(app)
        .get('/api/inbox?processed=true')
        .expect(200);
      expect(processedRes.body).toHaveLength(4);
    });
  });

  // -------------------------------------------------------------------------
  // 9. Analytics & Weekly Review Publish
  // -------------------------------------------------------------------------
  describe('Analytics & Weekly Review', () => {
    it('returns overview metrics, weekly review data, and publishes review to diary', async () => {
      resetDemoData(db);

      const overviewRes = await request(app)
        .get('/api/analytics/overview?days=14')
        .expect(200);
      expect(overviewRes.body.rangeDays).toBe(14);
      expect(overviewRes.body.taskCompletionByDay).toHaveLength(14);
      expect(overviewRes.body.focusByDay).toHaveLength(14);
      expect(overviewRes.body.habitConsistencyByDay).toHaveLength(14);
      expect(overviewRes.body.focusMinutesTotal).toBeGreaterThan(0);
      expect(overviewRes.body.diaryEntriesCount).toBeGreaterThan(0);
      expect(overviewRes.body.projectBreakdown.length).toBeGreaterThanOrEqual(2);

      const reviewRes = await request(app)
        .get('/api/analytics/weekly-review')
        .expect(200);
      expect(reviewRes.body.focusMinutes).toBeGreaterThan(0);
      expect(reviewRes.body.habitSummary.length).toBeGreaterThan(0);
      expect(reviewRes.body.goalsProgress.length).toBeGreaterThan(0);

      const publishDate = addDaysIso(todayIso(), 1);
      const pubRes = await request(app)
        .post('/api/analytics/weekly-review/publish')
        .send({
          date: publishDate,
          wins: 'Shipped all Stage 2 API routes',
          reflections: 'Strong test coverage',
          nextFocus: 'Frontend integration',
        })
        .expect(200);
      expect(pubRes.body.entryDate).toBe(publishDate);
      expect(pubRes.body.content).toContain('Shipped all Stage 2 API routes');
      expect(searchFts(db, 'Frontend integration', 'diary')).toHaveLength(1);
    });
  });

  // -------------------------------------------------------------------------
  // 10. Settings, PIN Lock, Backup Export/Import, Markdown Export & Demo Reset/Clear
  // -------------------------------------------------------------------------
  describe('Settings, PIN Lock, Backup & Demo Reset/Clear', () => {
    it('supports settings GET/PUT/PATCH, storageStats, and secure PIN lifecycle', async () => {
      const initial = await request(app).get('/api/settings').expect(200);
      expect(initial.body.pinEnabled).toBe(false);
      expect(initial.body).not.toHaveProperty('pinHash');
      expect(initial.body.storageStats).toBeDefined();
      expect(initial.body.storageStats.counts).toHaveProperty('collections');

      const putRes = await request(app)
        .put('/api/settings')
        .send({ userName: 'Alex', theme: 'dark', pomodoroMinutes: 30 })
        .expect(200);
      expect(putRes.body.userName).toBe('Alex');
      expect(putRes.body.theme).toBe('dark');
      expect(putRes.body.pomodoroMinutes).toBe(30);

      const patchRes = await request(app)
        .patch('/api/settings')
        .send({ accent: 'sage', density: 'compact' })
        .expect(200);
      expect(patchRes.body.accent).toBe('sage');
      expect(patchRes.body.density).toBe('compact');

      // Set PIN
      const setPinRes = await request(app)
        .post('/api/settings/pin')
        .send({ action: 'set', pin: '2468' })
        .expect(200);
      expect(setPinRes.body.pinEnabled).toBe(true);

      // Verify pinHash is NEVER returned in GET /api/settings
      const afterPinGet = await request(app).get('/api/settings').expect(200);
      expect(afterPinGet.body.pinEnabled).toBe(true);
      expect(JSON.stringify(afterPinGet.body)).not.toContain('pinHash');

      // Verify right & wrong PIN
      const goodVerify = await request(app)
        .post('/api/settings/verify-pin')
        .send({ pin: '2468' })
        .expect(200);
      expect(goodVerify.body).toEqual({ valid: true, ok: true });

      const badVerify = await request(app)
        .post('/api/settings/verify-pin')
        .send({ pin: '0000' })
        .expect(200);
      expect(badVerify.body).toEqual({ valid: false, ok: false });

      // Cannot overwrite existing PIN without matching currentPin
      await request(app)
        .post('/api/settings/pin')
        .send({ action: 'set', pin: '9999' })
        .expect(401);
      await request(app)
        .post('/api/settings/pin')
        .send({ action: 'set', pin: '9999', currentPin: '0000' })
        .expect(401);

      // Changing PIN succeeds when matching currentPin is provided
      await request(app)
        .post('/api/settings/pin')
        .send({ action: 'set', pin: '1357', currentPin: '2468' })
        .expect(200);
      const updatedVerify = await request(app)
        .post('/api/settings/verify-pin')
        .send({ pin: '1357' })
        .expect(200);
      expect(updatedVerify.body).toEqual({ valid: true, ok: true });

      // Cannot disable pinEnabled via PUT/PATCH /api/settings while PIN hash exists
      await request(app)
        .put('/api/settings')
        .send({ pinEnabled: false })
        .expect(403);
      await request(app)
        .patch('/api/settings')
        .send({ pinEnabled: false })
        .expect(403);

      // diaryLocked toggle via /api/settings still works while PIN is active
      const diaryLockRes = await request(app)
        .patch('/api/settings')
        .send({ diaryLocked: true })
        .expect(200);
      expect(diaryLockRes.body.diaryLocked).toBe(true);
      expect(diaryLockRes.body.pinEnabled).toBe(true);

      // Disable PIN rejects wrong PIN, succeeds with right PIN
      await request(app)
        .post('/api/settings/pin')
        .send({ action: 'disable', pin: '0000' })
        .expect(401);

      const disableRes = await request(app)
        .post('/api/settings/pin')
        .send({ action: 'disable', pin: '1357' })
        .expect(200);
      expect(disableRes.body.pinEnabled).toBe(false);
    });

    it('round-trips JSON backup export/import, markdown export, and demo reset/clear', async () => {
      await request(app).post('/api/settings/demo/reset').expect(200);

      const exportRes = await request(app)
        .get('/api/settings/backup/export')
        .expect(200);
      expect(exportRes.body.version).toBe(1);
      expect(exportRes.body.tables.projects.length).toBeGreaterThanOrEqual(2);
      expect(exportRes.body.tables.tasks.length).toBeGreaterThanOrEqual(8);
      expect(JSON.stringify(exportRes.body.settings)).not.toContain('pinHash');

      // Clear all data
      await request(app).post('/api/settings/demo/clear').expect(200);
      const clearedSettings = await request(app).get('/api/settings').expect(200);
      expect(clearedSettings.body.storageStats.counts.projects).toBe(0);
      expect(clearedSettings.body.storageStats.counts.tasks).toBe(0);

      // Invalid import payload rejected
      await request(app)
        .post('/api/settings/backup/import')
        .send({ invalid: true })
        .expect(400);

      // Restore full JSON backup (including parent/subtask tasks & FTS rebuild)
      const importRes = await request(app)
        .post('/api/settings/backup/import')
        .send(exportRes.body)
        .expect(200);
      expect(importRes.body.restored).toBe(true);
      expect(importRes.body.settings.storageStats.counts.projects).toBe(
        exportRes.body.tables.projects.length,
      );
      expect(importRes.body.settings.storageStats.counts.tasks).toBe(
        exportRes.body.tables.tasks.length,
      );
      expect(searchFts(db, 'Local-First').length).toBeGreaterThan(0);

      // Export markdown
      const mdRes = await request(app)
        .get('/api/settings/export/markdown')
        .expect(200);
      expect(mdRes.body.diaryMarkdown).toContain('# Journal & Diary');
      expect(mdRes.body.notes.length).toBeGreaterThan(0);
      expect(mdRes.body.combinedMarkdown).toContain('# Knowledge Base Notes');
    });
  });
});
