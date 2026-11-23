import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type {
  EisenhowerQuadrant,
  Task,
  TaskPriority,
  TaskRecurrence,
  TaskStatus,
} from '../../shared/types';
import {
  addDaysIso,
  newId,
  nowIso,
  parseJson,
  todayIso,
  withTransaction,
} from '../db';
import { removeSearchIndex, syncSearchIndex } from '../db/search';
import { HttpError } from '../app';

export const TASK_STATUSES: ReadonlySet<TaskStatus> = new Set([
  'backlog',
  'todo',
  'in_progress',
  'review',
  'done',
]);

export const TASK_PRIORITIES: ReadonlySet<TaskPriority> = new Set([
  'urgent',
  'high',
  'medium',
  'low',
]);

export const TASK_QUADRANTS: ReadonlySet<EisenhowerQuadrant> = new Set([
  'do',
  'schedule',
  'delegate',
  'eliminate',
]);

export const TASK_RECURRENCES: ReadonlySet<TaskRecurrence> = new Set([
  'none',
  'daily',
  'weekly',
  'monthly',
]);

export interface TaskRow {
  id: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  quadrant: string;
  project_id: string | null;
  milestone_id: string | null;
  parent_task_id: string | null;
  due_date: string | null;
  scheduled_start: string | null;
  estimated_minutes: number | null;
  actual_minutes: number;
  recurrence: string;
  tags: string;
  position: number;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  project_title?: string | null;
  project_color?: string | null;
}

/**
 * Wraps an Express route handler so thrown `HttpError` instances return
 * structured JSON errors even when mounted without the app-level error handler.
 */
export function runRoute(
  handler: (req: Request, res: Response, next: NextFunction) => void,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    try {
      handler(req, res, next);
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      next(err);
    }
  };
}

/** Escapes `%`, `_`, and `\` for SQLite `LIKE ... ESCAPE '\'` queries. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

/** Normalizes string arrays or comma-separated strings into clean string lists. */
export function normalizeStringArray(input: unknown, fallback: string[] = []): string[] {
  if (input === undefined) return fallback;
  if (input === null) return [];
  if (Array.isArray(input)) {
    return input.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      const parsed = parseJson<unknown>(trimmed, null);
      if (Array.isArray(parsed)) {
        return parsed.map((v) => String(v).trim()).filter(Boolean);
      }
    }
    return trimmed
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return fallback;
}

/** Validates an enum string against an allowed set, throwing 400 on mismatch. */
export function assertEnum<T extends string>(
  value: unknown,
  allowed: ReadonlySet<T>,
  fieldName: string,
): T {
  if (typeof value !== 'string' || !allowed.has(value as T)) {
    throw new HttpError(400, `Invalid ${fieldName}: ${String(value)}`);
  }
  return value as T;
}

/** Maps a SQLite `tasks` row (with optional joined project columns) to `Task`. */
export function mapTaskRow(row: TaskRow): Task {
  const task: Task = {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status as TaskStatus,
    priority: row.priority as TaskPriority,
    quadrant: row.quadrant as EisenhowerQuadrant,
    projectId: row.project_id ?? null,
    milestoneId: row.milestone_id ?? null,
    parentTaskId: row.parent_task_id ?? null,
    dueDate: row.due_date ?? null,
    scheduledStart: row.scheduled_start ?? null,
    estimatedMinutes:
      row.estimated_minutes !== null && row.estimated_minutes !== undefined
        ? Number(row.estimated_minutes)
        : null,
    actualMinutes: Number(row.actual_minutes ?? 0),
    recurrence: row.recurrence as TaskRecurrence,
    tags: parseJson<string[]>(row.tags, []),
    position: Number(row.position ?? 0),
    completedAt: row.completed_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.project_title) {
    task.projectTitle = row.project_title;
  }
  if (row.project_color) {
    task.projectColor = row.project_color;
  }
  return task;
}

