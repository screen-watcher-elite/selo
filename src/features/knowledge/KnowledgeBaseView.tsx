import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  LayoutTemplate,
  Link2,
  Network,
  Pin,
  Plus,
  Save,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type { Note, NoteBacklink, Project } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { cn, formatShortDate } from '../../lib/utils';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Input,
  MarkdownEditor,
  Select,
  Skeleton,
  Tabs,
} from '../../components/ui';
import { KnowledgeGraph } from './KnowledgeGraph';

interface StarterTemplate {
  id: string;
  name: string;
  description: string;
  folder: string;
  tags: string[];
  defaultTitle: string;
  content: string;
}

const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: 'blank',
    name: 'Blank Note',
    description: 'Start from a clean canvas',
    folder: 'General',
    tags: [],
    defaultTitle: 'Untitled Note',
    content: '',
  },
  {
    id: 'project-spec',
    name: 'Project Spec',
    description: 'Problem, scope, architecture & milestones',
    folder: 'Engineering',
    tags: ['spec', 'planning'],
    defaultTitle: 'Project Specification',
    content: `# Project Specification

## Context & Problem
Why does this matter right now?

## Goals & Non-Goals
- **Goal:** 
- **Non-Goal:** 

## Architecture & Approach
- 

## Open Questions
- [ ] `,
  },
  {
    id: 'meeting-notes',
    name: 'Meeting Notes',
    description: 'Agenda, discussion & action items',
    folder: 'Meetings',
    tags: ['meeting'],
    defaultTitle: `Meeting Notes — ${new Date().toISOString().slice(0, 10)}`,
    content: `# Meeting Notes

**Date:** ${new Date().toISOString().slice(0, 10)}
**Participants:** 

## Agenda
- 

## Key Discussion Points
- 

## Decisions & Action Items
- [ ] `,
  },
  {
    id: 'book-notes',
    name: 'Book Notes',
    description: 'Thesis, passages & connections',
    folder: 'Reading',
    tags: ['reading', 'literature'],
    defaultTitle: 'Book & Essay Notes',
    content: `# Book & Essay Notes

**Author:** 
**Topic:** 

## Core Thesis
- 

## Memorable Quotes
> 

## Connections
- Relates to `,
  },
  {
    id: 'decision-log',
    name: 'Decision Log',
    description: 'Context, options considered & tradeoff rationale',
    folder: 'Decisions',
    tags: ['adr', 'decision'],
    defaultTitle: 'Decision Log',
    content: `# Decision Record

**Status:** Proposed
**Date:** ${new Date().toISOString().slice(0, 10)}

## Context
What forces or constraints are driving this decision?

## Options Considered
1. **Option A** — 
2. **Option B** — 

## Decision & Rationale
We chose...

## Consequences
- `,
  },
];

interface NoteDraft {
  id: string;
  title: string;
  content: string;
  folder: string;
  projectId: string | null;
  tags: string[];
  isPinned: boolean;
  isTemplate: boolean;
}

function noteToDraft(note: Note): NoteDraft {
  return {
    id: note.id,
    title: note.title,
    content: note.content,
    folder: note.folder || 'General',
    projectId: note.projectId ?? null,
    tags: Array.isArray(note.tags) ? note.tags : [],
    isPinned: Boolean(note.isPinned),
    isTemplate: Boolean(note.isTemplate),
  };
}

