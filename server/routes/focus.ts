import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { FocusMode, FocusSession } from '../../shared/types';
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

interface FocusSessionDbRow {
  id: string;
  mode: FocusMode;
  label: string;
  task_id: string | null;
  project_id: string | null;
  started_at: string;
  ended_at: string;
  duration_minutes: number;
  completed: number;
  notes: string;
  created_at: string;
  task_title?: string | null;
  project_title?: string | null;
}

const VALID_FOCUS_MODES = new Set<FocusMode>(['pomodoro', 'deep_work', 'stopwatch']);

function mapFocusSession(row: FocusSessionDbRow): FocusSession {
  const session: FocusSession = {
    id: row.id,
    mode: VALID_FOCUS_MODES.has(row.mode) ? row.mode : 'pomodoro',
    label: row.label,
    taskId: row.task_id,
    projectId: row.project_id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    durationMinutes: row.duration_minutes,
    completed: toBool(row.completed),
    notes: row.notes,
    createdAt: row.created_at,
  };
  if (row.task_title) {
    session.taskTitle = row.task_title;
  }
  if (row.project_title) {
    session.projectTitle = row.project_title;
  }
  return session;
}

function getSessionById(db: DatabaseSync, id: string): FocusSession {
  const row = db
    .prepare(
      `
      SELECT fs.*, t.title AS task_title, p.title AS project_title
      FROM focus_sessions fs
      LEFT JOIN tasks t ON fs.task_id = t.id
      LEFT JOIN projects p ON fs.project_id = p.id
      WHERE fs.id = ?
    `,
    )
    .get(id) as unknown as FocusSessionDbRow;
  return mapFocusSession(row);
}

export function createFocusRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get('/sessions', (req, res) => {
    const rawLimit = Number(req.query.limit ?? 50);
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(500, Math.floor(rawLimit))
        : 50;

    const projectId =
      typeof req.query.projectId === 'string' ? req.query.projectId.trim() : '';
    const params: Array<string | number> = [];
    let whereSql = '';
    if (projectId) {
      whereSql = 'WHERE fs.project_id = ?';
      params.push(projectId);
    }
    params.push(limit);

    const rows = db
      .prepare(
        `
        SELECT fs.*, t.title AS task_title, p.title AS project_title
        FROM focus_sessions fs
        LEFT JOIN tasks t ON fs.task_id = t.id
        LEFT JOIN projects p ON fs.project_id = p.id
        ${whereSql}
        ORDER BY fs.started_at DESC, fs.created_at DESC
        LIMIT ?
      `,
      )
      .all(...params) as unknown as FocusSessionDbRow[];

    res.json(rows.map(mapFocusSession));
  });

  router.post('/sessions', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawMode =
      typeof body.mode === 'string' ? (body.mode.trim() as FocusMode) : 'pomodoro';
    if (!VALID_FOCUS_MODES.has(rawMode)) {
      throw new HttpError(400, 'Invalid focus mode');
    }

    const durationRaw =
      body.durationMinutes !== undefined ? Number(body.durationMinutes) : 0;
    if (!Number.isFinite(durationRaw) || durationRaw < 0) {
      throw new HttpError(400, 'durationMinutes must be a non-negative number');
    }
    const durationMinutes = Math.round(durationRaw);

    const taskId =
      typeof body.taskId === 'string' && body.taskId.trim() ? body.taskId.trim() : null;
    let projectId =
      body.projectId !== undefined
        ? typeof body.projectId === 'string' && body.projectId.trim()
          ? body.projectId.trim()
          : null
        : undefined;

    let linkedTaskTitle = '';
    if (taskId) {
      const taskRow = db
        .prepare('SELECT id, title, project_id FROM tasks WHERE id = ?')
        .get(taskId) as
        | { id: string; title: string; project_id: string | null }
        | undefined;
      if (!taskRow) {
        throw new HttpError(404, 'Linked task not found');
      }
      linkedTaskTitle = taskRow.title;
      if (projectId === undefined) {
        projectId = taskRow.project_id;
      }
    }

    const resolvedProjectId = projectId ?? null;
    if (resolvedProjectId) {
      const proj = db
        .prepare('SELECT id FROM projects WHERE id = ?')
        .get(resolvedProjectId);
      if (!proj) {
        throw new HttpError(400, 'Referenced project does not exist');
      }
    }

    const now = nowIso();
    const endedAt =
      typeof body.endedAt === 'string' && body.endedAt.trim()
        ? body.endedAt.trim()
        : `${todayIso()}T${now.slice(11)}`;
    const startedAt =
      typeof body.startedAt === 'string' && body.startedAt.trim()
        ? body.startedAt.trim()
        : (() => {
            const startDt = new Date(Date.now() - durationMinutes * 60_000);
            const startDate = todayIso(startDt);
            const h = String(startDt.getHours()).padStart(2, '0');
            const m = String(startDt.getMinutes()).padStart(2, '0');
            const s = String(startDt.getSeconds()).padStart(2, '0');
            return `${startDate}T${h}:${m}:${s}`;
          })();

    const label =
      typeof body.label === 'string' && body.label.trim()
        ? body.label.trim()
        : linkedTaskTitle || 'Focus Session';
    const completed = body.completed !== undefined ? toBool(body.completed) : true;
    const notes = typeof body.notes === 'string' ? body.notes : '';
    const id = newId();

    withTransaction(db, () => {
      db.prepare(
        `
        INSERT INTO focus_sessions (
          id, mode, label, task_id, project_id, started_at, ended_at,
          duration_minutes, completed, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      ).run(
        id,
        rawMode,
        label,
        taskId,
        resolvedProjectId,
        startedAt,
        endedAt,
        durationMinutes,
        toInt(completed),
        notes,
        now,
      );

      if (taskId && durationMinutes > 0) {
        db.prepare(
          `
          UPDATE tasks
          SET actual_minutes = actual_minutes + ?, updated_at = ?
          WHERE id = ?
        `,
        ).run(durationMinutes, now, taskId);
      }
    });

    res.status(201).json(getSessionById(db, id));
  });

  router.get('/stats', (_req, res) => {
    const today = todayIso();
    const weekStart = addDaysIso(today, -6);

    const todayRow = db
      .prepare(
        `
        SELECT
          COALESCE(SUM(duration_minutes), 0) AS minutes,
          COUNT(*) AS sessions
        FROM focus_sessions
        WHERE substr(started_at, 1, 10) = ?
      `,
      )
      .get(today) as { minutes: number; sessions: number };

    const weekRow = db
      .prepare(
        `
        SELECT COALESCE(SUM(duration_minutes), 0) AS minutes
        FROM focus_sessions
        WHERE substr(started_at, 1, 10) >= ? AND substr(started_at, 1, 10) <= ?
      `,
      )
      .get(weekStart, today) as { minutes: number };

    const totalRow = db
      .prepare(
        `
        SELECT COALESCE(SUM(duration_minutes), 0) AS minutes
        FROM focus_sessions
      `,
      )
      .get() as { minutes: number };

    res.json({
      todayMinutes: todayRow.minutes,
      todaySessions: todayRow.sessions,
      weekMinutes: weekRow.minutes,
      totalMinutes: totalRow.minutes,
    });
  });

  return router;
}
