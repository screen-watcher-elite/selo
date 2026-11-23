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

function allGapDaysUnscheduled(
  prevDate: string,
  nextDate: string,
  frequency: HabitFrequency,
): boolean {
  let cursor = addDaysIso(prevDate, 1);
  while (cursor < nextDate) {
    if (isScheduledHabitDay(cursor, frequency)) {
      return false;
    }
    cursor = addDaysIso(cursor, 1);
  }
  return cursor === nextDate;
}

function computeHabitStats(
  habit: HabitRow,
  allLogsAsc: HabitLogRow[],
  today: string,
): HabitWithStats {
  const frequency = (
    habit.frequency === 'weekdays' || habit.frequency === 'weekly'
      ? habit.frequency
      : 'daily'
  ) as HabitFrequency;
  const target = Math.max(1, Number(habit.target_per_day ?? 1));
  const cutoff90 = addDaysIso(today, -89);

  const recentLogs: HabitLog[] = [];
  let todayCount = 0;

  for (const log of allLogsAsc) {
    if (log.log_date === today) {
      todayCount = Number(log.count ?? 0);
    }
    if (log.log_date >= cutoff90 && log.log_date <= today) {
      recentLogs.push({
        id: log.id,
        habitId: log.habit_id,
        logDate: log.log_date,
        count: Number(log.count ?? 0),
        note: log.note,
        createdAt: log.created_at,
      });
    }
  }

  let currentStreak = 0;
  let longestStreak = 0;
  let completionRate = 0;

  const createdDate = habit.created_at.slice(0, 10);
  const earliestLogDate =
    allLogsAsc.length > 0 ? allLogsAsc[0].log_date : createdDate;
  const habitOrigin = earliestLogDate < createdDate ? earliestLogDate : createdDate;
  const window30Start = addDaysIso(today, -29);
  const effectiveStart = habitOrigin > window30Start ? habitOrigin : window30Start;

  if (frequency === 'weekly') {
    const weekTotals = new Map<string, number>();
    for (const log of allLogsAsc) {
      if (log.log_date > today) continue;
      const ws = getWeekStartMonday(log.log_date);
      weekTotals.set(ws, (weekTotals.get(ws) ?? 0) + Number(log.count ?? 0));
    }

    const completedWeeks = Array.from(weekTotals.entries())
      .filter(([, total]) => total >= target)
      .map(([ws]) => ws)
      .sort();
    const completedWeekSet = new Set(completedWeeks);

    const thisWeek = getWeekStartMonday(today);
    let cursor = completedWeekSet.has(thisWeek)
      ? thisWeek
      : addDaysIso(thisWeek, -7);
    while (completedWeekSet.has(cursor)) {
      currentStreak += 1;
      cursor = addDaysIso(cursor, -7);
    }

    let run = 0;
    let prevWeek: string | null = null;
    for (const ws of completedWeeks) {
      if (prevWeek !== null && ws === addDaysIso(prevWeek, 7)) {
        run += 1;
      } else {
        run = 1;
      }
      if (run > longestStreak) longestStreak = run;
      prevWeek = ws;
    }

    const windowWeeks = new Set<string>();
    let dCursor = effectiveStart;
    while (dCursor <= today) {
      windowWeeks.add(getWeekStartMonday(dCursor));
      dCursor = addDaysIso(dCursor, 1);
    }
    const completedInWindow = Array.from(windowWeeks).filter((ws) =>
      completedWeekSet.has(ws),
    ).length;
    completionRate =
      windowWeeks.size > 0
        ? Math.min(100, Math.round((completedInWindow / windowWeeks.size) * 100))
        : 0;
  } else {
    const completedDates = allLogsAsc
      .filter((l) => Number(l.count ?? 0) >= target && l.log_date <= today)
      .map((l) => l.log_date)
      .sort();
    const completedSet = new Set(completedDates);

    let cursor = completedSet.has(today) ? today : addDaysIso(today, -1);
    const minBound =
      completedDates.length > 0
        ? addDaysIso(completedDates[0], -7)
        : addDaysIso(today, -1);
    while (cursor >= minBound) {
      if (completedSet.has(cursor)) {
        currentStreak += 1;
        cursor = addDaysIso(cursor, -1);
      } else if (!isScheduledHabitDay(cursor, frequency)) {
        cursor = addDaysIso(cursor, -1);
      } else {
        break;
      }
    }

    let run = 0;
    let prevDate: string | null = null;
    for (const dateStr of completedDates) {
      if (prevDate === null) {
        run = 1;
      } else if (allGapDaysUnscheduled(prevDate, dateStr, frequency)) {
        run += 1;
      } else {
        run = 1;
      }
      if (run > longestStreak) longestStreak = run;
      prevDate = dateStr;
    }

    let expectedDays = 0;
    let completedDays = 0;
    let dCursor = effectiveStart;
    while (dCursor <= today) {
      if (isScheduledHabitDay(dCursor, frequency)) {
        expectedDays += 1;
      }
      if (completedSet.has(dCursor)) {
        completedDays += 1;
      }
      dCursor = addDaysIso(dCursor, 1);
    }
    completionRate =
      expectedDays > 0
        ? Math.min(100, Math.round((completedDays / expectedDays) * 100))
        : 0;
  }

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
        .prepare('SELECT * FROM habit_logs ORDER BY log_date ASC')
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
