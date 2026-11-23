import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type {
  CalendarEvent,
  DiaryMood,
  EisenhowerQuadrant,
  Milestone,
  Task,
  TaskPriority,
  TaskRecurrence,
  TaskStatus,
  UnifiedCalendarData,
} from '../../shared/types';
import { HttpError } from '../app';
import {
  addDaysIso,
  newId,
  nowIso,
  parseJson,
  todayIso,
  toBool,
  toInt,
  withTransaction,
} from '../db';
import { removeSearchIndex, syncSearchIndex } from '../db/search';

interface CalendarEventDbRow {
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

interface TaskJoinedDbRow {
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

interface MilestoneJoinedDbRow {
  id: string;
  project_id: string;
  title: string;
  description: string;
  due_date: string | null;
  completed: number;
  completed_at: string | null;
  position: number;
  created_at: string;
  updated_at: string;
  project_title?: string | null;
  project_color?: string | null;
}

interface DiarySummaryDbRow {
  id: string;
  entry_date: string;
  title: string;
  mood: DiaryMood;
  energy: number;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function mapCalendarEvent(row: CalendarEventDbRow): CalendarEvent {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    eventDate: row.event_date,
    startTime: row.start_time,
    endTime: row.end_time,
    allDay: toBool(row.all_day),
    color: row.color,
    category: row.category,
    projectId: row.project_id,
    taskId: row.task_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTask(row: TaskJoinedDbRow): Task {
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

function mapMilestone(
  row: MilestoneJoinedDbRow,
): Milestone & { projectTitle?: string; projectColor?: string } {
  const milestone: Milestone & { projectTitle?: string; projectColor?: string } = {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    description: row.description,
    dueDate: row.due_date,
    completed: toBool(row.completed),
    completedAt: row.completed_at,
    position: row.position,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.project_title) milestone.projectTitle = row.project_title;
  if (row.project_color) milestone.projectColor = row.project_color;
  return milestone;
}

function assertOptionalRefs(
  db: DatabaseSync,
  projectId: string | null,
  taskId: string | null,
): void {
  if (projectId) {
    const p = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
    if (!p) throw new HttpError(400, 'Referenced project does not exist');
  }
  if (taskId) {
    const t = db.prepare('SELECT id FROM tasks WHERE id = ?').get(taskId);
    if (!t) throw new HttpError(400, 'Referenced task does not exist');
  }
}

function syncEventFts(db: DatabaseSync, event: CalendarEvent): void {
  syncSearchIndex(
    db,
    'event',
    event.id,
    event.title,
    `${event.eventDate} ${event.category} ${event.description}`,
    [event.category],
  );
}

export function createCalendarRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get('/unified', (req, res) => {
    const today = todayIso();
    const start =
      typeof req.query.start === 'string' && req.query.start.trim()
        ? req.query.start.trim()
        : addDaysIso(today, -31);
    const end =
      typeof req.query.end === 'string' && req.query.end.trim()
        ? req.query.end.trim()
        : addDaysIso(today, 31);

    const eventsRows = db
      .prepare(
        `
        SELECT * FROM calendar_events
        WHERE event_date >= ? AND event_date <= ?
        ORDER BY event_date ASC, all_day DESC, start_time ASC, created_at ASC
      `,
      )
      .all(start, end) as unknown as CalendarEventDbRow[];

    const tasksRows = db
      .prepare(
        `
        SELECT t.*, p.title AS project_title, p.color AS project_color
        FROM tasks t
        LEFT JOIN projects p ON t.project_id = p.id
        WHERE t.due_date IS NOT NULL
          AND t.due_date >= ?
          AND t.due_date <= ?
        ORDER BY t.due_date ASC, t.position ASC
      `,
      )
      .all(start, end) as unknown as TaskJoinedDbRow[];

    const milestoneRows = db
      .prepare(
        `
        SELECT m.*, p.title AS project_title, p.color AS project_color
        FROM milestones m
        JOIN projects p ON m.project_id = p.id
        WHERE m.due_date IS NOT NULL
          AND m.due_date >= ?
          AND m.due_date <= ?
        ORDER BY m.due_date ASC, m.position ASC
      `,
      )
      .all(start, end) as unknown as MilestoneJoinedDbRow[];

    const diaryRows = db
      .prepare(
        `
        SELECT id, entry_date, title, mood, energy
        FROM diary_entries
        WHERE entry_date >= ? AND entry_date <= ?
        ORDER BY entry_date ASC
      `,
      )
      .all(start, end) as unknown as DiarySummaryDbRow[];

    const payload: UnifiedCalendarData = {
      events: eventsRows.map(mapCalendarEvent),
      tasks: tasksRows.map(mapTask),
      milestones: milestoneRows.map(mapMilestone),
      diaryEntries: diaryRows.map((d) => ({
        id: d.id,
        entryDate: d.entry_date,
        title: d.title,
        mood: d.mood,
        energy: d.energy,
      })),
    };

    res.json(payload);
  });

  router.post('/events', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) {
      throw new HttpError(400, 'Event title is required');
    }

    const eventDate =
      typeof body.eventDate === 'string' ? body.eventDate.trim() : '';
    if (!ISO_DATE_RE.test(eventDate)) {
      throw new HttpError(400, 'Valid eventDate (YYYY-MM-DD) is required');
    }

    const description =
      typeof body.description === 'string' ? body.description.trim() : '';
    const startTime =
      typeof body.startTime === 'string' && body.startTime.trim()
        ? body.startTime.trim()
        : null;
    const endTime =
      typeof body.endTime === 'string' && body.endTime.trim()
        ? body.endTime.trim()
        : null;
    const allDay = toBool(body.allDay);
    const color =
      typeof body.color === 'string' && body.color.trim()
        ? body.color.trim()
        : '#2D5DA8';
    const category =
      typeof body.category === 'string' && body.category.trim()
        ? body.category.trim()
        : 'Focus';
    const projectId =
      typeof body.projectId === 'string' && body.projectId.trim()
        ? body.projectId.trim()
        : null;
    const taskId =
      typeof body.taskId === 'string' && body.taskId.trim()
        ? body.taskId.trim()
        : null;
    assertOptionalRefs(db, projectId, taskId);

    const id = newId();
    const now = nowIso();
    const created: CalendarEvent = {
      id,
      title,
      description,
      eventDate,
      startTime,
      endTime,
      allDay,
      color,
      category,
      projectId,
      taskId,
      createdAt: now,
      updatedAt: now,
    };

    withTransaction(db, () => {
      db.prepare(
        `
        INSERT INTO calendar_events (
          id, title, description, event_date, start_time, end_time, all_day,
          color, category, project_id, task_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      ).run(
        id,
        title,
        description,
        eventDate,
        startTime,
        endTime,
        toInt(allDay),
        color,
        category,
        projectId,
        taskId,
        now,
        now,
      );
      syncEventFts(db, created);
    });

    res.status(201).json(created);
  });

  router.patch('/events/:id', (req, res) => {
    const row = db
      .prepare('SELECT * FROM calendar_events WHERE id = ?')
      .get(req.params.id) as CalendarEventDbRow | undefined;
    if (!row) {
      throw new HttpError(404, 'Calendar event not found');
    }
    const existing = mapCalendarEvent(row);
    const body = (req.body ?? {}) as Record<string, unknown>;

    const title = body.title !== undefined ? String(body.title).trim() : existing.title;
    if (!title) {
      throw new HttpError(400, 'Event title cannot be empty');
    }

    const eventDate =
      body.eventDate !== undefined ? String(body.eventDate).trim() : existing.eventDate;
    if (!ISO_DATE_RE.test(eventDate)) {
      throw new HttpError(400, 'Valid eventDate (YYYY-MM-DD) is required');
    }

    const description =
      body.description !== undefined ? String(body.description) : existing.description;
    const startTime =
      body.startTime !== undefined
        ? typeof body.startTime === 'string' && body.startTime.trim()
          ? body.startTime.trim()
          : null
        : existing.startTime;
    const endTime =
      body.endTime !== undefined
        ? typeof body.endTime === 'string' && body.endTime.trim()
          ? body.endTime.trim()
          : null
        : existing.endTime;
    const allDay = body.allDay !== undefined ? toBool(body.allDay) : existing.allDay;
    const color =
      body.color !== undefined && String(body.color).trim()
        ? String(body.color).trim()
        : existing.color;
    const category =
      body.category !== undefined && String(body.category).trim()
        ? String(body.category).trim()
        : existing.category;
    const projectId =
      body.projectId !== undefined
        ? typeof body.projectId === 'string' && body.projectId.trim()
          ? body.projectId.trim()
          : null
        : existing.projectId;
    const taskId =
      body.taskId !== undefined
        ? typeof body.taskId === 'string' && body.taskId.trim()
          ? body.taskId.trim()
          : null
        : existing.taskId;
    assertOptionalRefs(db, projectId, taskId);

    const now = nowIso();
    const updated: CalendarEvent = {
      ...existing,
      title,
      description,
      eventDate,
      startTime,
      endTime,
      allDay,
      color,
      category,
      projectId,
      taskId,
      updatedAt: now,
    };

    withTransaction(db, () => {
      db.prepare(
        `
        UPDATE calendar_events
        SET title = ?, description = ?, event_date = ?, start_time = ?, end_time = ?,
            all_day = ?, color = ?, category = ?, project_id = ?, task_id = ?, updated_at = ?
        WHERE id = ?
      `,
      ).run(
        updated.title,
        updated.description,
        updated.eventDate,
        updated.startTime,
        updated.endTime,
        toInt(updated.allDay),
        updated.color,
        updated.category,
        updated.projectId,
        updated.taskId,
        now,
        existing.id,
      );
      syncEventFts(db, updated);
    });

    res.json(updated);
  });

  router.delete('/events/:id', (req, res) => {
    const existing = db
      .prepare('SELECT id FROM calendar_events WHERE id = ?')
      .get(req.params.id) as { id: string } | undefined;
    if (!existing) {
      throw new HttpError(404, 'Calendar event not found');
    }

    withTransaction(db, () => {
      db.prepare('DELETE FROM calendar_events WHERE id = ?').run(existing.id);
      removeSearchIndex(db, 'event', existing.id);
    });

    res.json({ deleted: true, id: existing.id });
  });

  return router;
}
