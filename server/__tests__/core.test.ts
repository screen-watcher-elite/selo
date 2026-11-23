import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import type {
  DashboardData,
  DiaryActivity,
  DiaryEntry,
  DiaryHeatmapDay,
  Milestone,
  Note,
  NoteGraphData,
  Project,
  ProjectDetail,
  SearchResult,
  Task,
} from '../../shared/types';
import { HttpError } from '../app';
import { addDaysIso, initDb, newId, nowIso, todayIso } from '../db';
import { seedIfEmpty } from '../db/seed';
import { createDashboardRouter } from '../routes/dashboard';
import { createDiaryRouter } from '../routes/diary';
import { createNotesRouter } from '../routes/notes';
import { createProjectsRouter } from '../routes/projects';
import { createSearchRouter } from '../routes/search';
import { createTasksRouter } from '../routes/tasks';

function buildTestApp(db: DatabaseSync): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api/dashboard', createDashboardRouter(db));
  app.use('/api/projects', createProjectsRouter(db));
  app.use('/api/tasks', createTasksRouter(db));
  app.use('/api/diary', createDiaryRouter(db));
  app.use('/api/notes', createNotesRouter(db));
  app.use('/api/search', createSearchRouter(db));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof HttpError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'Internal error';
    res.status(status).json({ error: message });
  });
  return app;
}