export const KnowledgeBaseView: React.FC = () => {
  const { navParams, toast, refreshKey, triggerRefresh } = useApp();

  const [viewMode, setViewMode] = useState<'editor' | 'graph'>(() =>
    navParams.mode === 'graph' ? 'graph' : 'editor',
  );
  const [notes, setNotes] = useState<Note[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFolder, setSelectedFolder] = useState<string>('__all__');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [activeNoteDetail, setActiveNoteDetail] = useState<Note | null>(null);
  const [draft, setDraft] = useState<NoteDraft | null>(null);

  const [saveState, setSaveState] = useState<'saved' | 'unsaved' | 'saving' | 'error'>('saved');
  const [tagInput, setTagInput] = useState('');
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [missingWikiTitle, setMissingWikiTitle] = useState<string | null>(null);
  const [creatingWikiNote, setCreatingWikiNote] = useState(false);

  const newMenuRef = useRef<HTMLDivElement | null>(null);
  const draftRef = useRef<NoteDraft | null>(null);
  const dirtyRef = useRef<boolean>(false);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  draftRef.current = draft;

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    try {
      const [notesRes, foldersRes, projectsRes] = await Promise.all([
        api.get<Note[]>('/api/notes'),
        api.get<string[]>('/api/notes/folders').catch(() => [] as string[]),
        api.get<Project[]>('/api/projects').catch(() => [] as Project[]),
      ]);
      setNotes(notesRes);
      setFolders(foldersRes);
      setProjects(projectsRes);
      return notesRes;
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to load notes', 'error');
      return [] as Note[];
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const loadNoteDetail = useCallback(async (noteId: string) => {
    try {
      const detail = await api.get<Note>(`/api/notes/${noteId}`);
      setActiveNoteDetail(detail);
      setDraft(noteToDraft(detail));
      dirtyRef.current = false;
      setSaveState('saved');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to load note', 'error');
    }
  }, [toast]);

  useEffect(() => {
    void loadWorkspaceData().then((loaded) => {
      const paramNoteId =
        typeof navParams.noteId === 'string' ? navParams.noteId : null;
      if (paramNoteId) {
        setViewMode('editor');
        setSelectedNoteId(paramNoteId);
        void loadNoteDetail(paramNoteId);
      } else if (!selectedNoteId && loaded.length > 0) {
        const firstRegular = loaded.find((n) => !n.isTemplate) || loaded[0];
        if (firstRegular) {
          setSelectedNoteId(firstRegular.id);
          void loadNoteDetail(firstRegular.id);
        }
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  // Respect navParams.noteId or navParams.mode whenever user jumps here via Command Palette, Dashboard, or Projects
  useEffect(() => {
    if (navParams.mode === 'graph') {
      setViewMode('graph');
      return;
    }
    const paramNoteId =
      typeof navParams.noteId === 'string' ? navParams.noteId : null;
    if (paramNoteId) {
      setViewMode('editor');
      if (paramNoteId !== selectedNoteId) {
        setSelectedNoteId(paramNoteId);
        void loadNoteDetail(paramNoteId);
      }
    }
  }, [navParams, loadNoteDetail, selectedNoteId]);

  // Close New Note dropdown on outside click
  useEffect(() => {
    if (!newMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (newMenuRef.current && !newMenuRef.current.contains(e.target as Node)) {
        setNewMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNewMenuOpen(false);
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [newMenuOpen]);

  const persistDraft = useCallback(
    async (targetDraft: NoteDraft | null, silent = true) => {
      if (!targetDraft) return;
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      setSaveState('saving');
      try {
        const updated = await api.patch<Note>(`/api/notes/${targetDraft.id}`, {
          title: targetDraft.title.trim() || 'Untitled Note',
          content: targetDraft.content,
          folder: targetDraft.folder.trim() || 'General',
          projectId: targetDraft.projectId || null,
          tags: targetDraft.tags,
          isPinned: targetDraft.isPinned,
          isTemplate: targetDraft.isTemplate,
        });

        // Re-fetch detail so backlinks and project labels stay exact
        const freshDetail = await api
          .get<Note>(`/api/notes/${updated.id}`)
          .catch(() => updated);

        dirtyRef.current = false;
        setSaveState('saved');
        setActiveNoteDetail(freshDetail);
        setNotes((prev) =>
          prev.map((n) => (n.id === freshDetail.id ? { ...n, ...freshDetail } : n)),
        );

        const freshFolders = await api
          .get<string[]>('/api/notes/folders')
          .catch(() => null);
        if (freshFolders) setFolders(freshFolders);

        if (!silent) {
          toast('Note saved', 'success');
        }
      } catch (err) {
        setSaveState('error');
        toast(err instanceof Error ? err.message : 'Failed to save note', 'error');
      }
    },
    [toast],
  );

  // Flush unsaved draft before switching notes
  const selectNote = useCallback(
    async (noteId: string) => {
      if (noteId === selectedNoteId) return;
      if (dirtyRef.current && draftRef.current) {
        await persistDraft(draftRef.current, true);
      }
      setSelectedNoteId(noteId);
      setTagInput('');
      await loadNoteDetail(noteId);
    },
    [loadNoteDetail, persistDraft, selectedNoteId],
  );

  // Keyboard shortcut Ctrl/Cmd+S
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        if (viewMode === 'editor' && draftRef.current) {
          e.preventDefault();
          void persistDraft(draftRef.current, false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [persistDraft, viewMode]);

  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, []);

  const updateDraft = useCallback(
    (patch: Partial<NoteDraft>, immediateSave = false) => {
      setDraft((prev) => {
        if (!prev) return prev;
        const next = { ...prev, ...patch };
        draftRef.current = next;
        dirtyRef.current = true;
        setSaveState('unsaved');

        if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
        if (immediateSave) {
          void persistDraft(next, true);
        } else {
          autosaveTimerRef.current = setTimeout(() => {
            if (draftRef.current && dirtyRef.current) {
              void persistDraft(draftRef.current, true);
            }
          }, 750);
        }
        return next;
      });
    },
    [persistDraft],
  );

  const savedTemplates = useMemo(
    () => notes.filter((n) => n.isTemplate),
    [notes],
  );

  const regularNotes = useMemo(
    () => notes.filter((n) => !n.isTemplate),
    [notes],
  );

  const availableFolders = useMemo(() => {
    const set = new Set<string>(folders);
    for (const n of regularNotes) {
      if (n.folder) set.add(n.folder);
    }
    set.delete('Templates');
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [folders, regularNotes]);

  const folderCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of regularNotes) {
      const f = n.folder || 'General';
      counts.set(f, (counts.get(f) ?? 0) + 1);
    }
    return counts;
  }, [regularNotes]);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let base: Note[];
    if (selectedFolder === '__templates__') {
      base = savedTemplates;
    } else if (selectedFolder === '__all__') {
      base = regularNotes;
    } else {
      base = regularNotes.filter((n) => (n.folder || 'General') === selectedFolder);
    }

    if (!q) return base;
    return base.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        n.folder.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }, [regularNotes, savedTemplates, searchQuery, selectedFolder]);

  const pinnedNotes = useMemo(
    () => filteredNotes.filter((n) => n.isPinned),
    [filteredNotes],
  );

  const unpinnedNotes = useMemo(
    () => filteredNotes.filter((n) => !n.isPinned),
    [filteredNotes],
  );

  const createNewNote = async (options: {
    title: string;
    content: string;
    folder?: string;
    tags?: string[];
  }) => {
    if (dirtyRef.current && draftRef.current) {
      await persistDraft(draftRef.current, true);
    }
    const targetFolder =
      options.folder ||
      (selectedFolder !== '__all__' && selectedFolder !== '__templates__'
        ? selectedFolder
        : 'General');

    try {
      const created = await api.post<Note>('/api/notes', {
        title: options.title,
        content: options.content,
        folder: targetFolder,
        tags: options.tags ?? [],
        isPinned: false,
        isTemplate: false,
      });
      setNotes((prev) => [created, ...prev]);
      setSelectedNoteId(created.id);
      setActiveNoteDetail(created);
      setDraft(noteToDraft(created));
      dirtyRef.current = false;
      setSaveState('saved');
      if (selectedFolder === '__templates__') {
        setSelectedFolder('__all__');
      }
      setViewMode('editor');
      setNewMenuOpen(false);
      const freshFolders = await api
        .get<string[]>('/api/notes/folders')
        .catch(() => null);
      if (freshFolders) setFolders(freshFolders);
      triggerRefresh();
      toast(`Created "${created.title}"`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to create note', 'error');
    }
  };

  const handleCreateFromStarter = (tpl: StarterTemplate) => {
    void createNewNote({
      title: tpl.defaultTitle,
      content: tpl.content,
      folder:
        selectedFolder !== '__all__' && selectedFolder !== '__templates__'
          ? selectedFolder
          : tpl.folder,
      tags: tpl.tags,
    });
  };

  const handleCreateFromSavedTemplate = (tplNote: Note) => {
    void createNewNote({
      title: tplNote.title.replace(/\s*template$/i, '').trim() || `${tplNote.title} Copy`,
      content: tplNote.content,
      folder:
        selectedFolder !== '__all__' && selectedFolder !== '__templates__'
          ? selectedFolder
          : 'General',
      tags: tplNote.tags.filter((t) => t.toLowerCase() !== 'template'),
    });
  };

  const handleDeleteNote = async () => {
    if (!draft) return;
    setDeleting(true);
    try {
      const deletedId = draft.id;
      await api.delete(`/api/notes/${deletedId}`);
      const remaining = notes.filter((n) => n.id !== deletedId);
      setNotes(remaining);
      setDeleteDialogOpen(false);
      dirtyRef.current = false;

      const nextNote = remaining.find((n) => !n.isTemplate) || remaining[0] || null;
      if (nextNote) {
        setSelectedNoteId(nextNote.id);
        void loadNoteDetail(nextNote.id);
      } else {
        setSelectedNoteId(null);
        setActiveNoteDetail(null);
        setDraft(null);
      }
      triggerRefresh();
      toast('Note deleted', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to delete note', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleWikiLinkClick = useCallback(
    (title: string) => {
      const normalized = title.trim().toLowerCase();
      const match = notes.find((n) => n.title.trim().toLowerCase() === normalized);
      if (match) {
        void selectNote(match.id);
      } else {
        setMissingWikiTitle(title.trim());
      }
    },
    [notes, selectNote],
  );

  const handleCreateMissingWikiNote = async () => {
    if (!missingWikiTitle) return;
    setCreatingWikiNote(true);
    try {
      await createNewNote({
        title: missingWikiTitle,
        content: `# ${missingWikiTitle}\n\n`,
        folder: draft?.folder || 'General',
      });
      setMissingWikiTitle(null);
    } finally {
      setCreatingWikiNote(false);
    }
  };

  const handleAddTag = (raw: string) => {
    if (!draft) return;
    const cleaned = raw.trim().replace(/^#/, '').replace(/,$/, '');
    if (!cleaned) return;
    if (!draft.tags.includes(cleaned)) {
      updateDraft({ tags: [...draft.tags, cleaned] });
    }
    setTagInput('');
  };

  const handleRemoveTag = (tag: string) => {
    if (!draft) return;
    updateDraft({ tags: draft.tags.filter((t) => t !== tag) });
  };

  const wikiLinkOptions = useMemo(
    () =>
      regularNotes
        .filter((n) => n.id !== draft?.id)
        .map((n) => ({ id: n.id, title: n.title, folder: n.folder })),
    [draft?.id, regularNotes],
  );

  const backlinks: NoteBacklink[] = activeNoteDetail?.backlinks ?? [];

  const projectOptions = useMemo(
    () => [
      { value: '', label: 'No linked project' },
      ...projects.map((p) => ({ value: p.id, label: p.title })),
    ],
    [projects],
  );

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink tracking-tight">
            Knowledge Base
          </h1>
          <p className="text-xs text-muted mt-0.5">
            Evergreen notes, templates, and bidirectional{' '}
            <code className="font-mono text-[11px] bg-sidebar px-1 py-0.5 rounded border border-hairline">
              [[wiki-links]]
            </code>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Tabs
            variant="pill"
            size="sm"
            value={viewMode}
            onChange={(id) => {
              if (id === 'graph' && dirtyRef.current && draftRef.current) {
                void persistDraft(draftRef.current, true);
              }
              setViewMode(id as 'editor' | 'graph');
            }}
            items={[
              {
                id: 'editor',
                label: 'Editor / Library',
                icon: <FileText className="w-3.5 h-3.5" />,
              },
              {
                id: 'graph',
                label: 'Knowledge Graph',
                icon: <Network className="w-3.5 h-3.5" />,
                badge: regularNotes.length,
              },
            ]}
          />
        </div>
      </div>

      {viewMode === 'graph' ? (
        <KnowledgeGraph
          activeNoteId={selectedNoteId}
          onSelectNote={(noteId) => {
            setViewMode('editor');
            void selectNote(noteId);
          }}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Library Sidebar */}
          <aside className="lg:col-span-4 xl:col-span-3 rounded-xl border border-hairline bg-surface shadow-subtle flex flex-col max-h-[calc(100vh-11rem)]">
            {/* Search & New Note */}
            <div className="p-3 border-b border-hairline space-y-2.5">
              <div className="flex items-center gap-2">
                <div className="relative flex-1" ref={newMenuRef}>
                  <Button
                    size="sm"
                    variant="primary"
                    className="w-full justify-between"
                    leftIcon={<FilePlus2 className="w-3.5 h-3.5" />}
                    rightIcon={<ChevronDown className="w-3.5 h-3.5" />}
                    onClick={() => setNewMenuOpen((o) => !o)}
                  >
                    New Note
                  </Button>

                  {newMenuOpen && (
                    <div className="absolute left-0 top-full mt-1.5 w-64 z-30 rounded-xl border border-hairline bg-surface shadow-popover py-1.5">
                      <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
                        Starter Templates
                      </div>
                      {STARTER_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleCreateFromStarter(tpl)}
                          className="w-full text-left px-3 py-1.5 hover:bg-sidebar transition-colors flex flex-col"
                        >
                          <span className="text-xs font-medium text-ink">
                            {tpl.name}
                          </span>
                          <span className="text-[11px] text-muted truncate">
                            {tpl.description}
                          </span>
                        </button>
                      ))}

                      {savedTemplates.length > 0 && (
                        <>
                          <div className="my-1 border-t border-hairline" />
                          <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted flex items-center gap-1">
                            <Sparkles className="w-3 h-3" />
                            Saved Templates
                          </div>
                          {savedTemplates.map((tpl) => (
                            <button
                              key={tpl.id}
                              type="button"
                              onClick={() => handleCreateFromSavedTemplate(tpl)}
                              className="w-full text-left px-3 py-1.5 hover:bg-sidebar transition-colors flex items-center justify-between gap-2"
                            >
                              <span className="text-xs font-medium text-ink truncate">
                                {tpl.title}
                              </span>
                              <LayoutTemplate className="w-3 h-3 text-muted shrink-0" />
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <Input
                inputSize="sm"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search notes & tags…"
                leftIcon={<Search className="w-3.5 h-3.5" />}
                rightElement={
                  searchQuery ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="text-muted hover:text-ink"
                      aria-label="Clear search"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  ) : undefined
                }
              />
            </div>

            {/* Folder Tree */}
            <div className="px-2 py-2 border-b border-hairline space-y-0.5 max-h-48 overflow-y-auto">
              <FolderButton
                active={selectedFolder === '__all__'}
                label="All Notes"
                count={regularNotes.length}
                icon={
                  selectedFolder === '__all__' ? (
                    <FolderOpen className="w-3.5 h-3.5" />
                  ) : (
                    <Folder className="w-3.5 h-3.5" />
                  )
                }
                onClick={() => setSelectedFolder('__all__')}
              />
              {availableFolders.map((folder) => (
                <FolderButton
                  key={folder}
                  active={selectedFolder === folder}
                  label={folder}
                  count={folderCounts.get(folder) ?? 0}
                  icon={
                    selectedFolder === folder ? (
                      <FolderOpen className="w-3.5 h-3.5" />
                    ) : (
                      <Folder className="w-3.5 h-3.5" />
                    )
                  }
                  onClick={() => setSelectedFolder(folder)}
                />
              ))}
              <FolderButton
                active={selectedFolder === '__templates__'}
                label="Templates"
                count={savedTemplates.length}
                icon={<LayoutTemplate className="w-3.5 h-3.5" />}
                onClick={() => setSelectedFolder('__templates__')}
              />
            </div>

            {/* Notes List (Pinned + Regular) */}
            <div className="p-2 overflow-y-auto flex-1 space-y-3 min-h-[220px]">
              {loading && notes.length === 0 ? (
                <div className="p-2 space-y-2">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : filteredNotes.length === 0 ? (
                <div className="px-3 py-8 text-center">
                  <p className="text-xs text-muted">No matching notes.</p>
                </div>
              ) : (
                <>
                  {pinnedNotes.length > 0 && (
                    <div className="space-y-1">
                      <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-muted flex items-center gap-1">
                        <Pin className="w-2.5 h-2.5" />
                        Pinned
                      </div>
                      {pinnedNotes.map((note) => (
                        <NoteSidebarItem
                          key={note.id}
                          note={note}
                          active={note.id === selectedNoteId}
                          onSelect={() => void selectNote(note.id)}
                        />
                      ))}
                    </div>
                  )}

                  {unpinnedNotes.length > 0 && (
                    <div className="space-y-1">
                      {pinnedNotes.length > 0 && (
                        <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-muted">
                          Notes
                        </div>
                      )}
                      {unpinnedNotes.map((note) => (
                        <NoteSidebarItem
                          key={note.id}
                          note={note}
                          active={note.id === selectedNoteId}
                          onSelect={() => void selectNote(note.id)}
                        />
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>

          {/* Main Note Editor Pane */}
          <section className="lg:col-span-8 xl:col-span-9 space-y-4">
            {!draft ? (
              <EmptyState
                icon={<FileText className="w-5 h-5" />}
                title="Select or create a note"
                description="Capture specs, literature syntheses, and linked ideas with Markdown and [[wiki-links]]."
                action={
                  <Button
                    size="sm"
                    leftIcon={<Plus className="w-3.5 h-3.5" />}
                    onClick={() => handleCreateFromStarter(STARTER_TEMPLATES[0])}
                  >
                    Create Blank Note
                  </Button>
                }
              />
            ) : (
              <>
                <div className="rounded-xl border border-hairline bg-surface shadow-subtle p-4 sm:p-5 space-y-4">
                  {/* Title & Actions Row */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <input
                      type="text"
                      value={draft.title}
                      onChange={(e) => updateDraft({ title: e.target.value })}
                      placeholder="Note title…"
                      aria-label="Note title"
                      className="flex-1 min-w-[220px] bg-transparent text-xl font-semibold text-ink tracking-tight placeholder:text-muted/50 focus:outline-none border-b border-transparent focus:border-hairline pb-1"
                    />

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={cn(
                          'text-[11px] px-2 py-0.5 rounded-full border tabular-nums',
                          saveState === 'saved' &&
                            'bg-sidebar text-muted border-hairline',
                          saveState === 'saving' &&
                            'bg-accent-soft text-accent border-accent/20',
                          saveState === 'unsaved' &&
                            'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/40',
                          saveState === 'error' &&
                            'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800/40',
                        )}
                      >
                        {saveState === 'saved' && 'Saved'}
                        {saveState === 'saving' && 'Saving…'}
                        {saveState === 'unsaved' && 'Unsaved'}
                        {saveState === 'error' && 'Save error'}
                      </span>

                      <IconButton
                        label={draft.isPinned ? 'Unpin note' : 'Pin note'}
                        size="sm"
                        variant="outline"
                        active={draft.isPinned}
                        onClick={() =>
                          updateDraft({ isPinned: !draft.isPinned }, true)
                        }
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </IconButton>

                      <Button
                        size="sm"
                        variant={draft.isTemplate ? 'secondary' : 'outline'}
                        leftIcon={<LayoutTemplate className="w-3.5 h-3.5" />}
                        onClick={() =>
                          updateDraft(
                            {
                              isTemplate: !draft.isTemplate,
                              folder: !draft.isTemplate ? 'Templates' : 'General',
                            },
                            true,
                          )
                        }
                      >
                        {draft.isTemplate ? 'Template' : 'Make Template'}
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        leftIcon={
                          saveState === 'saved' ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )
                        }
                        onClick={() => void persistDraft(draft, false)}
                      >
                        Save
                      </Button>

                      <IconButton
                        label="Delete note"
                        size="sm"
                        variant="ghost"
                        className="text-muted hover:text-red-600 dark:hover:text-red-400"
                        onClick={() => setDeleteDialogOpen(true)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </IconButton>
                    </div>
                  </div>

                  {/* Folder, Project & Tags Controls */}
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1 border-t border-hairline">
                    <div className="md:col-span-4">
                      <Input
                        label="Folder"
                        inputSize="sm"
                        list="knowledge-folder-list"
                        value={draft.folder}
                        onChange={(e) => updateDraft({ folder: e.target.value })}
                        placeholder="General"
                        leftIcon={<Folder className="w-3.5 h-3.5" />}
                      />
                      <datalist id="knowledge-folder-list">
                        {availableFolders.map((f) => (
                          <option key={f} value={f} />
                        ))}
                      </datalist>
                    </div>

                    <div className="md:col-span-4">
                      <Select
                        label="Linked Project"
                        selectSize="sm"
                        value={draft.projectId ?? ''}
                        options={projectOptions}
                        onChange={(e) =>
                          updateDraft(
                            { projectId: e.target.value || null },
                            true,
                          )
                        }
                      />
                    </div>

                    <div className="md:col-span-4 flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-ink/90 select-none">
                        Tags
                      </label>
                      <div className="min-h-8 rounded-lg border border-hairline bg-surface px-2 py-1 flex flex-wrap items-center gap-1.5 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
                        <Tag className="w-3 h-3 text-muted shrink-0" />
                        {draft.tags.map((tag) => (
                          <span
                            key={tag}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sidebar border border-hairline text-[11px] text-ink"
                          >
                            #{tag}
                            <button
                              type="button"
                              onClick={() => handleRemoveTag(tag)}
                              className="text-muted hover:text-ink"
                              aria-label={`Remove tag ${tag}`}
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </span>
                        ))}
                        <input
                          type="text"
                          value={tagInput}
                          onChange={(e) => setTagInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ',') {
                              e.preventDefault();
                              handleAddTag(tagInput);
                            } else if (
                              e.key === 'Backspace' &&
                              !tagInput &&
                              draft.tags.length > 0
                            ) {
                              handleRemoveTag(draft.tags[draft.tags.length - 1]);
                            }
                          }}
                          onBlur={() => {
                            if (tagInput.trim()) handleAddTag(tagInput);
                          }}
                          placeholder="Add tag…"
                          className="flex-1 min-w-[70px] bg-transparent text-xs text-ink placeholder:text-muted/60 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Markdown Editor */}
                  <MarkdownEditor
                    value={draft.content}
                    onChange={(val) => updateDraft({ content: val })}
                    minHeight={360}
                    wikiLinkNotes={wikiLinkOptions}
                    onWikiLinkClick={handleWikiLinkClick}
                  />
                </div>

                {/* Backlinks Panel */}
                <div className="rounded-xl border border-hairline bg-surface shadow-subtle p-4">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2">
                      <Link2 className="w-4 h-4 text-muted" />
                      <h2 className="text-sm font-semibold text-ink tracking-tight">
                        Backlinks
                      </h2>
                      <Badge variant="muted" className="tabular-nums">
                        {backlinks.length}
                      </Badge>
                    </div>
                    {activeNoteDetail?.updatedAt && (
                      <span className="text-[11px] text-muted tabular-nums">
                        Updated {formatShortDate(activeNoteDetail.updatedAt)}
                      </span>
                    )}
                  </div>

                  {backlinks.length === 0 ? (
                    <p className="text-xs text-muted">
                      No other notes reference{' '}
                      <span className="font-mono text-ink/80">
                        [[{draft.title || 'this note'}]]
                      </span>{' '}
                      yet. Link to it from another note to surface bidirectional backlinks here.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {backlinks.map((bl) => (
                        <button
                          key={bl.id}
                          type="button"
                          onClick={() => void selectNote(bl.id)}
                          className="group text-left rounded-lg border border-hairline bg-sidebar/40 hover:bg-sidebar hover:border-muted/40 px-3 py-2.5 transition-colors flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-ink truncate group-hover:text-accent transition-colors">
                              {bl.title}
                            </div>
                            <div className="text-[11px] text-muted truncate mt-0.5">
                              {bl.folder || 'General'}
                            </div>
                          </div>
                          <ArrowUpRight className="w-3.5 h-3.5 text-muted group-hover:text-accent shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* Confirm Delete Note */}
      <ConfirmDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirm={handleDeleteNote}
        loading={deleting}
        title="Delete note?"
        description={`"${draft?.title || 'Untitled Note'}" will be permanently removed from your Knowledge Base.`}
        confirmLabel="Delete Note"
      />

      {/* Offer to Create Missing Wiki-Link Note */}
      <ConfirmDialog
        open={missingWikiTitle !== null}
        onClose={() => setMissingWikiTitle(null)}
        onConfirm={handleCreateMissingWikiNote}
        loading={creatingWikiNote}
        variant="primary"
        title={`Create "[[${missingWikiTitle ?? ''}]]"?`}
        description="No note with this title exists yet. Would you like to create it now and open it in the editor?"
        confirmLabel="Create Note"
      />
    </div>
  );
};

const FolderButton: React.FC<{
  active: boolean;
  label: string;
  count: number;
  icon: React.ReactNode;
  onClick: () => void;
}> = ({ active, label, count, icon, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={cn(
      'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors',
      active
        ? 'bg-accent-soft text-ink font-medium'
        : 'text-muted hover:text-ink hover:bg-sidebar',
    )}
  >
    <span className="flex items-center gap-2 min-w-0">
      <span className={cn('shrink-0', active ? 'text-accent' : 'text-muted')}>
        {icon}
      </span>
      <span className="truncate">{label}</span>
    </span>
    <span className="text-[11px] tabular-nums text-muted">{count}</span>
  </button>
);

const NoteSidebarItem: React.FC<{
  note: Note;
  active: boolean;
  onSelect: () => void;
}> = ({ note, active, onSelect }) => (
  <button
    type="button"
    onClick={onSelect}
    className={cn(
      'w-full text-left px-2.5 py-2 rounded-lg border transition-colors',
      active
        ? 'bg-accent-soft/70 border-accent/25 text-ink'
        : 'bg-transparent border-transparent hover:bg-sidebar text-ink/90',
    )}
  >
    <div className="flex items-center justify-between gap-1.5">
      <span className="text-xs font-medium truncate">
        {note.title || 'Untitled Note'}
      </span>
      {note.isPinned && (
        <Pin className="w-3 h-3 text-accent shrink-0" />
      )}
    </div>
    <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-muted">
      <span className="truncate">{note.folder || 'General'}</span>
      <span className="tabular-nums shrink-0">
        {formatShortDate(note.updatedAt)}
      </span>
    </div>
  </button>
);
