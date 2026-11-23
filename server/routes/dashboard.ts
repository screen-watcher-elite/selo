import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type {
  CalendarEvent,
  DashboardData,
  HabitFrequency,
  HabitLog,
  HabitWithStats,
  Milestone,
} from '../../shared/types';
import { addDaysIso, getSettings, toBool, todayIso } from '../db';
import { mapDiaryRow, type DiaryRow } from './diary';
import { mapNoteRow, type NoteRow } from './notes';
import {
  listProjectsWithCounts,
  mapMilestoneRow,
  type MilestoneRow,
} from './projects';
import {
  hydrateTaskSubtasks,
  mapTaskRow,
  runRoute,
  type TaskRow,
} from './tasks';

interface HabitRow {
  id: string;
  title: string;
  description: string;
  frequency: string;
  target_per_day: number;
  unit: string;
  color: string;
  icon: string;
  is_archived: number;
  position: number;
  created_at: string;
  updated_at: string;
}

interface HabitLogRow {
  id: string;
  habit_id: string;
  log_date: string;
  count: number;
  note: string;
  created_at: string;
}

interface CalendarEventRow {
  id: string;
  title: string;
  description: string;
  event_date: string;
  start_time: string | null;
  end_time: string | null;
  all_day: number;
  color: string;
  category: string;
  project_id: string | null;
  task_id: string | null;
  created_at: string;
  updated_at: string;
}

function getIsoWeekday(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).getDay(); // 0=Sun .. 6=Sat
}

function isScheduledHabitDay(dateStr: string, frequency: HabitFrequency): boolean {
  if (frequency === 'weekdays') {
    const day = getIsoWeekday(dateStr);
    return day >= 1 && day <= 5;
  }
  return true;
}

function getWeekStartMonday(dateStr: string): string {
  const day = getIsoWeekday(dateStr);
  const diff = day === 0 ? -6 : 1 - day;
  return addDaysIso(dateStr, diff);
}