describe('Core Backend Routes', () => {
  let db: DatabaseSync;
  let app: express.Express;

  beforeEach(() => {
    db = initDb(':memory:');
    seedIfEmpty(db);
    app = buildTestApp(db);
  });

  afterEach(() => {
    db.close();
  });

  // -------------------------------------------------------------------------
  // Dashboard
  // -------------------------------------------------------------------------
  describe('GET /api/dashboard', () => {
    it('returns full DashboardData populated from seeded workspace', async () => {
      const today = todayIso();
      const res = await request(app).get('/api/dashboard').expect(200);
      const data = res.body as DashboardData;

      expect(data.today).toBe(today);
      expect(data.greetingName).toBe('Ashutosh');
      expect(data.dailyIntention).toContain('Ship meaningful work');
      expect(data.dailyIntentionDate).toBe(today);

      // Seeded today tasks: task1 (with 2 subtasks) & task3
      expect(data.todayTasks.length).toBe(2);
      const cmdTask = data.todayTasks.find((t) =>
        t.title.includes('Finalize command palette'),
      );
      expect(cmdTask).toBeDefined();
      expect(cmdTask?.subtasks?.length).toBe(2);
      expect(cmdTask?.projectTitle).toBe('Personal OS v1 Launch');
      expect(cmdTask?.projectColor).toBe('#3B6E52');

      // Seeded overdue tasks: task2 is due -2d but already done, so 0 overdue
      expect(data.overdueTasks).toEqual([]);

      // Active projects with counts
      expect(data.activeProjects.length).toBe(2);
      expect(data.activeProjects[0].isPinned).toBe(true);
      expect(data.activeProjects[0].taskCount).toBe(4);
      expect(data.activeProjects[0].completedTaskCount).toBe(1);
      expect(data.activeProjects[0].milestoneCount).toBe(3);
      expect(data.activeProjects[0].completedMilestoneCount).toBe(1);

      // Habits with streak calculations
      expect(data.todayHabits.length).toBe(4);
      const readingHabit = data.todayHabits.find((h) =>
        h.title.includes('Morning Deep Reading'),
      );
      expect(readingHabit?.todayCount).toBe(20);
      expect(readingHabit?.currentStreak).toBe(3);
      expect(readingHabit?.longestStreak).toBe(3);
      expect(readingHabit?.logs.length).toBe(12);

      const walkHabit = data.todayHabits.find((h) =>
        h.title.includes('Daily Walk'),
      );
      expect(walkHabit?.todayCount).toBe(0);
      expect(walkHabit?.currentStreak).toBe(4);

      const journalHabit = data.todayHabits.find((h) =>
        h.title.includes('Evening Journal'),
      );
      expect(journalHabit?.currentStreak).toBe(8);
      expect(journalHabit?.longestStreak).toBe(8);

      // Diary, events, inbox, focus, notes, milestones
      expect(data.todayDiary?.entryDate).toBe(today);
      expect(data.todayEvents.length).toBe(2);
      expect(data.inboxCount).toBe(3);
      expect(data.focusTodayMinutes).toBe(25);
      expect(data.focusSessionsToday).toBe(1);
      expect(data.recentNotes.length).toBe(4);
      expect(data.recentNotes.every((n) => !n.isTemplate)).toBe(true);
      expect(data.upcomingMilestones.length).toBe(3);
      expect(data.upcomingMilestones[0].projectTitle).toBeDefined();
    });

    it('surfaces newly added open overdue tasks in overdueTasks', async () => {
      const yesterday = addDaysIso(todayIso(), -1);
      await request(app)
        .post('/api/tasks')
        .send({ title: 'Overdue Tax Filing', dueDate: yesterday, status: 'todo' })
        .expect(201);

      const res = await request(app).get('/api/dashboard').expect(200);
      const data = res.body as DashboardData;
      expect(data.overdueTasks.some((t) => t.title === 'Overdue Tax Filing')).toBe(
        true,
      );
    });

    it('aggregates weekly habit counts per Monday-week, bounds new habit 30d rate, and ignores future logs', async () => {
      const today = todayIso();
      const now = nowIso();
      const [y, m, d] = today.split('-').map(Number);
      const dt = new Date(y, (m || 1) - 1, d || 1);
      const day = dt.getDay();
      const diffToMonday = day === 0 ? -6 : 1 - day;
      const thisMonday = addDaysIso(today, diffToMonday);
      const prevMonday = addDaysIso(thisMonday, -7);

      const weeklyId = newId();
      db.prepare(
        `INSERT INTO habits (id, title, frequency, target_per_day, unit, position, created_at, updated_at)
         VALUES (?, 'Weekly Gym Sum', 'weekly', 3, 'sessions', 99, ?, ?)`,
      ).run(weeklyId, now, now);

      // 3 sessions spread across Mon/Wed/Fri of previous Monday-week (1 + 1 + 1 = 3)
      db.prepare(
        `INSERT INTO habit_logs (id, habit_id, log_date, count, note, created_at) VALUES (?, ?, ?, 1, '', ?)`,
      ).run(newId(), weeklyId, prevMonday, now);
      db.prepare(
        `INSERT INTO habit_logs (id, habit_id, log_date, count, note, created_at) VALUES (?, ?, ?, 1, '', ?)`,
      ).run(newId(), weeklyId, addDaysIso(prevMonday, 2), now);
      db.prepare(
        `INSERT INTO habit_logs (id, habit_id, log_date, count, note, created_at) VALUES (?, ?, ?, 1, '', ?)`,
      ).run(newId(), weeklyId, addDaysIso(prevMonday, 4), now);
      // Future log must be excluded from streak/logs
      db.prepare(
        `INSERT INTO habit_logs (id, habit_id, log_date, count, note, created_at) VALUES (?, ?, ?, 5, '', ?)`,
      ).run(newId(), weeklyId, addDaysIso(today, 14), now);

      // Newly created daily habit completed today -> bounded 30d completionRate = 100%
      const brandNewId = newId();
      db.prepare(
        `INSERT INTO habits (id, title, frequency, target_per_day, unit, position, created_at, updated_at)
         VALUES (?, 'Brand New Daily', 'daily', 1, 'times', 100, ?, ?)`,
      ).run(brandNewId, now, now);
      db.prepare(
        `INSERT INTO habit_logs (id, habit_id, log_date, count, note, created_at) VALUES (?, ?, ?, 1, '', ?)`,
      ).run(newId(), brandNewId, today, now);

      const data = (await request(app).get('/api/dashboard').expect(200))
        .body as DashboardData;
      const weeklyHabit = data.todayHabits.find((h) => h.id === weeklyId);
      expect(weeklyHabit?.currentStreak).toBe(1);
      expect(weeklyHabit?.longestStreak).toBe(1);
      expect(weeklyHabit?.completionRate).toBe(50);
      expect(weeklyHabit?.logs.every((l) => l.logDate <= today)).toBe(true);

      const newDaily = data.todayHabits.find((h) => h.id === brandNewId);
      expect(newDaily?.currentStreak).toBe(1);
      expect(newDaily?.completionRate).toBe(100);
    });
  });

  // -------------------------------------------------------------------------
  // Projects & Milestones
  // -------------------------------------------------------------------------
  describe('/api/projects', () => {
    it('supports project CRUD, filtering, detail view, and FTS5 sync', async () => {
      const listRes = await request(app).get('/api/projects').expect(200);
      const seeded = listRes.body as Project[];
      expect(seeded.length).toBe(2);
      expect(seeded[0].isPinned).toBe(true);

      const searchFiltered = await request(app)
        .get('/api/projects?status=active&search=Autumn')
        .expect(200);
      expect((searchFiltered.body as Project[]).length).toBe(1);
      expect((searchFiltered.body as Project[])[0].title).toBe(
        'Autumn Reading & Research',
      );

      // Create project
      const createRes = await request(app)
        .post('/api/projects')
        .send({
          title: 'Zettelkasten Migration',
          description: 'Move legacy markdown archive into SQLite notes',
          area: 'Knowledge',
          color: '#B85A3A',
          isPinned: true,
        })
        .expect(201);
      const created = createRes.body as Project;
      expect(created.title).toBe('Zettelkasten Migration');
      expect(created.isPinned).toBe(true);
      expect(created.taskCount).toBe(0);

      // Validation error on empty title
      await request(app).post('/api/projects').send({ title: '   ' }).expect(400);

      // Detail endpoint
      const detailRes = await request(app)
        .get(`/api/projects/${seeded[0].id}`)
        .expect(200);
      const detail = detailRes.body as ProjectDetail;
      expect(detail.project.id).toBe(seeded[0].id);
      expect(detail.milestones.length).toBe(3);
      expect(detail.tasks.length).toBe(4);
      expect(detail.tasks[0].subtasks?.length).toBe(2);
      expect(detail.notes.length).toBe(3);
      expect(detail.bookmarks.length).toBe(3);
      expect(detail.stats.focusMinutes).toBe(105);

      // Update project
      const patchRes = await request(app)
        .patch(`/api/projects/${created.id}`)
        .send({ status: 'on_hold', progress: 80, area: 'Engineering' })
        .expect(200);
      expect((patchRes.body as Project).status).toBe('on_hold');
      expect((patchRes.body as Project).progress).toBe(80);

      // Verify FTS5 search finds created project
      const searchBefore = await request(app)
        .get('/api/search?q=Zettelkasten&type=project')
        .expect(200);
      expect((searchBefore.body as SearchResult[]).length).toBe(1);

      // Delete project & verify search cleanup
      await request(app).delete(`/api/projects/${created.id}`).expect(200);
      await request(app).get(`/api/projects/${created.id}`).expect(404);
      const searchAfter = await request(app)
        .get('/api/search?q=Zettelkasten&type=project')
        .expect(200);
      expect((searchAfter.body as SearchResult[]).length).toBe(0);
    });

    it('creates, toggles, and deletes milestones while recomputing project progress', async () => {
      const projRes = await request(app)
        .post('/api/projects')
        .send({ title: 'Milestone Test Project' })
        .expect(201);
      const project = projRes.body as Project;

      const ms1 = (
        await request(app)
          .post(`/api/projects/${project.id}/milestones`)
          .send({ title: 'Phase 1', dueDate: addDaysIso(todayIso(), 3) })
          .expect(201)
      ).body as Milestone;
      expect(ms1.completed).toBe(false);
      expect(ms1.completedAt).toBeNull();

      const ms2 = (
        await request(app)
          .post(`/api/projects/${project.id}/milestones`)
          .send({ title: 'Phase 2' })
          .expect(201)
      ).body as Milestone;

      // Toggle ms1 completed -> progress becomes 50%
      const toggled = (
        await request(app)
          .patch(`/api/projects/${project.id}/milestones/${ms1.id}`)
          .send({ completed: true })
          .expect(200)
      ).body as Milestone;
      expect(toggled.completed).toBe(true);
      expect(toggled.completedAt).not.toBeNull();

      let detail = (
        await request(app).get(`/api/projects/${project.id}`).expect(200)
      ).body as ProjectDetail;
      expect(detail.project.progress).toBe(50);

      // Delete incomplete ms2 -> remaining 1/1 done -> progress becomes 100%
      await request(app)
        .delete(`/api/projects/${project.id}/milestones/${ms2.id}`)
        .expect(200);
      detail = (
        await request(app).get(`/api/projects/${project.id}`).expect(200)
      ).body as ProjectDetail;
      expect(detail.project.progress).toBe(100);

      // Toggle ms1 back to incomplete -> clears completedAt & progress 0%
      const untoggled = (
        await request(app)
          .patch(`/api/projects/${project.id}/milestones/${ms1.id}`)
          .send({ completed: false })
          .expect(200)
      ).body as Milestone;
      expect(untoggled.completed).toBe(false);
      expect(untoggled.completedAt).toBeNull();
    });
  });

  // -------------------------------------------------------------------------
  // Tasks
  // -------------------------------------------------------------------------
  describe('/api/tasks', () => {
    it('filters tasks, supports nested subtasks vs flat mode, and cascades delete from FTS5', async () => {
      const today = todayIso();

      const nested = (await request(app).get('/api/tasks').expect(200))
        .body as Task[];
      expect(nested.length).toBe(8);
      expect(nested.every((t) => t.parentTaskId === null)).toBe(true);
      const withSubs = nested.find((t) =>
        t.title.includes('Finalize command palette'),
      );
      expect(withSubs?.subtasks?.length).toBe(2);

      const flat = (await request(app).get('/api/tasks?flat=true').expect(200))
        .body as Task[];
      expect(flat.length).toBe(10);

      const dueToday = (
        await request(app).get('/api/tasks?due=today').expect(200)
      ).body as Task[];
      expect(dueToday.every((t) => t.dueDate === today)).toBe(true);
      expect(dueToday.length).toBe(2);

      const dueUpcoming = (
        await request(app).get('/api/tasks?due=upcoming').expect(200)
      ).body as Task[];
      expect(
        dueUpcoming.every(
          (t) => t.dueDate !== null && t.dueDate > today && t.status !== 'done',
        ),
      ).toBe(true);

      // Create parent + subtask
      const projects = (await request(app).get('/api/projects').expect(200))
        .body as Project[];
      const parent = (
        await request(app)
          .post('/api/tasks')
          .send({
            title: 'Parent UniqueTaskAlpha',
            projectId: projects[0].id,
            priority: 'high',
            quadrant: 'do',
            tags: ['backend', 'api'],
          })
          .expect(201)
      ).body as Task;
      expect(parent.projectTitle).toBe(projects[0].title);

      const subtask = (
        await request(app)
          .post('/api/tasks')
          .send({
            title: 'Subtask UniqueChildBeta',
            parentTaskId: parent.id,
          })
          .expect(201)
      ).body as Task;
      expect(subtask.parentTaskId).toBe(parent.id);
      expect(subtask.projectId).toBe(projects[0].id);

      // Search parent via subtask keyword when nested
      const searchSub = (
        await request(app).get('/api/tasks?search=UniqueChildBeta').expect(200)
      ).body as Task[];
      expect(searchSub.length).toBe(1);
      expect(searchSub[0].id).toBe(parent.id);

      // Delete parent cascades subtask and clears FTS5 for both
      await request(app).delete(`/api/tasks/${parent.id}`).expect(200);
      const ftsParent = (
        await request(app).get('/api/search?q=UniqueTaskAlpha').expect(200)
      ).body as SearchResult[];
      const ftsChild = (
        await request(app).get('/api/search?q=UniqueChildBeta').expect(200)
      ).body as SearchResult[];
      expect(ftsParent.length).toBe(0);
      expect(ftsChild.length).toBe(0);
    });

    it('reorders tasks atomically and updates completedAt when moving onto/off done', async () => {
      const t1 = (
        await request(app)
          .post('/api/tasks')
          .send({ title: 'Reorder One', status: 'todo', quadrant: 'schedule' })
          .expect(201)
      ).body as Task;
      const t2 = (
        await request(app)
          .post('/api/tasks')
          .send({ title: 'Reorder Two', status: 'todo', quadrant: 'schedule' })
          .expect(201)
      ).body as Task;

      const reorderDone = await request(app)
        .post('/api/tasks/reorder')
        .send({
          items: [
            { id: t1.id, status: 'done', quadrant: 'do', position: 0 },
            { id: t2.id, status: 'in_progress', quadrant: 'delegate', position: 1 },
          ],
        })
        .expect(200);
      expect(reorderDone.body).toEqual({ updated: 2 });

      const fetched1 = (
        await request(app).get(`/api/tasks/${t1.id}`).expect(200)
      ).body as Task;
      expect(fetched1.status).toBe('done');
      expect(fetched1.quadrant).toBe('do');
      expect(fetched1.completedAt).not.toBeNull();
      expect(fetched1.position).toBe(0);

      // Move back off done clears completedAt
      await request(app)
        .post('/api/tasks/reorder')
        .send({ items: [{ id: t1.id, status: 'review', position: 2 }] })
        .expect(200);
      const reopened = (
        await request(app).get(`/api/tasks/${t1.id}`).expect(200)
      ).body as Task;
      expect(reopened.status).toBe('review');
      expect(reopened.completedAt).toBeNull();
      expect(reopened.position).toBe(2);

      // Reordering a recurring task to 'done' spawns the next occurrence
      const recReorder = (
        await request(app)
          .post('/api/tasks')
          .send({
            title: 'Kanban Recurring Standup',
            status: 'in_progress',
            dueDate: '2026-04-01',
            recurrence: 'daily',
          })
          .expect(201)
      ).body as Task;

      await request(app)
        .post('/api/tasks/reorder')
        .send({ items: [{ id: recReorder.id, status: 'done', position: 0 }] })
        .expect(200);

      const spawnedList = (
        await request(app)
          .get('/api/tasks?status=todo&search=Kanban%20Recurring%20Standup')
          .expect(200)
      ).body as Task[];
      expect(spawnedList.length).toBe(1);
      expect(spawnedList[0].dueDate).toBe('2026-04-02');
      expect(spawnedList[0].completedAt).toBeNull();
    });

    it('spawns next occurrence in transaction for daily, weekly, and monthly recurring tasks', async () => {
      const daily = (
        await request(app)
          .post('/api/tasks')
          .send({
            title: 'Recurring Daily Check',
            dueDate: '2026-03-10',
            recurrence: 'daily',
          })
          .expect(201)
      ).body as Task;

      const weekly = (
        await request(app)
          .post('/api/tasks')
          .send({
            title: 'Recurring Weekly Sync',
            dueDate: '2026-03-10',
            scheduledStart: '2026-03-10T09:00',
            recurrence: 'weekly',
          })
          .expect(201)
      ).body as Task;

      const monthly = (
        await request(app)
          .post('/api/tasks')
          .send({
            title: 'Recurring Monthly Close',
            dueDate: '2026-01-31',
            recurrence: 'monthly',
          })
          .expect(201)
      ).body as Task;

      const completedDaily = (
        await request(app)
          .patch(`/api/tasks/${daily.id}`)
          .send({ status: 'done' })
          .expect(200)
      ).body as Task;
      expect(completedDaily.completedAt).not.toBeNull();

      await request(app)
        .patch(`/api/tasks/${weekly.id}`)
        .send({ status: 'done' })
        .expect(200);

      await request(app)
        .patch(`/api/tasks/${monthly.id}`)
        .send({ status: 'done' })
        .expect(200);

      // Re-patching already done task should NOT spawn a duplicate
      await request(app)
        .patch(`/api/tasks/${daily.id}`)
        .send({ status: 'done', title: 'Recurring Daily Check' })
        .expect(200);

      const allTodo = (
        await request(app).get('/api/tasks?status=todo').expect(200)
      ).body as Task[];

      const nextDaily = allTodo.filter(
        (t) => t.title === 'Recurring Daily Check',
      );
      expect(nextDaily.length).toBe(1);
      expect(nextDaily[0].dueDate).toBe('2026-03-11');
      expect(nextDaily[0].completedAt).toBeNull();

      const nextWeekly = allTodo.find(
        (t) => t.title === 'Recurring Weekly Sync',
      );
      expect(nextWeekly?.dueDate).toBe('2026-03-17');
      expect(nextWeekly?.scheduledStart).toBe('2026-03-17T09:00');

      const nextMonthly = allTodo.find(
        (t) => t.title === 'Recurring Monthly Close',
      );
      expect(nextMonthly?.dueDate).toBe('2026-02-28');

      // Spawned recurring task is searchable
      const searchSpawned = (
        await request(app).get('/api/search?q=Monthly%20Close&type=task').expect(200)
      ).body as SearchResult[];
      expect(searchSpawned.length).toBe(2);
    });
  });

  // -------------------------------------------------------------------------
  // Diary
  // -------------------------------------------------------------------------
  describe('/api/diary', () => {
    it('returns 404 on missing date, upserts with wordCount, filters, and deletes', async () => {
      const missingRes = await request(app)
        .get('/api/diary/2024-01-15')
        .expect(404);
      expect(missingRes.body).toEqual({ error: 'No diary entry for this date' });

      const putRes = await request(app)
        .put('/api/diary/2024-06-15')
        .send({
          title: 'Summer Focus',
          content: 'One two three four five six',
          mood: 'great',
          energy: 5,
          tags: ['summer', 'clarity'],
          gratitude: ['Sunshine'],
          highlights: ['Shipped tests'],
        })
        .expect(200);
      const entry = putRes.body as DiaryEntry;
      expect(entry.entryDate).toBe('2024-06-15');
      expect(entry.wordCount).toBe(6);
      expect(entry.tags).toEqual(['summer', 'clarity']);

      // Partial update preserves existing tags/mood while recomputing wordCount
      const updated = (
        await request(app)
          .put('/api/diary/2024-06-15')
          .send({ content: 'Updated prose with eight words right here now' })
          .expect(200)
      ).body as DiaryEntry;
      expect(updated.wordCount).toBe(8);
      expect(updated.mood).toBe('great');
      expect(updated.tags).toEqual(['summer', 'clarity']);

      // Filter by tag & mood
      const filtered = (
        await request(app)
          .get('/api/diary?mood=great&tag=CLARITY')
          .expect(200)
      ).body as DiaryEntry[];
      expect(filtered.length).toBe(1);
      expect(filtered[0].entryDate).toBe('2024-06-15');

      // Delete & verify removal from FTS5
      await request(app).delete('/api/diary/2024-06-15').expect(200);
      await request(app).get('/api/diary/2024-06-15').expect(404);
      const searchAfter = (
        await request(app).get('/api/search?q=Summer%20Focus&type=diary').expect(200)
      ).body as SearchResult[];
      expect(searchAfter.length).toBe(0);
    });

    it('returns heatmap, on-this-day memories, and daily activity rollup', async () => {
      await request(app)
        .put('/api/diary/2023-11-23')
        .send({ title: '2023 Memory', content: 'Old note', mood: 'good', energy: 4 })
        .expect(200);
      await request(app)
        .put('/api/diary/2024-11-23')
        .send({ title: '2024 Memory', content: 'Last year', mood: 'great', energy: 5 })
        .expect(200);
      await request(app)
        .put('/api/diary/2025-11-23')
        .send({ title: '2025 Entry', content: 'Target day', mood: 'okay', energy: 3 })
        .expect(200);

      const heatmap = (
        await request(app).get('/api/diary/heatmap/2024').expect(200)
      ).body as DiaryHeatmapDay[];
      expect(heatmap).toEqual([
        { date: '2024-11-23', mood: 'great', energy: 5, wordCount: 2 },
      ]);

      const onThisDay = (
        await request(app).get('/api/diary/on-this-day/2025-11-23').expect(200)
      ).body as DiaryEntry[];
      expect(onThisDay.map((e) => e.entryDate)).toEqual([
        '2024-11-23',
        '2023-11-23',
      ]);

      // Activity rollup on seeded date (today - 2d has task2, 50m focus session, and habit logs)
      const targetDate = addDaysIso(todayIso(), -2);
      // Insert a zero-count habit log on targetDate to ensure count > 0 filter holds
      const zeroHabitId = newId();
      const now = nowIso();
      db.prepare(
        `INSERT INTO habits (id, title, created_at, updated_at) VALUES (?, 'Ignored Zero Habit', ?, ?)`,
      ).run(zeroHabitId, now, now);
      db.prepare(
        `INSERT INTO habit_logs (id, habit_id, log_date, count, note, created_at) VALUES (?, ?, ?, 0, '', ?)`,
      ).run(newId(), zeroHabitId, targetDate, now);

      const activity = (
        await request(app).get(`/api/diary/${targetDate}/activity`).expect(200)
      ).body as DiaryActivity;
      expect(activity.date).toBe(targetDate);
      expect(activity.completedTasks).toBe(1);
      expect(activity.taskItems?.[0].title).toContain('Audit SQLite FTS5');
      expect(activity.focusMinutes).toBe(50);
      expect(activity.focusItems?.length).toBe(1);
      expect(activity.completedHabits).toBeGreaterThanOrEqual(2);
      expect(
        activity.habitItems?.some((h) => h.title === 'Ignored Zero Habit'),
      ).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // Notes, Wiki Backlinks & Graph
  // -------------------------------------------------------------------------
  describe('/api/notes', () => {
    it('lists folders, filters notes, parses [[wikilinks]] case-insensitively, and builds graph', async () => {
      const folders = (
        await request(app).get('/api/notes/folders').expect(200)
      ).body as string[];
      expect(folders).toEqual(['Design', 'Engineering', 'Templates', 'Thinking']);

      const templates = (
        await request(app).get('/api/notes?isTemplate=true').expect(200)
      ).body as Note[];
      expect(templates.length).toBe(2);

      // Forward reference test: create Source before Target, with alias + self-link
      const sourceNote = (
        await request(app)
          .post('/api/notes')
          .send({
            title: 'Source Concept',
            folder: 'Research',
            content:
              'Relates to [[target concept|Target]] and [[Source Concept]] self-link.',
          })
          .expect(201)
      ).body as Note;

      const targetNote = (
        await request(app)
          .post('/api/notes')
          .send({
            title: 'Target Concept',
            folder: 'Research',
            content: 'Referenced by [[source concept]].',
          })
          .expect(201)
      ).body as Note;

      expect(targetNote.backlinks?.map((b) => b.id)).toEqual([sourceNote.id]);

      const sourceFetched = (
        await request(app).get(`/api/notes/${sourceNote.id}`).expect(200)
      ).body as Note;
      // Excludes self-link, includes targetNote as backlink
      expect(sourceFetched.backlinks?.map((b) => b.id)).toEqual([targetNote.id]);

      // Removing wikilink updates note_links
      await request(app)
        .patch(`/api/notes/${sourceNote.id}`)
        .send({ content: 'No longer linking anywhere.' })
        .expect(200);
      const targetAfterUnlink = (
        await request(app).get(`/api/notes/${targetNote.id}`).expect(200)
      ).body as Note;
      expect(targetAfterUnlink.backlinks).toEqual([]);

      // Graph excludes templates and includes notes + projects + wikilink/project edges
      const graph = (await request(app).get('/api/notes/graph').expect(200))
        .body as NoteGraphData;
      const noteNodes = graph.nodes.filter((n) => n.type === 'note');
      const projectNodes = graph.nodes.filter((n) => n.type === 'project');
      expect(noteNodes.length).toBe(6); // 4 seeded + 2 created (excludes 2 templates)
      expect(projectNodes.length).toBe(2);
      expect(graph.edges.some((e) => e.type === 'wikilink')).toBe(true);
      expect(graph.edges.some((e) => e.type === 'project')).toBe(true);
      expect(
        graph.edges.some(
          (e) => e.source === targetNote.id && e.target === sourceNote.id,
        ),
      ).toBe(true);

      // Delete note
      await request(app).delete(`/api/notes/${sourceNote.id}`).expect(200);
      await request(app).get(`/api/notes/${sourceNote.id}`).expect(404);
    });
  });

  // -------------------------------------------------------------------------
  // FTS5 Search
  // -------------------------------------------------------------------------
  describe('GET /api/search', () => {
    it('returns enriched search results and handles weird punctuation safely', async () => {
      await request(app)
        .post('/api/notes')
        .send({
          title: 'C++ & foo-bar: edge*case "guide"',
          folder: 'Systems',
          content: 'Handling hyphenated foo-bar tokens and a:b syntax safely.',
          tags: ['search-safety'],
        })
        .expect(201);

      // Empty query
      const empty = (await request(app).get('/api/search?q=').expect(200))
        .body as SearchResult[];
      expect(empty).toEqual([]);

      // Weird queries must never throw 500
      const weirdQueries = [
        'foo-bar',
        '"unclosed',
        'a:b',
        '*',
        'NOT OR AND',
        'C++',
        '%%%',
        '[[Local-First]]',
      ];
      for (const q of weirdQueries) {
        const res = await request(app)
          .get('/api/search')
          .query({ q })
          .expect(200);
        expect(Array.isArray(res.body)).toBe(true);
      }

      const fooBar = (
        await request(app).get('/api/search').query({ q: 'foo-bar' }).expect(200)
      ).body as SearchResult[];
      expect(fooBar.length).toBeGreaterThanOrEqual(1);
      expect(fooBar[0].subtitle).toBe('Systems');
      expect(fooBar[0].updatedAt).toBeDefined();

      // Type and limit filtering
      const limitedNotes = (
        await request(app)
          .get('/api/search?q=SQLite&type=note&limit=1')
          .expect(200)
      ).body as SearchResult[];
      expect(limitedNotes.length).toBe(1);
      expect(limitedNotes[0].entityType).toBe('note');
    });

    it('validates bad inputs and supports exact due date and diary pagination', async () => {
      const targetDue = addDaysIso(todayIso(), 2);
      const exactDueTasks = (
        await request(app).get(`/api/tasks?due=${targetDue}`).expect(200)
      ).body as Task[];
      expect(exactDueTasks.length).toBe(1);
      expect(exactDueTasks[0].dueDate).toBe(targetDue);

      const page2 = (
        await request(app).get('/api/diary?limit=2&offset=1').expect(200)
      ).body as DiaryEntry[];
      expect(page2.length).toBe(2);
      expect(page2[0].entryDate > page2[1].entryDate).toBe(true);

      await request(app).get('/api/diary/not-a-date').expect(400);
      await request(app).get('/api/diary/heatmap/24').expect(400);
      await request(app).post('/api/tasks').send({ title: '' }).expect(400);
      await request(app)
        .post('/api/tasks')
        .send({ title: 'Bad enum', status: 'unknown' })
        .expect(400);
      await request(app).delete('/api/tasks/non-existent').expect(404);
      await request(app).delete('/api/notes/non-existent').expect(404);
    });
  });
});
