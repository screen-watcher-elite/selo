import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AnalyticsOverview,
  DiaryEntry,
  DiaryMood,
  EisenhowerQuadrant,
  Goal,
  GoalStatus,
  HabitFrequency,
  KeyResult,
  Note,
  Task,
  TaskPriority,
  TaskRecurrence,
  TaskStatus,
  WeeklyReviewData,
} from '../../shared/types';
import { HttpError } from '../app';
import {
  addDaysIso,
  newId,
  nowIso,
  parseJson,
  todayIso,
  toBool,
  withTransaction,
} from '../db';
import { syncSearchIndex } from '../db/search';

const MOOD_SCORES: Record<DiaryMood, number> = {
  rough: 1,
  low: 2,
  okay: 3,
  good: 4,
  great: 5,
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface TaskJoinedRow {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  quadrant: EisenhowerQuadrant;
  project_id: string | null;
  milestone_id: string | null;
  parent_task_id: string | null;
  due_date: string | null;
  scheduled_start: string | null;
  estimated_minutes: number | null;
  actual_minutes: number;
  recurrence: TaskRecurrence;
  tags: string;
  position: number;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  project_title?: string | null;
  project_color?: string | null;
}

interface DiaryDbRow {
  id: string;
  entry_date: string;
  title: string;
  content: string;
  mood: DiaryMood;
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

interface GoalDbRow {
  id: string;
  title: string;
  description: string;
  timeframe: string;
  progress: number;
  status: GoalStatus;
  project_id: string | null;
  key_results: string;
  created_at: string;
  updated_at: string;
}

interface NoteJoinedRow {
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
  project_title?: string | null;
  project_color?: string | null;
}

function mapTask(row: TaskJoinedRow): Task {
  const task: Task = {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    quadrant: row.quadrant,
    projectId: row.project_id,
    milestoneId: row.milestone_id,
    parentTaskId: row.parent_task_id,
    dueDate: row.due_date,
    scheduledStart: row.scheduled_start,
    estimatedMinutes: row.estimated_minutes,
    actualMinutes: row.actual_minutes,
    recurrence: row.recurrence,
    tags: parseJson<string[]>(row.tags, []),
    position: row.position,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.project_title) task.projectTitle = row.project_title;
  if (row.project_color) task.projectColor = row.project_color;
  return task;
}

function mapDiaryEntry(row: DiaryDbRow): DiaryEntry {
  return {
    id: row.id,
    entryDate: row.entry_date,
    title: row.title,
    content: row.content,
    mood: row.mood,
    energy: row.energy,
    weather: row.weather,
    gratitude: parseJson<string[]>(row.gratitude, []),
    highlights: parseJson<string[]>(row.highlights, []),
    tags: parseJson<string[]>(row.tags, []),
    wordCount: row.word_count,
    isPinned: toBool(row.is_pinned),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapGoal(row: GoalDbRow): Goal {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    timeframe: row.timeframe,
    progress: row.progress,
    status: row.status,
    projectId: row.project_id,
    keyResults: parseJson<KeyResult[]>(row.key_results, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapNote(row: NoteJoinedRow): Note {
  const note: Note = {
    id: row.id,
    title: row.title,
    content: row.content,
    folder: row.folder,
    projectId: row.project_id,
    tags: parseJson<string[]>(row.tags, []),
    isPinned: toBool(row.is_pinned),
    isTemplate: toBool(row.is_template),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.project_title) note.projectTitle = row.project_title;
  if (row.project_color) note.projectColor = row.project_color;
  return note;
}

function isWeekday(dateStr: string): boolean {
  const [y, m, d] = dateStr.split('-').map(Number);
  const day = new Date(y, (m || 1) - 1, d || 1).getDay();
  return day !== 0 && day !== 6;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

function buildDateRange(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  let cursor = startDate;
  while (cursor <= endDate) {
    dates.push(cursor);
    cursor = addDaysIso(cursor, 1);
  }
  return dates;
}

function buildWeeklyReview(db: DatabaseSync, weekEnd: string): WeeklyReviewData {
  const weekStart = addDaysIso(weekEnd, -6);

  const completedTasksRows = db
    .prepare(
      `
      SELECT t.*, p.title AS project_title, p.color AS project_color
      FROM tasks t
      LEFT JOIN projects p ON t.project_id = p.id
      WHERE t.status = 'done'
        AND t.completed_at IS NOT NULL
        AND substr(t.completed_at, 1, 10) >= ?
        AND substr(t.completed_at, 1, 10) <= ?
      ORDER BY t.completed_at DESC
    `,
    )
    .all(weekStart, weekEnd) as unknown as TaskJoinedRow[];

  const openHighPriorityRows = db
    .prepare(
      `
      SELECT t.*, p.title AS project_title, p.color AS project_color
      FROM tasks t
      LEFT JOIN projects p ON t.project_id = p.id
      WHERE t.status != 'done'
        AND t.priority IN ('urgent', 'high')
      ORDER BY
        CASE t.priority WHEN 'urgent' THEN 0 ELSE 1 END,
        CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END,
        t.due_date ASC,
        t.position ASC
    `,
    )
    .all() as unknown as TaskJoinedRow[];

  const focusRow = db
    .prepare(
      `
      SELECT
        COALESCE(SUM(duration_minutes), 0) AS minutes,
        COUNT(*) AS sessions
      FROM focus_sessions
      WHERE substr(started_at, 1, 10) >= ?
        AND substr(started_at, 1, 10) <= ?
    `,
    )
    .get(weekStart, weekEnd) as { minutes: number; sessions: number };

  const diaryRows = db
    .prepare(
      `
      SELECT * FROM diary_entries
      WHERE entry_date >= ? AND entry_date <= ?
      ORDER BY entry_date DESC
    `,
    )
    .all(weekStart, weekEnd) as unknown as DiaryDbRow[];

  const habitRows = db
    .prepare(
      `
      SELECT id, title, color, frequency, target_per_day
      FROM habits
      WHERE is_archived = 0
      ORDER BY position ASC, created_at ASC
    `,
    )
    .all() as Array<{
    id: string;
    title: string;
    color: string;
    frequency: HabitFrequency;
    target_per_day: number;
  }>;

  const habitLogRows = db
    .prepare(
      `
      SELECT habit_id, log_date, count
      FROM habit_logs
      WHERE log_date >= ? AND log_date <= ?
    `,
    )
    .all(weekStart, weekEnd) as Array<{
    habit_id: string;
    log_date: string;
    count: number;
  }>;

  const logsByHabit = new Map<string, Array<{ log_date: string; count: number }>>();
  for (const log of habitLogRows) {
    const arr = logsByHabit.get(log.habit_id);
    if (arr) arr.push(log);
    else logsByHabit.set(log.habit_id, [log]);
  }

  const weekDates = buildDateRange(weekStart, weekEnd);
  const weekdaysInRange = weekDates.filter(isWeekday).length;

  const habitSummary = habitRows.map((h) => {
    const target = Math.max(1, h.target_per_day);
    const logs = logsByHabit.get(h.id) ?? [];
    const completedDays = logs.filter((l) => l.count >= target).length;
    const targetDays =
      h.frequency === 'daily'
        ? 7
        : h.frequency === 'weekdays'
          ? weekdaysInRange
          : 1;
    return {
      id: h.id,
      title: h.title,
      color: h.color,
      completedDays,
      targetDays,
    };
  });

  const goalsRows = db
    .prepare(
      `
      SELECT * FROM goals
      WHERE status != 'archived'
      ORDER BY created_at DESC
    `,
    )
    .all() as unknown as GoalDbRow[];

  const notesRows = db
    .prepare(
      `
      SELECT n.*, p.title AS project_title, p.color AS project_color
      FROM notes n
      LEFT JOIN projects p ON n.project_id = p.id
      WHERE n.is_template = 0
        AND (
          (substr(n.updated_at, 1, 10) >= ? AND substr(n.updated_at, 1, 10) <= ?)
          OR (substr(n.created_at, 1, 10) >= ? AND substr(n.created_at, 1, 10) <= ?)
        )
      ORDER BY n.updated_at DESC
    `,
    )
    .all(weekStart, weekEnd, weekStart, weekEnd) as unknown as NoteJoinedRow[];

  const inboxRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM inbox_items WHERE processed = 0')
    .get() as { cnt: number };

  return {
    weekStart,
    weekEnd,
    completedTasks: completedTasksRows.map(mapTask),
    openHighPriorityTasks: openHighPriorityRows.map(mapTask),
    focusMinutes: focusRow.minutes,
    focusSessionsCount: focusRow.sessions,
    diaryEntries: diaryRows.map(mapDiaryEntry),
    habitSummary,
    goalsProgress: goalsRows.map(mapGoal),
    notesCreatedOrUpdated: notesRows.map(mapNote),
    inboxPendingCount: inboxRow.cnt,
  };
}

export function createAnalyticsRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get('/overview', (req, res) => {
    const rawDays = Number(req.query.days ?? 30);
    const rangeDays =
      Number.isFinite(rawDays) && rawDays > 0
        ? Math.min(365, Math.floor(rawDays))
        : 30;

    const endDate = todayIso();
    const startDate = addDaysIso(endDate, -(rangeDays - 1));
    const dates = buildDateRange(startDate, endDate);

    // 1. Task stats
    const totalTasksRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM tasks')
      .get() as { cnt: number };
    const completedTasksRow = db
      .prepare(
        `
        SELECT COUNT(*) AS cnt
        FROM tasks
        WHERE status = 'done'
          AND completed_at IS NOT NULL
          AND substr(completed_at, 1, 10) >= ?
          AND substr(completed_at, 1, 10) <= ?
      `,
      )
      .get(startDate, endDate) as { cnt: number };

    const completedByDayRows = db
      .prepare(
        `
        SELECT substr(completed_at, 1, 10) AS day, COUNT(*) AS cnt
        FROM tasks
        WHERE status = 'done'
          AND completed_at IS NOT NULL
          AND substr(completed_at, 1, 10) >= ?
          AND substr(completed_at, 1, 10) <= ?
        GROUP BY day
      `,
      )
      .all(startDate, endDate) as Array<{ day: string; cnt: number }>;

    const createdByDayRows = db
      .prepare(
        `
        SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS cnt
        FROM tasks
        WHERE substr(created_at, 1, 10) >= ?
          AND substr(created_at, 1, 10) <= ?
        GROUP BY day
      `,
      )
      .all(startDate, endDate) as Array<{ day: string; cnt: number }>;

    const completedDayMap = new Map(completedByDayRows.map((r) => [r.day, r.cnt]));
    const createdDayMap = new Map(createdByDayRows.map((r) => [r.day, r.cnt]));

    const taskCompletionByDay = dates.map((date) => ({
      date,
      completed: completedDayMap.get(date) ?? 0,
      created: createdDayMap.get(date) ?? 0,
    }));

    // 2. Focus stats
    const focusByDayRows = db
      .prepare(
        `
        SELECT
          substr(started_at, 1, 10) AS day,
          COALESCE(SUM(duration_minutes), 0) AS minutes,
          COUNT(*) AS sessions
        FROM focus_sessions
        WHERE substr(started_at, 1, 10) >= ?
          AND substr(started_at, 1, 10) <= ?
        GROUP BY day
      `,
      )
      .all(startDate, endDate) as Array<{
      day: string;
      minutes: number;
      sessions: number;
    }>;

    const focusDayMap = new Map(focusByDayRows.map((r) => [r.day, r]));
    const focusByDay = dates.map((date) => {
      const entry = focusDayMap.get(date);
      return {
        date,
        minutes: entry?.minutes ?? 0,
        sessions: entry?.sessions ?? 0,
      };
    });
    const focusMinutesTotal = focusByDay.reduce((sum, d) => sum + d.minutes, 0);

    // 3. Habit consistency
    const activeHabits = db
      .prepare(
        `
        SELECT id, frequency, target_per_day, created_at
        FROM habits
        WHERE is_archived = 0
      `,
      )
      .all() as Array<{
      id: string;
      frequency: HabitFrequency;
      target_per_day: number;
      created_at: string;
    }>;

    const earliestLogRows = db
      .prepare(
        `
        SELECT habit_id, MIN(log_date) AS min_date
        FROM habit_logs
        GROUP BY habit_id
      `,
      )
      .all() as Array<{ habit_id: string; min_date: string }>;
    const earliestLogMap = new Map(
      earliestLogRows.map((r) => [r.habit_id, r.min_date]),
    );

    const rangeLogs = db
      .prepare(
        `
        SELECT habit_id, log_date, count
        FROM habit_logs
        WHERE log_date >= ? AND log_date <= ?
      `,
      )
      .all(startDate, endDate) as Array<{
      habit_id: string;
      log_date: string;
      count: number;
    }>;

    const logCountMap = new Map<string, number>();
    for (const log of rangeLogs) {
      logCountMap.set(`${log.habit_id}:${log.log_date}`, log.count);
    }

    let totalCompletedChecks = 0;
    let totalExpectedChecks = 0;
    const habitConsistencyByDay = dates.map((date) => {
      let completed = 0;
      let total = 0;
      for (const h of activeHabits) {
        const createdDate = h.created_at.slice(0, 10);
        const earliestLog = earliestLogMap.get(h.id);
        const effectiveStart =
          earliestLog && earliestLog < createdDate ? earliestLog : createdDate;
        if (date < effectiveStart) continue;

        const target = Math.max(1, h.target_per_day);
        const count = logCountMap.get(`${h.id}:${date}`) ?? 0;
        const isDone = count >= target;

        if (h.frequency === 'daily') {
          total += 1;
          if (isDone) completed += 1;
        } else if (h.frequency === 'weekdays') {
          if (isWeekday(date) || isDone) {
            total += 1;
            if (isDone) completed += 1;
          }
        } else if (h.frequency === 'weekly') {
          if (isDone) {
            total += 1;
            completed += 1;
          }
        }
      }
      totalCompletedChecks += completed;
      totalExpectedChecks += total;
      return { date, completed, total };
    });

    const habitCompletionRate =
      totalExpectedChecks > 0
        ? Math.min(100, Math.round((totalCompletedChecks / totalExpectedChecks) * 100))
        : 0;

    // 4. Mood & Diary stats
    const diaryRows = db
      .prepare(
        `
        SELECT entry_date, mood, energy
        FROM diary_entries
        WHERE entry_date >= ? AND entry_date <= ?
        ORDER BY entry_date ASC
      `,
      )
      .all(startDate, endDate) as Array<{
      entry_date: string;
      mood: DiaryMood;
      energy: number;
    }>;

    const moodTrend = diaryRows.map((d) => ({
      date: d.entry_date,
      mood: d.mood,
      energy: d.energy,
    }));

    const diaryEntriesCount = diaryRows.length;
    const averageMood =
      diaryEntriesCount > 0
        ? Math.round(
            (diaryRows.reduce((sum, d) => sum + (MOOD_SCORES[d.mood] ?? 3), 0) /
              diaryEntriesCount) *
              10,
          ) / 10
        : null;
    const averageEnergy =
      diaryEntriesCount > 0
        ? Math.round(
            (diaryRows.reduce((sum, d) => sum + d.energy, 0) / diaryEntriesCount) *
              10,
          ) / 10
        : null;

    // 5. Project breakdown
    const projectRows = db
      .prepare(
        `
        SELECT
          p.id,
          p.title,
          p.color,
          (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'done') AS completed_tasks,
          (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS total_tasks,
          (
            SELECT COALESCE(SUM(fs.duration_minutes), 0)
            FROM focus_sessions fs
            WHERE fs.project_id = p.id
              AND substr(fs.started_at, 1, 10) >= ?
              AND substr(fs.started_at, 1, 10) <= ?
          ) AS focus_minutes
        FROM projects p
        WHERE p.status != 'archived'
        ORDER BY p.is_pinned DESC, p.position ASC, p.created_at ASC
      `,
      )
      .all(startDate, endDate) as Array<{
      id: string;
      title: string;
      color: string;
      completed_tasks: number;
      total_tasks: number;
      focus_minutes: number;
    }>;

    const projectBreakdown = projectRows.map((p) => ({
      id: p.id,
      title: p.title,
      color: p.color,
      completedTasks: p.completed_tasks,
      totalTasks: p.total_tasks,
      focusMinutes: p.focus_minutes,
    }));

    const overview: AnalyticsOverview = {
      rangeDays,
      tasksCompleted: completedTasksRow.cnt,
      tasksTotal: totalTasksRow.cnt,
      taskCompletionByDay,
      focusMinutesTotal,
      focusByDay,
      habitCompletionRate,
      habitConsistencyByDay,
      diaryEntriesCount,
      averageMood,
      averageEnergy,
      moodTrend,
      projectBreakdown,
    };

    res.json(overview);
  });

  router.get('/weekly-review', (_req, res) => {
    const today = todayIso();
    res.json(buildWeeklyReview(db, today));
  });

  router.post('/weekly-review/publish', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const entryDate =
      typeof body.date === 'string' && body.date.trim()
        ? body.date.trim()
        : todayIso();
    if (!ISO_DATE_RE.test(entryDate)) {
      throw new HttpError(400, 'Invalid date format (expected YYYY-MM-DD)');
    }

    const wins = typeof body.wins === 'string' ? body.wins.trim() : '';
    const reflections =
      typeof body.reflections === 'string' ? body.reflections.trim() : '';
    const nextFocus =
      typeof body.nextFocus === 'string' ? body.nextFocus.trim() : '';

    const review = buildWeeklyReview(db, entryDate);
    const sections = [
      `## Weekly Review (${review.weekStart} – ${review.weekEnd})`,
      '',
      `**Summary:** ${review.completedTasks.length} tasks completed · ${review.focusMinutes}m focus (${review.focusSessionsCount} sessions) · ${review.inboxPendingCount} inbox pending`,
      '',
      '### Wins & Highlights',
      wins || '- (None noted)',
      '',
      '### Reflections',
      reflections || '- (None noted)',
      '',
      '### Next Week Focus',
      nextFocus || '- (None noted)',
    ];
    const reviewMarkdown = sections.join('\n');
    const now = nowIso();

    const publishedEntry = withTransaction(db, () => {
      const existing = db
        .prepare('SELECT * FROM diary_entries WHERE entry_date = ?')
        .get(entryDate) as DiaryDbRow | undefined;

      if (existing) {
        const nextContent = existing.content.trim()
          ? `${existing.content.trimEnd()}\n\n---\n\n${reviewMarkdown}`
          : reviewMarkdown;
        const nextTitle = existing.title || 'Weekly Review';
        const existingTags = parseJson<string[]>(existing.tags, []);
        const nextTags = existingTags.includes('weekly-review')
          ? existingTags
          : [...existingTags, 'weekly-review'];

        db.prepare(
          `
          UPDATE diary_entries
          SET title = ?, content = ?, tags = ?, word_count = ?, updated_at = ?
          WHERE id = ?
        `,
        ).run(
          nextTitle,
          nextContent,
          JSON.stringify(nextTags),
          countWords(nextContent),
          now,
          existing.id,
        );

        const updatedRow = db
          .prepare('SELECT * FROM diary_entries WHERE id = ?')
          .get(existing.id) as unknown as DiaryDbRow;
        const mapped = mapDiaryEntry(updatedRow);
        syncSearchIndex(
          db,
          'diary',
          mapped.id,
          mapped.title || `Journal — ${mapped.entryDate}`,
          `${mapped.entryDate} ${mapped.mood} ${mapped.content}`,
          mapped.tags,
        );
        return mapped;
      }

      const id = newId();
      const title = 'Weekly Review';
      const tags = ['weekly-review'];
      db.prepare(
        `
        INSERT INTO diary_entries (
          id, entry_date, title, content, mood, energy, weather,
          gratitude, highlights, tags, word_count, is_pinned, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'good', 4, '', '[]', '[]', ?, ?, 0, ?, ?)
      `,
      ).run(
        id,
        entryDate,
        title,
        reviewMarkdown,
        JSON.stringify(tags),
        countWords(reviewMarkdown),
        now,
        now,
      );

      const createdRow = db
        .prepare('SELECT * FROM diary_entries WHERE id = ?')
        .get(id) as unknown as DiaryDbRow;
      const mapped = mapDiaryEntry(createdRow);
      syncSearchIndex(
        db,
        'diary',
        mapped.id,
        mapped.title,
        `${mapped.entryDate} ${mapped.mood} ${mapped.content}`,
        mapped.tags,
      );
      return mapped;
    });

    res.json(publishedEntry);
  });

  return router;
}
