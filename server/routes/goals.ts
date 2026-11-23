import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { Goal, GoalStatus, KeyResult } from '../../shared/types';
import { HttpError } from '../app';
import { newId, nowIso, parseJson, withTransaction } from '../db';
import { removeSearchIndex, syncSearchIndex } from '../db/search';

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

const VALID_GOAL_STATUSES = new Set<GoalStatus>(['active', 'completed', 'archived']);

function mapGoal(row: GoalDbRow): Goal {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    timeframe: row.timeframe,
    progress: row.progress,
    status: VALID_GOAL_STATUSES.has(row.status) ? row.status : 'active',
    projectId: row.project_id,
    keyResults: parseJson<KeyResult[]>(row.key_results, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeKeyResults(raw: unknown): KeyResult[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((kr) => {
      const target = Number(kr.target);
      const current = Number(kr.current);
      return {
        id: typeof kr.id === 'string' && kr.id.trim() ? kr.id.trim() : newId(),
        title: String(kr.title ?? '').trim() || 'Key Result',
        current: Number.isFinite(current) ? Math.max(0, current) : 0,
        target: Number.isFinite(target) && target > 0 ? target : 1,
        unit: typeof kr.unit === 'string' ? kr.unit.trim() : '',
      };
    });
}

function computeProgressFromKeyResults(keyResults: KeyResult[]): number {
  if (keyResults.length === 0) return 0;
  const sum = keyResults.reduce((acc, kr) => {
    const ratio =
      kr.target > 0 ? Math.max(0, Math.min(1, kr.current / kr.target)) : kr.current > 0 ? 1 : 0;
    return acc + ratio;
  }, 0);
  return Math.max(0, Math.min(100, Math.round((sum / keyResults.length) * 100)));
}

function clampProgress(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function assertProjectExists(db: DatabaseSync, projectId: string | null): void {
  if (!projectId) return;
  const row = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
  if (!row) {
    throw new HttpError(400, 'Referenced project does not exist');
  }
}

function syncGoalFts(db: DatabaseSync, goal: Goal): void {
  const krText = goal.keyResults
    .map((kr) => kr.title || '')
    .filter(Boolean)
    .join(' ');
  syncSearchIndex(
    db,
    'goal',
    goal.id,
    goal.title,
    `${goal.timeframe} ${goal.description} ${krText}`,
    [goal.timeframe, goal.status].filter(Boolean),
  );
}

export function createGoalsRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    if (status && status !== 'all') {
      clauses.push('status = ?');
      params.push(status);
    }

    const timeframe =
      typeof req.query.timeframe === 'string' ? req.query.timeframe.trim() : '';
    if (timeframe && timeframe !== 'all') {
      clauses.push('timeframe = ?');
      params.push(timeframe);
    }

    const projectId =
      typeof req.query.projectId === 'string' ? req.query.projectId.trim() : '';
    if (projectId) {
      clauses.push('project_id = ?');
      params.push(projectId);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `
        SELECT * FROM goals
        ${whereSql}
        ORDER BY created_at DESC
      `,
      )
      .all(...params) as unknown as GoalDbRow[];

    res.json(rows.map(mapGoal));
  });

  router.post('/', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) {
      throw new HttpError(400, 'Goal title is required');
    }

    const description =
      typeof body.description === 'string' ? body.description.trim() : '';
    const timeframe =
      typeof body.timeframe === 'string' ? body.timeframe.trim() : '';
    const status =
      typeof body.status === 'string' && VALID_GOAL_STATUSES.has(body.status as GoalStatus)
        ? (body.status as GoalStatus)
        : 'active';
    const projectId =
      typeof body.projectId === 'string' && body.projectId.trim()
        ? body.projectId.trim()
        : null;
    assertProjectExists(db, projectId);

    const keyResults = normalizeKeyResults(body.keyResults);
    const hasExplicitProgress =
      typeof body.progress === 'number' && Number.isFinite(body.progress);
    const progress = hasExplicitProgress
      ? clampProgress(body.progress as number)
      : computeProgressFromKeyResults(keyResults);

    const id = newId();
    const now = nowIso();

    const created: Goal = {
      id,
      title,
      description,
      timeframe,
      progress,
      status,
      projectId,
      keyResults,
      createdAt: now,
      updatedAt: now,
    };

    withTransaction(db, () => {
      db.prepare(
        `
        INSERT INTO goals (
          id, title, description, timeframe, progress, status,
          project_id, key_results, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      ).run(
        id,
        title,
        description,
        timeframe,
        progress,
        status,
        projectId,
        JSON.stringify(keyResults),
        now,
        now,
      );
      syncGoalFts(db, created);
    });

    res.status(201).json(created);
  });

  router.patch('/:id', (req, res) => {
    const row = db
      .prepare('SELECT * FROM goals WHERE id = ?')
      .get(req.params.id) as GoalDbRow | undefined;
    if (!row) {
      throw new HttpError(404, 'Goal not found');
    }

    const existing = mapGoal(row);
    const body = (req.body ?? {}) as Record<string, unknown>;

    const title = body.title !== undefined ? String(body.title).trim() : existing.title;
    if (!title) {
      throw new HttpError(400, 'Goal title cannot be empty');
    }

    const description =
      body.description !== undefined ? String(body.description) : existing.description;
    const timeframe =
      body.timeframe !== undefined ? String(body.timeframe).trim() : existing.timeframe;
    const status =
      body.status !== undefined
        ? (String(body.status).trim() as GoalStatus)
        : existing.status;
    if (!VALID_GOAL_STATUSES.has(status)) {
      throw new HttpError(400, 'Invalid goal status');
    }

    const projectId =
      body.projectId !== undefined
        ? typeof body.projectId === 'string' && body.projectId.trim()
          ? body.projectId.trim()
          : null
        : existing.projectId;
    assertProjectExists(db, projectId);

    const hasKeyResults = body.keyResults !== undefined;
    const keyResults = hasKeyResults
      ? normalizeKeyResults(body.keyResults)
      : existing.keyResults;

    const hasExplicitProgress =
      typeof body.progress === 'number' && Number.isFinite(body.progress);

    let progress = existing.progress;
    if (hasExplicitProgress) {
      progress = clampProgress(body.progress as number);
    } else if (hasKeyResults) {
      progress = computeProgressFromKeyResults(keyResults);
    }

    const now = nowIso();
    const updated: Goal = {
      ...existing,
      title,
      description,
      timeframe,
      progress,
      status,
      projectId,
      keyResults,
      updatedAt: now,
    };

    withTransaction(db, () => {
      db.prepare(
        `
        UPDATE goals
        SET title = ?, description = ?, timeframe = ?, progress = ?, status = ?,
            project_id = ?, key_results = ?, updated_at = ?
        WHERE id = ?
      `,
      ).run(
        updated.title,
        updated.description,
        updated.timeframe,
        updated.progress,
        updated.status,
        updated.projectId,
        JSON.stringify(updated.keyResults),
        now,
        existing.id,
      );
      syncGoalFts(db, updated);
    });

    res.json(updated);
  });

  router.delete('/:id', (req, res) => {
    const existing = db
      .prepare('SELECT id FROM goals WHERE id = ?')
      .get(req.params.id) as { id: string } | undefined;
    if (!existing) {
      throw new HttpError(404, 'Goal not found');
    }

    withTransaction(db, () => {
      db.prepare('DELETE FROM goals WHERE id = ?').run(existing.id);
      removeSearchIndex(db, 'goal', existing.id);
    });

    res.json({ deleted: true, id: existing.id });
  });

  return router;
}
