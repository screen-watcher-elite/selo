import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type {
  Bookmark,
  Milestone,
  Note,
  Project,
  ProjectDetail,
  ProjectStatus,
  VaultFile,
} from '../../shared/types';
import { newId, nowIso, parseJson, toBool, toInt, withTransaction } from '../db';
import { removeSearchIndex, syncSearchIndex } from '../db/search';
import { HttpError } from '../app';
import {
  assertEnum,
  escapeLike,
  hydrateTaskSubtasks,
  mapTaskRow,
  runRoute,
  type TaskRow,
} from './tasks';

const PROJECT_STATUSES: ReadonlySet<ProjectStatus> = new Set([
  'active',
  'on_hold',
  'completed',
  'archived',
]);

interface ProjectRow {
  id: string;
  title: string;
  description: string;
  status: string;
  color: string;
  icon: string;
  area: string;
  target_date: string | null;
  progress: number;
  is_pinned: number;
  position: number;
  created_at: string;
  updated_at: string;
  task_count?: number;
  completed_task_count?: number;
  milestone_count?: number;
  completed_milestone_count?: number;
}

export interface MilestoneRow {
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
  project_title?: string;
  project_color?: string;
}

const PROJECT_SELECT_WITH_COUNTS = `
  SELECT p.*,
    (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.parent_task_id IS NULL) AS task_count,
    (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.parent_task_id IS NULL AND t.status = 'done') AS completed_task_count,
    (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id) AS milestone_count,
    (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id AND m.completed = 1) AS completed_milestone_count
  FROM projects p
`;

export function mapProjectRow(row: ProjectRow): Project {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status as ProjectStatus,
    color: row.color,
    icon: row.icon,
    area: row.area,
    targetDate: row.target_date ?? null,
    progress: Number(row.progress ?? 0),
    isPinned: toBool(row.is_pinned),
    position: Number(row.position ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    taskCount: Number(row.task_count ?? 0),
    completedTaskCount: Number(row.completed_task_count ?? 0),
    milestoneCount: Number(row.milestone_count ?? 0),
    completedMilestoneCount: Number(row.completed_milestone_count ?? 0),
  };
}

export function mapMilestoneRow(
  row: MilestoneRow,
): Milestone & { projectTitle?: string; projectColor?: string } {
  const milestone: Milestone & { projectTitle?: string; projectColor?: string } = {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    description: row.description,
    dueDate: row.due_date ?? null,
    completed: toBool(row.completed),
    completedAt: row.completed_at ?? null,
    position: Number(row.position ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.project_title) {
    milestone.projectTitle = row.project_title;
  }
  if (row.project_color) {
    milestone.projectColor = row.project_color;
  }
  return milestone;
}

export function listProjectsWithCounts(
  db: DatabaseSync,
  options: { status?: string; search?: string } = {},
): Project[] {
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (options.status && options.status !== 'all') {
    const validStatus = assertEnum(options.status, PROJECT_STATUSES, 'status');
    clauses.push('p.status = ?');
    params.push(validStatus);
  }

  if (options.search && options.search.trim()) {
    const pattern = `%${escapeLike(options.search.trim())}%`;
    clauses.push(
      "(p.title LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\' OR p.area LIKE ? ESCAPE '\\')",
    );
    params.push(pattern, pattern, pattern);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `
      ${PROJECT_SELECT_WITH_COUNTS}
      ${whereSql}
      ORDER BY p.is_pinned DESC, p.position ASC, p.created_at DESC
    `,
    )
    .all(...params) as unknown as ProjectRow[];

  return rows.map(mapProjectRow);
}

function getProjectWithCounts(db: DatabaseSync, id: string): Project | null {
  const row = db
    .prepare(`${PROJECT_SELECT_WITH_COUNTS} WHERE p.id = ?`)
    .get(id) as unknown as ProjectRow | undefined;
  return row ? mapProjectRow(row) : null;
}

function clampProgress(value: unknown, fallback: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) {
    throw new HttpError(400, 'progress must be a valid number');
  }
  return Math.max(0, Math.min(100, Math.round(n)));
}

function recomputeProjectProgressFromMilestones(
  db: DatabaseSync,
  projectId: string,
  now: string,
): void {
  const stats = db
    .prepare(
      `
      SELECT
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END), 0) AS done
      FROM milestones
      WHERE project_id = ?
    `,
    )
    .get(projectId) as { total: number; done: number };

  if (stats.total > 0) {
    const progress = Math.round((stats.done / stats.total) * 100);
    db.prepare('UPDATE projects SET progress = ?, updated_at = ? WHERE id = ?').run(
      progress,
      now,
      projectId,
    );
  }
}

/**
 * Express router factory for `/api/projects`.
 */