function computeHabitStats(
  habit: HabitRow,
  allLogs: HabitLogRow[],
  today: string,
): HabitWithStats {
  const frequency = habit.frequency as HabitFrequency;
  const target = Math.max(1, Number(habit.target_per_day ?? 1));
  const completedDates = new Set<string>();
  let todayCount = 0;

  for (const log of allLogs) {
    if (log.log_date === today) {
      todayCount = Number(log.count ?? 0);
    }
    if (Number(log.count ?? 0) >= target) {
      completedDates.add(log.log_date);
    }
  }

  let currentStreak = 0;
  let longestStreak = 0;

  if (frequency === 'weekly') {
    const completedWeeks = new Set<string>();
    for (const d of completedDates) {
      completedWeeks.add(getWeekStartMonday(d));
    }

    let weekCursor = getWeekStartMonday(today);
    if (!completedWeeks.has(weekCursor)) {
      weekCursor = addDaysIso(weekCursor, -7);
    }
    while (completedWeeks.has(weekCursor)) {
      currentStreak += 1;
      weekCursor = addDaysIso(weekCursor, -7);
    }

    if (completedWeeks.size > 0) {
      const sortedWeeks = Array.from(completedWeeks).sort();
      let run = 0;
      let prevWeek: string | null = null;
      for (const wk of sortedWeeks) {
        if (prevWeek && addDaysIso(prevWeek, 7) === wk) {
          run += 1;
        } else {
          run = 1;
        }
        longestStreak = Math.max(longestStreak, run);
        prevWeek = wk;
      }
    }
  } else {
    let cursor = completedDates.has(today) ? today : addDaysIso(today, -1);
    const earliest = allLogs.length > 0 ? allLogs[allLogs.length - 1].log_date : today;
    const stopDate = earliest < addDaysIso(today, -365) ? earliest : addDaysIso(today, -365);

    while (cursor >= stopDate) {
      if (completedDates.has(cursor)) {
        currentStreak += 1;
        cursor = addDaysIso(cursor, -1);
      } else if (!isScheduledHabitDay(cursor, frequency)) {
        cursor = addDaysIso(cursor, -1);
      } else {
        break;
      }
    }

    if (completedDates.size > 0) {
      const sortedDates = Array.from(completedDates).sort();
      const firstDate = sortedDates[0];
      let run = 0;
      let scan = firstDate;
      while (scan <= today) {
        if (completedDates.has(scan)) {
          run += 1;
          longestStreak = Math.max(longestStreak, run);
        } else if (isScheduledHabitDay(scan, frequency)) {
          run = 0;
        }
        scan = addDaysIso(scan, 1);
      }
    }
  }

  // 30-day completion rate
  let completionRate = 0;
  if (frequency === 'weekly') {
    const recentWeeks = new Set<string>();
    const cutoff30 = addDaysIso(today, -29);
    for (const d of completedDates) {
      if (d >= cutoff30 && d <= today) {
        recentWeeks.add(getWeekStartMonday(d));
      }
    }
    completionRate = Math.min(100, Math.round((recentWeeks.size / 4) * 100));
  } else {
    let scheduled = 0;
    let completed = 0;
    for (let i = -29; i <= 0; i++) {
      const d = addDaysIso(today, i);
      if (isScheduledHabitDay(d, frequency)) {
        scheduled += 1;
        if (completedDates.has(d)) completed += 1;
      } else if (completedDates.has(d)) {
        completed += 1;
      }
    }
    completionRate = scheduled > 0 ? Math.min(100, Math.round((completed / scheduled) * 100)) : 0;
  }

  const cutoff90 = addDaysIso(today, -89);
  const recentLogs: HabitLog[] = allLogs
    .filter((l) => l.log_date >= cutoff90)
    .map((l) => ({
      id: l.id,
      habitId: l.habit_id,
      logDate: l.log_date,
      count: Number(l.count ?? 0),
      note: l.note,
      createdAt: l.created_at,
    }));

  return {
    id: habit.id,
    title: habit.title,
    description: habit.description,
    frequency,
    targetPerDay: target,
    unit: habit.unit,
    color: habit.color,
    icon: habit.icon,
    isArchived: toBool(habit.is_archived),
    position: Number(habit.position ?? 0),
    createdAt: habit.created_at,
    updatedAt: habit.updated_at,
    todayCount,
    currentStreak,
    longestStreak,
    completionRate,
    logs: recentLogs,
  };
}

