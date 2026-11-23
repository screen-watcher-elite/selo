import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type {
  Habit,
  HabitFrequency,
  HabitLog,
  HabitWithStats,
} from '../../shared/types';
import { HttpError } from '../app';
import {
  addDaysIso,
  newId,
  nowIso,
  todayIso,
  toBool,
  toInt,
  withTransaction,
} from '../db';
import { removeSearchIndex, syncSearchIndex } from '../db/search';

interface HabitDbRow {
  id: string;
  title: string;
  description: string;
  frequency: HabitFrequency;
  target_per_day: number;
  unit: string;
  color: string;
  icon: string;
  is_archived: number;
  position: number;
  created_at: string;
  updated_at: string;
}

interface HabitLogDbRow {
  id: string;
  habit_id: string;
  log_date: string;
  count: number;
  note: string;
  created_at: string;
}

const VALID_FREQUENCIES = new Set<HabitFrequency>(['daily', 'weekdays', 'weekly']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function mapHabit(row: HabitDbRow): Habit {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    frequency: VALID_FREQUENCIES.has(row.frequency) ? row.frequency : 'daily',
    targetPerDay: row.target_per_day,
    unit: row.unit,
    color: row.color,
    icon: row.icon,
    isArchived: toBool(row.is_archived),
    position: row.position,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapHabitLog(row: HabitLogDbRow): HabitLog {
  return {
    id: row.id,
    habitId: row.habit_id,
    logDate: row.log_date,
    count: row.count,
    note: row.note,
    createdAt: row.created_at,
  };
}

function isWeekdayDate(dateStr: string): boolean {
  const [y, m, d] = dateStr.split('-').map(Number);
  const day = new Date(y, (m || 1) - 1, d || 1).getDay();
  return day !== 0 && day !== 6;
}

function isScheduledDay(dateStr: string, frequency: HabitFrequency): boolean {
  if (frequency === 'weekdays') {
    return isWeekdayDate(dateStr);
  }
  return true;
}

function weekStartMonday(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const day = dt.getDay(); // 0 = Sun, 1 = Mon, ...
  const diffToMonday = day === 0 ? -6 : 1 - day;
  dt.setDate(dt.getDate() + diffToMonday);
  return todayIso(dt);
}

function allGapDaysUnscheduled(
  prevDate: string,
  nextDate: string,
  frequency: HabitFrequency,
): boolean {
  let cursor = addDaysIso(prevDate, 1);
  while (cursor < nextDate) {
    if (isScheduledDay(cursor, frequency)) {
      return false;
    }
    cursor = addDaysIso(cursor, 1);
  }
  return cursor === nextDate;
}

function computeHabitStats(
  habit: Habit,
  allLogs: HabitLog[],
  today: string,
): HabitWithStats {
  const target = Math.max(1, habit.targetPerDay);
  const cutoff90 = addDaysIso(today, -89);
  const recentLogs = allLogs.filter((l) => l.logDate >= cutoff90 && l.logDate <= today);
  const todayLog = allLogs.find((l) => l.logDate === today);
  const todayCount = todayLog ? todayLog.count : 0;

  let currentStreak = 0;
  let longestStreak = 0;
  let completionRate = 0;

  const createdDate = habit.createdAt.slice(0, 10);
  const earliestLogDate = allLogs.length > 0 ? allLogs[0].logDate : createdDate;
  const habitOrigin = earliestLogDate < createdDate ? earliestLogDate : createdDate;
  const window30Start = addDaysIso(today, -29);
  const effectiveStart = habitOrigin > window30Start ? habitOrigin : window30Start;

  if (habit.frequency === 'weekly') {
    const weekTotals = new Map<string, number>();
    for (const log of allLogs) {
      if (log.logDate > today) continue;
      const ws = weekStartMonday(log.logDate);
      weekTotals.set(ws, (weekTotals.get(ws) ?? 0) + log.count);
    }

    const completedWeeks = Array.from(weekTotals.entries())
      .filter(([, total]) => total >= target)
      .map(([ws]) => ws)
      .sort();
    const completedWeekSet = new Set(completedWeeks);

    const thisWeek = weekStartMonday(today);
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
      windowWeeks.add(weekStartMonday(dCursor));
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
    const completedDates = allLogs
      .filter((l) => l.count >= target && l.logDate <= today)
      .map((l) => l.logDate)
      .sort();
    const completedSet = new Set(completedDates);

    // Current streak: include today if completed; otherwise start from yesterday
    let cursor = completedSet.has(today) ? today : addDaysIso(today, -1);
    const minBound =
      completedDates.length > 0
        ? addDaysIso(completedDates[0], -7)
        : addDaysIso(today, -1);
    while (cursor >= minBound) {
      if (completedSet.has(cursor)) {
        currentStreak += 1;
        cursor = addDaysIso(cursor, -1);
      } else if (!isScheduledDay(cursor, habit.frequency)) {
        cursor = addDaysIso(cursor, -1);
      } else {
        break;
      }
    }

    // Longest streak across all completed dates
    let run = 0;
    let prevDate: string | null = null;
    for (const dateStr of completedDates) {
      if (prevDate === null) {
        run = 1;
      } else if (allGapDaysUnscheduled(prevDate, dateStr, habit.frequency)) {
        run += 1;
      } else {
        run = 1;
      }
      if (run > longestStreak) longestStreak = run;
      prevDate = dateStr;
    }

    // 30-day completion rate bounded to habit existence/history within last 30 days
    let expectedDays = 0;
    let completedDays = 0;
    let dCursor = effectiveStart;
    while (dCursor <= today) {
      const scheduled = isScheduledDay(dCursor, habit.frequency);
      if (scheduled) {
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
    ...habit,
    todayCount,
    currentStreak,
    longestStreak,
    completionRate,
    logs: recentLogs,
  };
}

function getHabitWithStatsOrThrow(db: DatabaseSync, id: string): HabitWithStats {
  const row = db
    .prepare('SELECT * FROM habits WHERE id = ?')
    .get(id) as HabitDbRow | undefined;
  if (!row) {
    throw new HttpError(404, 'Habit not found');
  }
  const habit = mapHabit(row);
  const logRows = db
    .prepare('SELECT * FROM habit_logs WHERE habit_id = ? ORDER BY log_date ASC')
    .all(id) as unknown as HabitLogDbRow[];
  return computeHabitStats(habit, logRows.map(mapHabitLog), todayIso());
}

function syncHabitFts(db: DatabaseSync, habit: Habit): void {
  syncSearchIndex(
    db,
    'habit',
    habit.id,
    habit.title,
    `${habit.frequency} ${habit.description}`,
    [habit.frequency],
  );
}

export function createHabitsRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const includeArchived =
      req.query.includeArchived === 'true' || req.query.includeArchived === '1';

    const habitRows = db
      .prepare(
        `
        SELECT * FROM habits
        ${includeArchived ? '' : 'WHERE is_archived = 0'}
        ORDER BY position ASC, created_at ASC
      `,
      )
      .all() as unknown as HabitDbRow[];

    const logRows = db
      .prepare('SELECT * FROM habit_logs ORDER BY log_date ASC')
      .all() as unknown as HabitLogDbRow[];

    const logsByHabit = new Map<string, HabitLog[]>();
    for (const logRow of logRows) {
      const mapped = mapHabitLog(logRow);
      const list = logsByHabit.get(mapped.habitId);
      if (list) {
        list.push(mapped);
      } else {
        logsByHabit.set(mapped.habitId, [mapped]);
      }
    }

    const today = todayIso();
    const result = habitRows.map((row) => {
      const habit = mapHabit(row);
      return computeHabitStats(habit, logsByHabit.get(habit.id) ?? [], today);
    });

    res.json(result);
  });

  router.post('/', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) {
      throw new HttpError(400, 'Habit title is required');
    }

    const rawFreq =
      typeof body.frequency === 'string'
        ? (body.frequency.trim() as HabitFrequency)
        : 'daily';
    if (!VALID_FREQUENCIES.has(rawFreq)) {
      throw new HttpError(400, 'Invalid habit frequency');
    }

    const targetPerDay =
      typeof body.targetPerDay === 'number' &&
      Number.isFinite(body.targetPerDay) &&
      body.targetPerDay > 0
        ? Math.floor(body.targetPerDay)
        : 1;

    const description =
      typeof body.description === 'string' ? body.description.trim() : '';
    const unit =
      typeof body.unit === 'string' && body.unit.trim() ? body.unit.trim() : 'times';
    const color =
      typeof body.color === 'string' && body.color.trim()
        ? body.color.trim()
        : '#3B6E52';
    const icon =
      typeof body.icon === 'string' && body.icon.trim()
        ? body.icon.trim()
        : 'check-circle';

    const maxRow = db
      .prepare('SELECT COALESCE(MAX(position), -1) AS max_pos FROM habits')
      .get() as { max_pos: number };
    const position =
      typeof body.position === 'number' && Number.isFinite(body.position)
        ? Math.floor(body.position)
        : maxRow.max_pos + 1;

    const id = newId();
    const now = nowIso();

    withTransaction(db, () => {
      db.prepare(
        `
        INSERT INTO habits (
          id, title, description, frequency, target_per_day, unit,
          color, icon, is_archived, position, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
      `,
      ).run(
        id,
        title,
        description,
        rawFreq,
        targetPerDay,
        unit,
        color,
        icon,
        position,
        now,
        now,
      );

      syncHabitFts(db, {
        id,
        title,
        description,
        frequency: rawFreq,
        targetPerDay,
        unit,
        color,
        icon,
        isArchived: false,
        position,
        createdAt: now,
        updatedAt: now,
      });
    });

    res.status(201).json(getHabitWithStatsOrThrow(db, id));
  });

  router.patch('/:id', (req, res) => {
    const row = db
      .prepare('SELECT * FROM habits WHERE id = ?')
      .get(req.params.id) as HabitDbRow | undefined;
    if (!row) {
      throw new HttpError(404, 'Habit not found');
    }
    const existing = mapHabit(row);
    const body = (req.body ?? {}) as Record<string, unknown>;

    const title = body.title !== undefined ? String(body.title).trim() : existing.title;
    if (!title) {
      throw new HttpError(400, 'Habit title cannot be empty');
    }

    const frequency =
      body.frequency !== undefined
        ? (String(body.frequency).trim() as HabitFrequency)
        : existing.frequency;
    if (!VALID_FREQUENCIES.has(frequency)) {
      throw new HttpError(400, 'Invalid habit frequency');
    }

    const targetPerDay =
      typeof body.targetPerDay === 'number' &&
      Number.isFinite(body.targetPerDay) &&
      body.targetPerDay > 0
        ? Math.floor(body.targetPerDay)
        : existing.targetPerDay;

    const description =
      body.description !== undefined ? String(body.description) : existing.description;
    const unit =
      body.unit !== undefined && String(body.unit).trim()
        ? String(body.unit).trim()
        : existing.unit;
    const color =
      body.color !== undefined && String(body.color).trim()
        ? String(body.color).trim()
        : existing.color;
    const icon =
      body.icon !== undefined && String(body.icon).trim()
        ? String(body.icon).trim()
        : existing.icon;
    const isArchived =
      body.isArchived !== undefined ? toBool(body.isArchived) : existing.isArchived;
    const position =
      typeof body.position === 'number' && Number.isFinite(body.position)
        ? Math.floor(body.position)
        : existing.position;
    const now = nowIso();

    const updated: Habit = {
      ...existing,
      title,
      description,
      frequency,
      targetPerDay,
      unit,
      color,
      icon,
      isArchived,
      position,
      updatedAt: now,
    };

    withTransaction(db, () => {
      db.prepare(
        `
        UPDATE habits
        SET title = ?, description = ?, frequency = ?, target_per_day = ?,
            unit = ?, color = ?, icon = ?, is_archived = ?, position = ?, updated_at = ?
        WHERE id = ?
      `,
      ).run(
        updated.title,
        updated.description,
        updated.frequency,
        updated.targetPerDay,
        updated.unit,
        updated.color,
        updated.icon,
        toInt(updated.isArchived),
        updated.position,
        now,
        existing.id,
      );
      syncHabitFts(db, updated);
    });

    res.json(getHabitWithStatsOrThrow(db, existing.id));
  });

  router.delete('/:id', (req, res) => {
    const existing = db
      .prepare('SELECT id FROM habits WHERE id = ?')
      .get(req.params.id) as { id: string } | undefined;
    if (!existing) {
      throw new HttpError(404, 'Habit not found');
    }

    withTransaction(db, () => {
      db.prepare('DELETE FROM habits WHERE id = ?').run(existing.id);
      removeSearchIndex(db, 'habit', existing.id);
    });

    res.json({ deleted: true, id: existing.id });
  });

  router.post('/:id/log', (req, res) => {
    const habitRow = db
      .prepare('SELECT id FROM habits WHERE id = ?')
      .get(req.params.id) as { id: string } | undefined;
    if (!habitRow) {
      throw new HttpError(404, 'Habit not found');
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const logDate =
      typeof body.date === 'string' && body.date.trim()
        ? body.date.trim()
        : todayIso();
    if (!ISO_DATE_RE.test(logDate)) {
      throw new HttpError(400, 'Invalid date format (expected YYYY-MM-DD)');
    }

    const rawCount = Number(body.count);
    if (!Number.isFinite(rawCount)) {
      throw new HttpError(400, 'Numeric count is required');
    }
    const count = Math.floor(rawCount);
    const note = typeof body.note === 'string' ? body.note : undefined;
    const now = nowIso();

    withTransaction(db, () => {
      if (count <= 0) {
        db.prepare('DELETE FROM habit_logs WHERE habit_id = ? AND log_date = ?').run(
          habitRow.id,
          logDate,
        );
      } else {
        const existingLog = db
          .prepare('SELECT id, note FROM habit_logs WHERE habit_id = ? AND log_date = ?')
          .get(habitRow.id, logDate) as { id: string; note: string } | undefined;

        const resolvedNote = note !== undefined ? note : existingLog?.note ?? '';
        db.prepare(
          `
          INSERT INTO habit_logs (id, habit_id, log_date, count, note, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(habit_id, log_date) DO UPDATE SET
            count = excluded.count,
            note = excluded.note
        `,
        ).run(newId(), habitRow.id, logDate, count, resolvedNote, now);
      }
    });

    res.json(getHabitWithStatsOrThrow(db, habitRow.id));
  });

  return router;
}
