import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { Note, NoteBacklink, NoteGraphData } from '../../shared/types';
import { newId, nowIso, parseJson, toBool, toInt, withTransaction } from '../db';
import { removeSearchIndex, syncSearchIndex } from '../db/search';
import { HttpError } from '../app';
import { escapeLike, normalizeStringArray, runRoute } from './tasks';

export interface NoteRow {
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

export function mapNoteRow(row: NoteRow): Note {
  const note: Note = {
    id: row.id,
    title: row.title,
    content: row.content,
    folder: row.folder,
    projectId: row.project_id ?? null,
    tags: parseJson<string[]>(row.tags, []),
    isPinned: toBool(row.is_pinned),
    isTemplate: toBool(row.is_template),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.project_title) {
    note.projectTitle = row.project_title;
  }
  if (row.project_color) {
    note.projectColor = row.project_color;
  }
  return note;
}

function extractWikiLinkTargets(content: string): Set<string> {
  const targets = new Set<string>();
  const regex = /\[\[([^\]\n]+?)\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    const targetTitle = match[1].split('|')[0].trim().toLowerCase();
    if (targetTitle) {
      targets.add(targetTitle);
    }
  }
  return targets;
}

/**
 * Rebuilds outgoing `note_links` from `sourceId` based on `[[Note Title]]` patterns
 * and incoming `note_links` pointing to `sourceId` when `title` is created or updated.
 */
function syncNoteWikiLinks(
  db: DatabaseSync,
  noteId: string,
  title: string,
  content: string,
  isTemplate: boolean,
): void {
  db.prepare('DELETE FROM note_links WHERE source_note_id = ?').run(noteId);
  db.prepare('DELETE FROM note_links WHERE target_note_id = ?').run(noteId);

  if (isTemplate) return;

  const otherNotes = db
    .prepare('SELECT id, title, content FROM notes WHERE is_template = 0 AND id != ?')
    .all(noteId) as Array<{ id: string; title: string; content: string }>;

  const insertStmt = db.prepare(
    'INSERT OR IGNORE INTO note_links (source_note_id, target_note_id) VALUES (?, ?)',
  );

  // Outgoing links from this note's content
  const outgoingTargets = extractWikiLinkTargets(content);
  if (outgoingTargets.size > 0) {
    for (const other of otherNotes) {
      if (outgoingTargets.has(other.title.trim().toLowerCase())) {
        insertStmt.run(noteId, other.id);
      }
    }
  }

  // Incoming links from other notes whose content references this note's title
  const normalizedSelfTitle = title.trim().toLowerCase();
  if (normalizedSelfTitle) {
    for (const other of otherNotes) {
      const otherTargets = extractWikiLinkTargets(other.content);
      if (otherTargets.has(normalizedSelfTitle)) {
        insertStmt.run(other.id, noteId);
      }
    }
  }
}

function getNoteDetail(db: DatabaseSync, id: string): Note | null {
  const row = db
    .prepare(
      `
      SELECT n.*, p.title AS project_title, p.color AS project_color
      FROM notes n
      LEFT JOIN projects p ON n.project_id = p.id
      WHERE n.id = ?
    `,
    )
    .get(id) as unknown as NoteRow | undefined;

  if (!row) return null;

  const backlinks = db
    .prepare(
      `
      SELECT n.id, n.title, n.folder
      FROM note_links nl
      JOIN notes n ON nl.source_note_id = n.id
      WHERE nl.target_note_id = ? AND n.is_template = 0
      ORDER BY n.title ASC
    `,
    )
    .all(id) as unknown as NoteBacklink[];

  return {
    ...mapNoteRow(row),
    backlinks,
  };
}

/**
 * Express router factory for `/api/notes`.
 */
export function createNotesRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get(
    '/folders',
    runRoute((_req, res) => {
      const rows = db
        .prepare(
          `
          SELECT DISTINCT folder
          FROM notes
          WHERE TRIM(folder) != ''
          ORDER BY folder ASC
        `,
        )
        .all() as Array<{ folder: string }>;
      res.json(rows.map((r) => r.folder));
    }),
  );