export function createProjectsRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get(
    '/',
    runRoute((req, res) => {
      const { status, search } = req.query as {
        status?: string;
        search?: string;
      };
      res.json(listProjectsWithCounts(db, { status, search }));
    }),
  );

  router.post(
    '/',
    runRoute((req, res) => {
      const body = req.body ?? {};
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      if (!title) {
        throw new HttpError(400, 'Project title is required');
      }

      const description =
        typeof body.description === 'string' ? body.description : '';
      const status =
        body.status !== undefined
          ? assertEnum(body.status, PROJECT_STATUSES, 'status')
          : 'active';
      const color =
        typeof body.color === 'string' && body.color.trim()
          ? body.color.trim()
          : '#3B6E52';
      const icon =
        typeof body.icon === 'string' && body.icon.trim()
          ? body.icon.trim()
          : 'folder';
      const area =
        typeof body.area === 'string' && body.area.trim()
          ? body.area.trim()
          : 'Personal';
      const targetDate =
        typeof body.targetDate === 'string' && body.targetDate.trim()
          ? body.targetDate.trim()
          : null;
      const progress = clampProgress(body.progress, 0);
      const isPinned = Boolean(body.isPinned);

      const maxPos = db
        .prepare('SELECT COALESCE(MAX(position), -1) AS max_pos FROM projects')
        .get() as { max_pos: number };
      const position =
        body.position !== undefined && Number.isFinite(Number(body.position))
          ? Math.round(Number(body.position))
          : maxPos.max_pos + 1;

      const id = newId();
      const now = nowIso();

      withTransaction(db, () => {
        db.prepare(
          `
          INSERT INTO projects (
            id, title, description, status, color, icon, area,
            target_date, progress, is_pinned, position, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        ).run(
          id,
          title,
          description,
          status,
          color,
          icon,
          area,
          targetDate,
          progress,
          toInt(isPinned),
          position,
          now,
          now,
        );

        syncSearchIndex(db, 'project', id, title, `${area} ${description}`, [
          area,
          status,
        ]);
      });

      res.status(201).json(getProjectWithCounts(db, id));
    }),
  );

  router.get(
    '/:id',
    runRoute((req, res) => {
      const project = getProjectWithCounts(db, req.params.id);
      if (!project) {
        throw new HttpError(404, 'Project not found');
      }

      const milestoneRows = db
        .prepare(
          'SELECT * FROM milestones WHERE project_id = ? ORDER BY position ASC, created_at ASC',
        )
        .all(project.id) as unknown as MilestoneRow[];
      const milestones: Milestone[] = milestoneRows.map((row) => ({
        id: row.id,
        projectId: row.project_id,
        title: row.title,
        description: row.description,
        dueDate: row.due_date ?? null,
        completed: toBool(row.completed),
        completedAt: row.completed_at ?? null,
        position: Number(row.position ?? 0),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));

      const taskRows = db
        .prepare(
          `
          SELECT t.*, p.title AS project_title, p.color AS project_color
          FROM tasks t
          LEFT JOIN projects p ON t.project_id = p.id
          WHERE t.project_id = ? AND t.parent_task_id IS NULL
          ORDER BY t.position ASC, t.created_at DESC
        `,
        )
        .all(project.id) as unknown as TaskRow[];
      const tasks = hydrateTaskSubtasks(db, taskRows.map(mapTaskRow));

      const noteRows = db
        .prepare(
          `
          SELECT n.*, p.title AS project_title, p.color AS project_color
          FROM notes n
          LEFT JOIN projects p ON n.project_id = p.id
          WHERE n.project_id = ? AND n.is_template = 0
          ORDER BY n.is_pinned DESC, n.updated_at DESC
        `,
        )
        .all(project.id) as Array<{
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
        project_title: string | null;
        project_color: string | null;
      }>;
      const notes: Note[] = noteRows.map((r) => ({
        id: r.id,
        title: r.title,
        content: r.content,
        folder: r.folder,
        projectId: r.project_id ?? null,
        tags: parseJson<string[]>(r.tags, []),
        isPinned: toBool(r.is_pinned),
        isTemplate: toBool(r.is_template),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        ...(r.project_title ? { projectTitle: r.project_title } : {}),
        ...(r.project_color ? { projectColor: r.project_color } : {}),
      }));

      const bookmarkRows = db
        .prepare(
          `
          SELECT * FROM bookmarks
          WHERE project_id = ?
          ORDER BY is_pinned DESC, created_at DESC
        `,
        )
        .all(project.id) as Array<{
        id: string;
        title: string;
        url: string;
        description: string;
        category: string;
        tags: string;
        project_id: string | null;
        is_pinned: number;
        is_read: number;
        created_at: string;
        updated_at: string;
      }>;
      const bookmarks: Bookmark[] = bookmarkRows.map((b) => ({
        id: b.id,
        title: b.title,
        url: b.url,
        description: b.description,
        category: b.category,
        tags: parseJson<string[]>(b.tags, []),
        projectId: b.project_id ?? null,
        isPinned: toBool(b.is_pinned),
        isRead: toBool(b.is_read),
        createdAt: b.created_at,
        updatedAt: b.updated_at,
      }));

      const fileRows = db
        .prepare('SELECT * FROM files WHERE project_id = ? ORDER BY created_at DESC')
        .all(project.id) as Array<{
        id: string;
        original_name: string;
        stored_name: string;
        mime_type: string;
        size_bytes: number;
        category: string;
        description: string;
        tags: string;
        project_id: string | null;
        created_at: string;
      }>;
      const files: VaultFile[] = fileRows.map((f) => ({
        id: f.id,
        originalName: f.original_name,
        storedName: f.stored_name,
        mimeType: f.mime_type,
        sizeBytes: Number(f.size_bytes ?? 0),
        category: f.category,
        description: f.description,
        tags: parseJson<string[]>(f.tags, []),
        projectId: f.project_id ?? null,
        createdAt: f.created_at,
      }));

      const focusRow = db
        .prepare(
          'SELECT COALESCE(SUM(duration_minutes), 0) AS total FROM focus_sessions WHERE project_id = ?',
        )
        .get(project.id) as { total: number };

      const totalTasks = tasks.length;
      const completedTasks = tasks.filter((t) => t.status === 'done').length;
      const totalMilestones = milestones.length;
      const completedMilestones = milestones.filter((m) => m.completed).length;

      const detail: ProjectDetail = {
        project,
        milestones,
        tasks,
        notes,
        bookmarks,
        files,
        stats: {
          totalTasks,
          completedTasks,
          totalMilestones,
          completedMilestones,
          focusMinutes: Number(focusRow.total ?? 0),
          completionRate:
            totalTasks > 0
              ? Math.round((completedTasks / totalTasks) * 100)
              : 0,
        },
      };

      res.json(detail);
    }),
  );

  router.patch(
    '/:id',
    runRoute((req, res) => {
      const existing = db
        .prepare('SELECT * FROM projects WHERE id = ?')
        .get(req.params.id) as unknown as ProjectRow | undefined;
      if (!existing) {
        throw new HttpError(404, 'Project not found');
      }

      const body = req.body ?? {};
      const title =
        body.title !== undefined ? String(body.title).trim() : existing.title;
      if (!title) {
        throw new HttpError(400, 'Project title cannot be empty');
      }

      const description =
        body.description !== undefined
          ? String(body.description)
          : existing.description;
      const status =
        body.status !== undefined
          ? assertEnum(body.status, PROJECT_STATUSES, 'status')
          : (existing.status as ProjectStatus);
      const color =
        body.color !== undefined && String(body.color).trim()
          ? String(body.color).trim()
          : existing.color;
      const icon =
        body.icon !== undefined && String(body.icon).trim()
          ? String(body.icon).trim()
          : existing.icon;
      const area =
        body.area !== undefined ? String(body.area).trim() || 'Personal' : existing.area;
      const targetDate =
        body.targetDate !== undefined
          ? body.targetDate
            ? String(body.targetDate).trim()
            : null
          : existing.target_date;
      const progress = clampProgress(body.progress, existing.progress);
      const isPinned =
        body.isPinned !== undefined
          ? Boolean(body.isPinned)
          : toBool(existing.is_pinned);
      const position =
        body.position !== undefined && Number.isFinite(Number(body.position))
          ? Math.round(Number(body.position))
          : existing.position;

      const now = nowIso();

      withTransaction(db, () => {
        db.prepare(
          `
          UPDATE projects
          SET title = ?, description = ?, status = ?, color = ?, icon = ?, area = ?,
              target_date = ?, progress = ?, is_pinned = ?, position = ?, updated_at = ?
          WHERE id = ?
        `,
        ).run(
          title,
          description,
          status,
          color,
          icon,
          area,
          targetDate,
          progress,
          toInt(isPinned),
          position,
          now,
          existing.id,
        );

        syncSearchIndex(db, 'project', existing.id, title, `${area} ${description}`, [
          area,
          status,
        ]);
      });

      res.json(getProjectWithCounts(db, existing.id));
    }),
  );

  router.delete(
    '/:id',
    runRoute((req, res) => {
      const existing = db
        .prepare('SELECT id FROM projects WHERE id = ?')
        .get(req.params.id) as { id: string } | undefined;
      if (!existing) {
        throw new HttpError(404, 'Project not found');
      }

      withTransaction(db, () => {
        db.prepare('DELETE FROM projects WHERE id = ?').run(existing.id);
        removeSearchIndex(db, 'project', existing.id);
      });

      res.json({ deleted: true, id: existing.id });
    }),
  );

  // -------------------------------------------------------------------------
  // Milestones CRUD
  // -------------------------------------------------------------------------

  router.post(
    '/:id/milestones',
    runRoute((req, res) => {
      const project = db
        .prepare('SELECT id FROM projects WHERE id = ?')
        .get(req.params.id) as { id: string } | undefined;
      if (!project) {
        throw new HttpError(404, 'Project not found');
      }

      const body = req.body ?? {};
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      if (!title) {
        throw new HttpError(400, 'Milestone title is required');
      }

      const description =
        typeof body.description === 'string' ? body.description : '';
      const dueDate =
        typeof body.dueDate === 'string' && body.dueDate.trim()
          ? body.dueDate.trim()
          : null;
      const completed = Boolean(body.completed);
      const now = nowIso();
      const completedAt = completed
        ? typeof body.completedAt === 'string' && body.completedAt
          ? body.completedAt
          : now
        : null;

      const maxPos = db
        .prepare(
          'SELECT COALESCE(MAX(position), -1) AS max_pos FROM milestones WHERE project_id = ?',
        )
        .get(project.id) as { max_pos: number };
      const position =
        body.position !== undefined && Number.isFinite(Number(body.position))
          ? Math.round(Number(body.position))
          : maxPos.max_pos + 1;

      const id = newId();

      withTransaction(db, () => {
        db.prepare(
          `
          INSERT INTO milestones (
            id, project_id, title, description, due_date,
            completed, completed_at, position, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        ).run(
          id,
          project.id,
          title,
          description,
          dueDate,
          toInt(completed),
          completedAt,
          position,
          now,
          now,
        );
        recomputeProjectProgressFromMilestones(db, project.id, now);
      });

      const created = db
        .prepare('SELECT * FROM milestones WHERE id = ?')
        .get(id) as unknown as MilestoneRow;
      res.status(201).json(mapMilestoneRow(created));
    }),
  );

  router.patch(
    '/:id/milestones/:milestoneId',
    runRoute((req, res) => {
      const existing = db
        .prepare('SELECT * FROM milestones WHERE id = ? AND project_id = ?')
        .get(req.params.milestoneId, req.params.id) as unknown as
        | MilestoneRow
        | undefined;
      if (!existing) {
        throw new HttpError(404, 'Milestone not found');
      }

      const body = req.body ?? {};
      const title =
        body.title !== undefined ? String(body.title).trim() : existing.title;
      if (!title) {
        throw new HttpError(400, 'Milestone title cannot be empty');
      }

      const description =
        body.description !== undefined
          ? String(body.description)
          : existing.description;
      const dueDate =
        body.dueDate !== undefined
          ? body.dueDate
            ? String(body.dueDate).trim()
            : null
          : existing.due_date;
      const wasCompleted = toBool(existing.completed);
      const completed =
        body.completed !== undefined ? Boolean(body.completed) : wasCompleted;
      const position =
        body.position !== undefined && Number.isFinite(Number(body.position))
          ? Math.round(Number(body.position))
          : existing.position;

      const now = nowIso();
      let completedAt = existing.completed_at;
      if (!wasCompleted && completed) {
        completedAt =
          typeof body.completedAt === 'string' && body.completedAt
            ? body.completedAt
            : now;
      } else if (wasCompleted && !completed) {
        completedAt = null;
      }

      withTransaction(db, () => {
        db.prepare(
          `
          UPDATE milestones
          SET title = ?, description = ?, due_date = ?, completed = ?, completed_at = ?,
              position = ?, updated_at = ?
          WHERE id = ? AND project_id = ?
        `,
        ).run(
          title,
          description,
          dueDate,
          toInt(completed),
          completedAt,
          position,
          now,
          existing.id,
          existing.project_id,
        );
        recomputeProjectProgressFromMilestones(db, existing.project_id, now);
      });

      const updated = db
        .prepare('SELECT * FROM milestones WHERE id = ?')
        .get(existing.id) as unknown as MilestoneRow;
      res.json(mapMilestoneRow(updated));
    }),
  );

  router.delete(
    '/:id/milestones/:milestoneId',
    runRoute((req, res) => {
      const existing = db
        .prepare('SELECT id, project_id FROM milestones WHERE id = ? AND project_id = ?')
        .get(req.params.milestoneId, req.params.id) as
        | { id: string; project_id: string }
        | undefined;
      if (!existing) {
        throw new HttpError(404, 'Milestone not found');
      }

      const now = nowIso();
      withTransaction(db, () => {
        db.prepare('DELETE FROM milestones WHERE id = ?').run(existing.id);
        recomputeProjectProgressFromMilestones(db, existing.project_id, now);
      });

      res.json({ deleted: true, id: existing.id });
    }),
  );

  return router;
}