/** Attaches nested `subtasks` arrays to a list of top-level `Task` objects. */
export function hydrateTaskSubtasks(db: DatabaseSync, tasks: Task[]): Task[] {
  if (tasks.length === 0) return [];
  const parentIds = tasks.map((t) => t.id);
  const placeholders = parentIds.map(() => '?').join(', ');
  const subRows = db
    .prepare(
      `
      SELECT t.*, p.title AS project_title, p.color AS project_color
      FROM tasks t
      LEFT JOIN projects p ON t.project_id = p.id
      WHERE t.parent_task_id IN (${placeholders})
      ORDER BY t.position ASC, t.created_at ASC
    `,
    )
    .all(...parentIds) as unknown as TaskRow[];

  const byParent = new Map<string, Task[]>();
  for (const row of subRows) {
    const mapped = mapTaskRow(row);
    const parentId = row.parent_task_id!;
    const list = byParent.get(parentId) ?? [];
    list.push(mapped);
    byParent.set(parentId, list);
  }

  return tasks.map((t) => ({
    ...t,
    subtasks: byParent.get(t.id) ?? [],
  }));
}

/** Fetches a single task by ID (with project metadata and nested subtasks if top-level). */
export function getTaskById(db: DatabaseSync, id: string): Task | null {
  const row = db
    .prepare(
      `
      SELECT t.*, p.title AS project_title, p.color AS project_color
      FROM tasks t
      LEFT JOIN projects p ON t.project_id = p.id
      WHERE t.id = ?
    `,
    )
    .get(id) as unknown as TaskRow | undefined;

  if (!row) return null;
  const mapped = mapTaskRow(row);
  if (!mapped.parentTaskId) {
    return hydrateTaskSubtasks(db, [mapped])[0];
  }
  return mapped;
}

function addMonthsIso(baseDateStr: string, months: number): string {
  const [y, m, d] = baseDateStr.split('-').map(Number);
  const targetMonthIdx = (m || 1) - 1 + months;
  const targetYear = (y || 1970) + Math.floor(targetMonthIdx / 12);
  const normalizedMonth = ((targetMonthIdx % 12) + 12) % 12;
  const lastDay = new Date(targetYear, normalizedMonth + 1, 0).getDate();
  const clampedDay = Math.min(d || 1, lastDay);
  return `${targetYear}-${String(normalizedMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

function computeNextRecurrenceDate(
  currentDue: string | null,
  recurrence: TaskRecurrence,
): string {
  const base = currentDue && /^\d{4}-\d{2}-\d{2}$/.test(currentDue) ? currentDue : todayIso();
  if (recurrence === 'daily') return addDaysIso(base, 1);
  if (recurrence === 'weekly') return addDaysIso(base, 7);
  return addMonthsIso(base, 1);
}

function shiftScheduledStart(
  scheduledStart: string | null,
  nextDate: string,
): string | null {
  if (!scheduledStart) return null;
  const match = scheduledStart.match(/^\d{4}-\d{2}-\d{2}(T.*)$/);
  if (match) {
    return `${nextDate}${match[1]}`;
  }
  return null;
}

function validateTaskRelations(
  db: DatabaseSync,
  projectId: string | null,
  milestoneId: string | null,
  parentTaskId: string | null,
  selfId?: string,
): void {
  if (projectId) {
    const proj = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
    if (!proj) throw new HttpError(400, 'Referenced project does not exist');
  }
  if (milestoneId) {
    const ms = db.prepare('SELECT id FROM milestones WHERE id = ?').get(milestoneId);
    if (!ms) throw new HttpError(400, 'Referenced milestone does not exist');
  }
  if (parentTaskId) {
    if (selfId && parentTaskId === selfId) {
      throw new HttpError(400, 'Task cannot be its own parent');
    }
    const parent = db.prepare('SELECT id FROM tasks WHERE id = ?').get(parentTaskId);
    if (!parent) throw new HttpError(400, 'Referenced parent task does not exist');
  }
}

function parseNullableMinutes(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) {
    throw new HttpError(400, 'Estimated minutes must be a non-negative number');
  }
  return Math.round(n);
}

function collectDescendantTaskIds(db: DatabaseSync, rootId: string): string[] {
  const ids: string[] = [rootId];
  const queue: string[] = [rootId];
  const stmt = db.prepare('SELECT id FROM tasks WHERE parent_task_id = ?');
  while (queue.length > 0) {
    const current = queue.shift()!;
    const children = stmt.all(current) as Array<{ id: string }>;
    for (const child of children) {
      ids.push(child.id);
      queue.push(child.id);
    }
  }
  return ids;
}

function spawnNextRecurringTask(
  db: DatabaseSync,
  params: {
    title: string;
    description: string;
    priority: TaskPriority;
    quadrant: EisenhowerQuadrant;
    projectId: string | null;
    milestoneId: string | null;
    parentTaskId: string | null;
    dueDate: string | null;
    scheduledStart: string | null;
    estimatedMinutes: number | null;
    recurrence: TaskRecurrence;
    tags: string[];
  },
  now: string,
): void {
  if (params.recurrence === 'none') return;

  const nextDue = computeNextRecurrenceDate(params.dueDate, params.recurrence);
  const nextScheduled = shiftScheduledStart(params.scheduledStart, nextDue);
  const spawnedId = newId();
  const maxPosRow = params.parentTaskId
    ? (db
        .prepare(
          'SELECT COALESCE(MAX(position), -1) AS max_pos FROM tasks WHERE parent_task_id = ?',
        )
        .get(params.parentTaskId) as { max_pos: number })
    : (db
        .prepare(
          'SELECT COALESCE(MAX(position), -1) AS max_pos FROM tasks WHERE parent_task_id IS NULL',
        )
        .get() as { max_pos: number });

  db.prepare(
    `
    INSERT INTO tasks (
      id, title, description, status, priority, quadrant,
      project_id, milestone_id, parent_task_id,
      due_date, scheduled_start, estimated_minutes, actual_minutes,
      recurrence, tags, position, completed_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
  ).run(
    spawnedId,
    params.title,
    params.description,
    'todo',
    params.priority,
    params.quadrant,
    params.projectId,
    params.milestoneId,
    params.parentTaskId,
    nextDue,
    nextScheduled,
    params.estimatedMinutes,
    0,
    params.recurrence,
    JSON.stringify(params.tags),
    maxPosRow.max_pos + 1,
    null,
    now,
    now,
  );

  syncSearchIndex(
    db,
    'task',
    spawnedId,
    params.title,
    params.description,
    params.tags,
  );
}