  router.get(
    '/graph',
    runRoute((_req, res) => {
      const noteRows = db
        .prepare(
          `
          SELECT id, title, folder, project_id
          FROM notes
          WHERE is_template = 0
          ORDER BY title ASC
        `,
        )
        .all() as Array<{
        id: string;
        title: string;
        folder: string;
        project_id: string | null;
      }>;

      const projectRows = db
        .prepare('SELECT id, title, color FROM projects ORDER BY position ASC, created_at DESC')
        .all() as Array<{ id: string; title: string; color: string }>;

      const noteIds = new Set(noteRows.map((n) => n.id));
      const projectIds = new Set(projectRows.map((p) => p.id));

      const rawLinks = db
        .prepare('SELECT source_note_id, target_note_id FROM note_links')
        .all() as Array<{ source_note_id: string; target_note_id: string }>;

      const edges: NoteGraphData['edges'] = [];
      for (const link of rawLinks) {
        if (noteIds.has(link.source_note_id) && noteIds.has(link.target_note_id)) {
          edges.push({
            source: link.source_note_id,
            target: link.target_note_id,
            type: 'wikilink',
          });
        }
      }

      for (const note of noteRows) {
        if (note.project_id && projectIds.has(note.project_id)) {
          edges.push({
            source: note.id,
            target: note.project_id,
            type: 'project',
          });
        }
      }

      const degree = new Map<string, number>();
      for (const edge of edges) {
        degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
        degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
      }

      const nodes: NoteGraphData['nodes'] = [
        ...noteRows.map((n) => ({
          id: n.id,
          label: n.title,
          type: 'note' as const,
          folder: n.folder,
          linkCount: degree.get(n.id) ?? 0,
        })),
        ...projectRows.map((p) => ({
          id: p.id,
          label: p.title,
          type: 'project' as const,
          color: p.color,
          linkCount: degree.get(p.id) ?? 0,
        })),
      ];

      res.json({ nodes, edges } satisfies NoteGraphData);
    }),
  );

  router.get(
    '/',
    runRoute((req, res) => {
      const { folder, search, projectId, isTemplate } = req.query as Record<
        string,
        string | undefined
      >;

      const clauses: string[] = [];
      const params: Array<string | number> = [];

      if (folder && folder !== 'all') {
        clauses.push('n.folder = ?');
        params.push(folder);
      }

      if (projectId && projectId !== 'all') {
        if (projectId === 'none' || projectId === 'null') {
          clauses.push('n.project_id IS NULL');
        } else {
          clauses.push('n.project_id = ?');
          params.push(projectId);
        }
      }

      if (isTemplate === 'true' || isTemplate === '1') {
        clauses.push('n.is_template = 1');
      } else if (isTemplate === 'false' || isTemplate === '0') {
        clauses.push('n.is_template = 0');
      }

      if (search && search.trim()) {
        const pattern = `%${escapeLike(search.trim())}%`;
        clauses.push(
          "(n.title LIKE ? ESCAPE '\\' OR n.content LIKE ? ESCAPE '\\' OR n.folder LIKE ? ESCAPE '\\' OR n.tags LIKE ? ESCAPE '\\')",
        );
        params.push(pattern, pattern, pattern, pattern);
      }

      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const rows = db
        .prepare(
          `
          SELECT n.*, p.title AS project_title, p.color AS project_color
          FROM notes n
          LEFT JOIN projects p ON n.project_id = p.id
          ${whereSql}
          ORDER BY n.is_pinned DESC, n.updated_at DESC
        `,
        )
        .all(...params) as unknown as NoteRow[];

      res.json(rows.map(mapNoteRow));
    }),
  );

  router.get(
    '/:id',
    runRoute((req, res) => {
      const note = getNoteDetail(db, req.params.id);
      if (!note) {
        throw new HttpError(404, 'Note not found');
      }
      res.json(note);
    }),
  );