function mapCalendarEventRow(row: CalendarEventRow): CalendarEvent {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    eventDate: row.event_date,
    startTime: row.start_time ?? null,
    endTime: row.end_time ?? null,
    allDay: toBool(row.all_day),
    color: row.color,
    category: row.category,
    projectId: row.project_id ?? null,
    taskId: row.task_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Express router factory for `/api/dashboard`.
 */
export function createDashboardRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get(
    '/',
    runRoute((_req, res) => {
      const today = todayIso();
      const settings = getSettings(db);

      const todayTaskRows = db
        .prepare(
          `
          SELECT t.*, p.title AS project_title, p.color AS project_color
          FROM tasks t
          LEFT JOIN projects p ON t.project_id = p.id
          WHERE t.parent_task_id IS NULL
            AND (t.due_date = ? OR substr(t.scheduled_start, 1, 10) = ?)
          ORDER BY
            CASE WHEN t.status = 'done' THEN 1 ELSE 0 END ASC,
            CASE t.priority
              WHEN 'urgent' THEN 0
              WHEN 'high' THEN 1
              WHEN 'medium' THEN 2
              ELSE 3
            END ASC,
            t.position ASC
        `,
        )
        .all(today, today) as unknown as TaskRow[];
      const todayTasks = hydrateTaskSubtasks(db, todayTaskRows.map(mapTaskRow));

      const overdueTaskRows = db
        .prepare(
          `
          SELECT t.*, p.title AS project_title, p.color AS project_color
          FROM tasks t
          LEFT JOIN projects p ON t.project_id = p.id
          WHERE t.parent_task_id IS NULL
            AND t.due_date IS NOT NULL
            AND t.due_date < ?
            AND t.status != 'done'
          ORDER BY t.due_date ASC, t.position ASC
        `,
        )
        .all(today) as unknown as TaskRow[];
      const overdueTasks = hydrateTaskSubtasks(db, overdueTaskRows.map(mapTaskRow));

      const activeProjects = listProjectsWithCounts(db, { status: 'active' });

      const habitRows = db
        .prepare(
          'SELECT * FROM habits WHERE is_archived = 0 ORDER BY position ASC, created_at ASC',
        )
        .all() as unknown as HabitRow[];
      const habitLogRows = db
        .prepare('SELECT * FROM habit_logs ORDER BY log_date DESC')
        .all() as unknown as HabitLogRow[];
      const logsByHabit = new Map<string, HabitLogRow[]>();
      for (const log of habitLogRows) {
        const list = logsByHabit.get(log.habit_id) ?? [];
        list.push(log);
        logsByHabit.set(log.habit_id, list);
      }
      const todayHabits = habitRows.map((h) =>
        computeHabitStats(h, logsByHabit.get(h.id) ?? [], today),
      );

      const diaryRow = db
        .prepare('SELECT * FROM diary_entries WHERE entry_date = ?')
        .get(today) as unknown as DiaryRow | undefined;
      const todayDiary = diaryRow ? mapDiaryRow(diaryRow) : null;

      const eventRows = db
        .prepare(
          `
          SELECT * FROM calendar_events
          WHERE event_date = ?
          ORDER BY all_day DESC, start_time ASC, created_at ASC
        `,
        )
        .all(today) as unknown as CalendarEventRow[];
      const todayEvents = eventRows.map(mapCalendarEventRow);

      const inboxRow = db
        .prepare('SELECT COUNT(*) AS cnt FROM inbox_items WHERE processed = 0')
        .get() as { cnt: number };

      const focusRow = db
        .prepare(
          `
          SELECT COUNT(*) AS cnt, COALESCE(SUM(duration_minutes), 0) AS mins
          FROM focus_sessions
          WHERE substr(started_at, 1, 10) = ?
        `,
        )
        .get(today) as { cnt: number; mins: number };

      const recentNoteRows = db
        .prepare(
          `
          SELECT n.*, p.title AS project_title, p.color AS project_color
          FROM notes n
          LEFT JOIN projects p ON n.project_id = p.id
          WHERE n.is_template = 0
          ORDER BY n.is_pinned DESC, n.updated_at DESC
          LIMIT 6
        `,
        )
        .all() as unknown as NoteRow[];
      const recentNotes = recentNoteRows.map(mapNoteRow);

      const milestoneRows = db
        .prepare(
          `
          SELECT m.*, p.title AS project_title, p.color AS project_color
          FROM milestones m
          JOIN projects p ON m.project_id = p.id
          WHERE m.completed = 0
            AND m.due_date IS NOT NULL
            AND m.due_date >= ?
            AND p.status != 'archived'
          ORDER BY m.due_date ASC, m.position ASC
          LIMIT 6
        `,
        )
        .all(today) as unknown as MilestoneRow[];
      const upcomingMilestones: Array<
        Milestone & { projectTitle?: string; projectColor?: string }
      > = milestoneRows.map(mapMilestoneRow);

      const payload: DashboardData = {
        today,
        greetingName: settings.userName,
        dailyIntention: settings.dailyIntention,
        dailyIntentionDate: settings.dailyIntentionDate,
        todayTasks,
        overdueTasks,
        activeProjects,
        todayHabits,
        todayDiary,
        todayEvents,
        inboxCount: Number(inboxRow.cnt ?? 0),
        focusTodayMinutes: Number(focusRow.mins ?? 0),
        focusSessionsToday: Number(focusRow.cnt ?? 0),
        recentNotes,
        upcomingMilestones,
      };

      res.json(payload);
    }),
  );

  return router;
}