/**
 * Express router factory for `/api/tasks`.
 */
export function createTasksRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get(
    '/',
    runRoute((req, res) => {
      const {
        projectId,
        status,
        priority,
        quadrant,
        due,
        search,
        flat,
      } = req.query as Record<string, string | undefined>;

      const isFlat = flat === 'true';
      const clauses: string[] = [];
      const params: Array<string | number> = [];

      if (!isFlat) {
        clauses.push('t.parent_task_id IS NULL');
      }

      if (projectId && projectId !== 'all') {
        if (projectId === 'none' || projectId === 'null') {
          clauses.push('t.project_id IS NULL');
        } else {
          clauses.push('t.project_id = ?');
          params.push(projectId);
        }
      }

      if (status && status !== 'all') {
        const validStatus = assertEnum(status, TASK_STATUSES, 'status');
        clauses.push('t.status = ?');
        params.push(validStatus);
      }

      if (priority && priority !== 'all') {
        const validPriority = assertEnum(priority, TASK_PRIORITIES, 'priority');
        clauses.push('t.priority = ?');
        params.push(validPriority);
      }

      if (quadrant && quadrant !== 'all') {
        const validQuadrant = assertEnum(quadrant, TASK_QUADRANTS, 'quadrant');
        clauses.push('t.quadrant = ?');
        params.push(validQuadrant);
      }

      if (due && due !== 'all') {
        const today = todayIso();
        if (due === 'today') {
          clauses.push('t.due_date = ?');
          params.push(today);
        } else if (due === 'overdue') {
          clauses.push("t.due_date IS NOT NULL AND t.due_date < ? AND t.status != 'done'");
          params.push(today);
        } else if (due === 'upcoming') {
          clauses.push("t.due_date IS NOT NULL AND t.due_date > ? AND t.status != 'done'");
          params.push(today);
        } else if (/^\d{4}-\d{2}-\d{2}$/.test(due)) {
          clauses.push('t.due_date = ?');
          params.push(due);
        } else {
          throw new HttpError(400, `Invalid due filter: ${due}`);
        }
      }

      if (search && search.trim()) {
        const pattern = `%${escapeLike(search.trim())}%`;
        if (isFlat) {
          clauses.push(
            "(t.title LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\' OR t.tags LIKE ? ESCAPE '\\')",
          );
          params.push(pattern, pattern, pattern);
        } else {
          clauses.push(
            `(t.title LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\' OR t.tags LIKE ? ESCAPE '\\'
              OR EXISTS (
                SELECT 1 FROM tasks sub
                WHERE sub.parent_task_id = t.id
                  AND (sub.title LIKE ? ESCAPE '\\' OR sub.description LIKE ? ESCAPE '\\' OR sub.tags LIKE ? ESCAPE '\\')
              ))`,
          );
          params.push(pattern, pattern, pattern, pattern, pattern, pattern);
        }
      }

      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const rows = db
        .prepare(
          `
          SELECT t.*, p.title AS project_title, p.color AS project_color
          FROM tasks t
          LEFT JOIN projects p ON t.project_id = p.id
          ${whereSql}
          ORDER BY t.position ASC, t.created_at DESC
        `,
        )
        .all(...params) as unknown as TaskRow[];

      const mapped = rows.map(mapTaskRow);
      res.json(isFlat ? mapped : hydrateTaskSubtasks(db, mapped));
    }),
  );

  router.post(
    '/reorder',
    runRoute((req, res) => {
      const items = req.body?.items;
      if (!Array.isArray(items)) {
        throw new HttpError(400, 'items array is required');
      }

      const now = nowIso();
      let updated = 0;

      withTransaction(db, () => {
        const selectStmt = db.prepare('SELECT * FROM tasks WHERE id = ?');
        const updateStmt = db.prepare(`
          UPDATE tasks
          SET status = ?, quadrant = ?, position = ?, completed_at = ?, updated_at = ?
          WHERE id = ?
        `);

        for (const rawItem of items) {
          if (!rawItem || typeof rawItem.id !== 'string') {
            throw new HttpError(400, 'Each reorder item must include a task id');
          }
          const position = Number(rawItem.position);
          if (!Number.isFinite(position)) {
            throw new HttpError(400, 'Each reorder item must include a numeric position');
          }

          const existing = selectStmt.get(rawItem.id) as unknown as
            | TaskRow
            | undefined;
          if (!existing) continue;

          const nextStatus =
            rawItem.status !== undefined
              ? assertEnum(rawItem.status, TASK_STATUSES, 'status')
              : (existing.status as TaskStatus);
          const nextQuadrant =
            rawItem.quadrant !== undefined
              ? assertEnum(rawItem.quadrant, TASK_QUADRANTS, 'quadrant')
              : (existing.quadrant as EisenhowerQuadrant);

          const transitionedToDone =
            existing.status !== 'done' && nextStatus === 'done';
          let completedAt = existing.completed_at;
          if (transitionedToDone) {
            completedAt = now;
          } else if (nextStatus !== 'done' && existing.status === 'done') {
            completedAt = null;
          }

          updateStmt.run(
            nextStatus,
            nextQuadrant,
            Math.round(position),
            completedAt,
            now,
            existing.id,
          );

          const recurrence = existing.recurrence as TaskRecurrence;
          if (transitionedToDone && recurrence !== 'none') {
            spawnNextRecurringTask(
              db,
              {
                title: existing.title,
                description: existing.description,
                priority: existing.priority as TaskPriority,
                quadrant: nextQuadrant,
                projectId: existing.project_id,
                milestoneId: existing.milestone_id,
                parentTaskId: existing.parent_task_id,
                dueDate: existing.due_date,
                scheduledStart: existing.scheduled_start,
                estimatedMinutes: existing.estimated_minutes,
                recurrence,
                tags: parseJson<string[]>(existing.tags, []),
              },
              now,
            );
          }

          updated += 1;
        }
      });

      res.json({ updated });
    }),
  );

  router.get(
    '/:id',
    runRoute((req, res) => {
      const task = getTaskById(db, req.params.id);
      if (!task) {
        throw new HttpError(404, 'Task not found');
      }
      res.json(task);
    }),
  );

  router.post(
    '/',
    runRoute((req, res) => {
      const body = req.body ?? {};
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      if (!title) {
        throw new HttpError(400, 'Task title is required');
      }

      const description =
        typeof body.description === 'string' ? body.description : '';
      const status =
        body.status !== undefined
          ? assertEnum(body.status, TASK_STATUSES, 'status')
          : 'todo';
      const priority =
        body.priority !== undefined
          ? assertEnum(body.priority, TASK_PRIORITIES, 'priority')
          : 'medium';
      const quadrant =
        body.quadrant !== undefined
          ? assertEnum(body.quadrant, TASK_QUADRANTS, 'quadrant')
          : 'schedule';
      const recurrence =
        body.recurrence !== undefined
          ? assertEnum(body.recurrence, TASK_RECURRENCES, 'recurrence')
          : 'none';

      const parentTaskId =
        typeof body.parentTaskId === 'string' && body.parentTaskId.trim()
          ? body.parentTaskId.trim()
          : null;
      let projectId =
        typeof body.projectId === 'string' && body.projectId.trim()
          ? body.projectId.trim()
          : null;
      const milestoneId =
        typeof body.milestoneId === 'string' && body.milestoneId.trim()
          ? body.milestoneId.trim()
          : null;

      if (parentTaskId && body.projectId === undefined) {
        const parentRow = db
          .prepare('SELECT project_id FROM tasks WHERE id = ?')
          .get(parentTaskId) as { project_id: string | null } | undefined;
        if (!parentRow) {
          throw new HttpError(400, 'Referenced parent task does not exist');
        }
        projectId = parentRow.project_id ?? null;
      }

      validateTaskRelations(db, projectId, milestoneId, parentTaskId);

      const dueDate =
        typeof body.dueDate === 'string' && body.dueDate.trim()
          ? body.dueDate.trim()
          : null;
      const scheduledStart =
        typeof body.scheduledStart === 'string' && body.scheduledStart.trim()
          ? body.scheduledStart.trim()
          : null;
      const estimatedMinutes = parseNullableMinutes(body.estimatedMinutes);
      const actualMinutes =
        body.actualMinutes !== undefined && Number.isFinite(Number(body.actualMinutes))
          ? Math.max(0, Math.round(Number(body.actualMinutes)))
          : 0;
      const tags = normalizeStringArray(body.tags, []);

      const maxPosRow = parentTaskId
        ? (db
            .prepare(
              'SELECT COALESCE(MAX(position), -1) AS max_pos FROM tasks WHERE parent_task_id = ?',
            )
            .get(parentTaskId) as { max_pos: number })
        : (db
            .prepare(
              'SELECT COALESCE(MAX(position), -1) AS max_pos FROM tasks WHERE parent_task_id IS NULL',
            )
            .get() as { max_pos: number });

      const position =
        body.position !== undefined && Number.isFinite(Number(body.position))
          ? Math.round(Number(body.position))
          : maxPosRow.max_pos + 1;

      const now = nowIso();
      const completedAt =
        status === 'done'
          ? typeof body.completedAt === 'string' && body.completedAt
            ? body.completedAt
            : now
          : null;
      const id = newId();

      withTransaction(db, () => {
        db.prepare(
          `
          INSERT INTO tasks (
            id, title, description, status, priority, quadrant,
            project_id, milestone_id, parent_task_id,
            due_date, scheduled_start, estimated_minutes, actual_minutes,
            recurrence, tags, position, completed_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        ).run(
          id,
          title,
          description,
          status,
          priority,
          quadrant,
          projectId,
          milestoneId,
          parentTaskId,
          dueDate,
          scheduledStart,
          estimatedMinutes,
          actualMinutes,
          recurrence,
          JSON.stringify(tags),
          position,
          completedAt,
          now,
          now,
        );

        syncSearchIndex(db, 'task', id, title, description, tags);
      });

      const created = getTaskById(db, id);
      res.status(201).json(created);
    }),
  );

  router.patch(
    '/:id',
    runRoute((req, res) => {
      const existing = db
        .prepare('SELECT * FROM tasks WHERE id = ?')
        .get(req.params.id) as unknown as TaskRow | undefined;
      if (!existing) {
        throw new HttpError(404, 'Task not found');
      }

      const body = req.body ?? {};
      const title =
        body.title !== undefined
          ? String(body.title).trim()
          : existing.title;
      if (!title) {
        throw new HttpError(400, 'Task title cannot be empty');
      }

      const description =
        body.description !== undefined
          ? String(body.description)
          : existing.description;
      const nextStatus =
        body.status !== undefined
          ? assertEnum(body.status, TASK_STATUSES, 'status')
          : (existing.status as TaskStatus);
      const priority =
        body.priority !== undefined
          ? assertEnum(body.priority, TASK_PRIORITIES, 'priority')
          : (existing.priority as TaskPriority);
      const quadrant =
        body.quadrant !== undefined
          ? assertEnum(body.quadrant, TASK_QUADRANTS, 'quadrant')
          : (existing.quadrant as EisenhowerQuadrant);
      const nextRecurrence =
        body.recurrence !== undefined
          ? assertEnum(body.recurrence, TASK_RECURRENCES, 'recurrence')
          : (existing.recurrence as TaskRecurrence);

      const projectId =
        body.projectId !== undefined
          ? body.projectId
            ? String(body.projectId).trim()
            : null
          : existing.project_id;
      const milestoneId =
        body.milestoneId !== undefined
          ? body.milestoneId
            ? String(body.milestoneId).trim()
            : null
          : existing.milestone_id;
      const parentTaskId =
        body.parentTaskId !== undefined
          ? body.parentTaskId
            ? String(body.parentTaskId).trim()
            : null
          : existing.parent_task_id;

      validateTaskRelations(db, projectId, milestoneId, parentTaskId, existing.id);

      const dueDate =
        body.dueDate !== undefined
          ? body.dueDate
            ? String(body.dueDate).trim()
            : null
          : existing.due_date;
      const scheduledStart =
        body.scheduledStart !== undefined
          ? body.scheduledStart
            ? String(body.scheduledStart).trim()
            : null
          : existing.scheduled_start;
      const estimatedMinutes =
        body.estimatedMinutes !== undefined
          ? parseNullableMinutes(body.estimatedMinutes)
          : existing.estimated_minutes;
      const actualMinutes =
        body.actualMinutes !== undefined && Number.isFinite(Number(body.actualMinutes))
          ? Math.max(0, Math.round(Number(body.actualMinutes)))
          : existing.actual_minutes;
      const tags =
        body.tags !== undefined
          ? normalizeStringArray(body.tags)
          : parseJson<string[]>(existing.tags, []);
      const position =
        body.position !== undefined && Number.isFinite(Number(body.position))
          ? Math.round(Number(body.position))
          : existing.position;

      const now = nowIso();
      const transitionedToDone = existing.status !== 'done' && nextStatus === 'done';
      const transitionedOffDone = existing.status === 'done' && nextStatus !== 'done';

      let completedAt = existing.completed_at;
      if (transitionedToDone) {
        completedAt =
          typeof body.completedAt === 'string' && body.completedAt
            ? body.completedAt
            : now;
      } else if (transitionedOffDone) {
        completedAt = null;
      } else if (body.completedAt !== undefined) {
        completedAt = body.completedAt ? String(body.completedAt) : null;
      }

      withTransaction(db, () => {
        db.prepare(
          `
          UPDATE tasks
          SET title = ?, description = ?, status = ?, priority = ?, quadrant = ?,
              project_id = ?, milestone_id = ?, parent_task_id = ?,
              due_date = ?, scheduled_start = ?, estimated_minutes = ?, actual_minutes = ?,
              recurrence = ?, tags = ?, position = ?, completed_at = ?, updated_at = ?
          WHERE id = ?
        `,
        ).run(
          title,
          description,
          nextStatus,
          priority,
          quadrant,
          projectId,
          milestoneId,
          parentTaskId,
          dueDate,
          scheduledStart,
          estimatedMinutes,
          actualMinutes,
          nextRecurrence,
          JSON.stringify(tags),
          position,
          completedAt,
          now,
          existing.id,
        );

        syncSearchIndex(db, 'task', existing.id, title, description, tags);

        if (transitionedToDone && nextRecurrence !== 'none') {
          spawnNextRecurringTask(
            db,
            {
              title,
              description,
              priority,
              quadrant,
              projectId,
              milestoneId,
              parentTaskId,
              dueDate,
              scheduledStart,
              estimatedMinutes,
              recurrence: nextRecurrence,
              tags,
            },
            now,
          );
        }
      });

      const updated = getTaskById(db, existing.id);
      res.json(updated);
    }),
  );

  router.delete(
    '/:id',
    runRoute((req, res) => {
      const existing = db
        .prepare('SELECT id FROM tasks WHERE id = ?')
        .get(req.params.id) as { id: string } | undefined;
      if (!existing) {
        throw new HttpError(404, 'Task not found');
      }

      withTransaction(db, () => {
        const idsToRemove = collectDescendantTaskIds(db, existing.id);
        db.prepare('DELETE FROM tasks WHERE id = ?').run(existing.id);
        for (const taskId of idsToRemove) {
          removeSearchIndex(db, 'task', taskId);
        }
      });

      res.json({ deleted: true, id: existing.id });
    }),
  );

  return router;
}