  router.post(
    '/',
    runRoute((req, res) => {
      const body = req.body ?? {};
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      if (!title) {
        throw new HttpError(400, 'Note title is required');
      }

      const content = typeof body.content === 'string' ? body.content : '';
      const folder =
        typeof body.folder === 'string' && body.folder.trim()
          ? body.folder.trim()
          : 'General';
      const projectId =
        typeof body.projectId === 'string' && body.projectId.trim()
          ? body.projectId.trim()
          : null;
      if (projectId) {
        const proj = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
        if (!proj) throw new HttpError(400, 'Referenced project does not exist');
      }

      const tags = normalizeStringArray(body.tags, []);
      const isPinned = Boolean(body.isPinned);
      const isTemplate = Boolean(body.isTemplate);
      const id = newId();
      const now = nowIso();

      withTransaction(db, () => {
        db.prepare(
          `
          INSERT INTO notes (
            id, title, content, folder, project_id, tags,
            is_pinned, is_template, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        ).run(
          id,
          title,
          content,
          folder,
          projectId,
          JSON.stringify(tags),
          toInt(isPinned),
          toInt(isTemplate),
          now,
          now,
        );

        syncNoteWikiLinks(db, id, title, content, isTemplate);
        syncSearchIndex(db, 'note', id, title, `${folder} ${content}`, tags);
      });

      res.status(201).json(getNoteDetail(db, id));
    }),
  );

  router.patch(
    '/:id',
    runRoute((req, res) => {
      const existing = db
        .prepare('SELECT * FROM notes WHERE id = ?')
        .get(req.params.id) as unknown as NoteRow | undefined;
      if (!existing) {
        throw new HttpError(404, 'Note not found');
      }

      const body = req.body ?? {};
      const title =
        body.title !== undefined ? String(body.title).trim() : existing.title;
      if (!title) {
        throw new HttpError(400, 'Note title cannot be empty');
      }

      const content =
        body.content !== undefined ? String(body.content) : existing.content;
      const folder =
        body.folder !== undefined
          ? String(body.folder).trim() || 'General'
          : existing.folder;
      const projectId =
        body.projectId !== undefined
          ? body.projectId
            ? String(body.projectId).trim()
            : null
          : existing.project_id;
      if (projectId) {
        const proj = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
        if (!proj) throw new HttpError(400, 'Referenced project does not exist');
      }

      const tags =
        body.tags !== undefined
          ? normalizeStringArray(body.tags)
          : parseJson<string[]>(existing.tags, []);
      const isPinned =
        body.isPinned !== undefined
          ? Boolean(body.isPinned)
          : toBool(existing.is_pinned);
      const isTemplate =
        body.isTemplate !== undefined
          ? Boolean(body.isTemplate)
          : toBool(existing.is_template);
      const now = nowIso();

      withTransaction(db, () => {
        db.prepare(
          `
          UPDATE notes
          SET title = ?, content = ?, folder = ?, project_id = ?, tags = ?,
              is_pinned = ?, is_template = ?, updated_at = ?
          WHERE id = ?
        `,
        ).run(
          title,
          content,
          folder,
          projectId,
          JSON.stringify(tags),
          toInt(isPinned),
          toInt(isTemplate),
          now,
          existing.id,
        );

        syncNoteWikiLinks(db, existing.id, title, content, isTemplate);
        syncSearchIndex(
          db,
          'note',
          existing.id,
          title,
          `${folder} ${content}`,
          tags,
        );
      });

      res.json(getNoteDetail(db, existing.id));
    }),
  );

  router.delete(
    '/:id',
    runRoute((req, res) => {
      const existing = db
        .prepare('SELECT id FROM notes WHERE id = ?')
        .get(req.params.id) as { id: string } | undefined;
      if (!existing) {
        throw new HttpError(404, 'Note not found');
      }

      withTransaction(db, () => {
        db.prepare('DELETE FROM notes WHERE id = ?').run(existing.id);
        removeSearchIndex(db, 'note', existing.id);
      });

      res.json({ deleted: true, id: existing.id });
    }),
  );

  return router;
}
