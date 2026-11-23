import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Calendar,
  CheckSquare,
  Code2,
  CornerDownLeft,
  Database,
  Feather,
  FileText,
  FolderKanban,
  Inbox,
  Loader2,
  Maximize2,
  Moon,
  Network,
  Plus,
  Search,
  StickyNote,
  Sun,
  Target,
  Timer,
} from 'lucide-react';
import type { Note, SearchEntityType, SearchResult } from '../../shared/types';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { cn, todayStr } from '../lib/utils';
import { Badge } from './ui';

interface QuickAction {
  id: string;
  label: string;
  description: string;
  keywords: string;
  icon: React.ReactNode;
  shortcut?: string;
  run: () => Promise<void> | void;
}

type PaletteItem =
  | { kind: 'action'; action: QuickAction }
  | { kind: 'result'; result: SearchResult };

const ENTITY_META: Record<
  SearchEntityType,
  { label: string; icon: React.ReactNode }
> = {
  project: { label: 'Project', icon: <FolderKanban className="w-3.5 h-3.5" /> },
  task: { label: 'Task', icon: <CheckSquare className="w-3.5 h-3.5" /> },
  diary: { label: 'Diary', icon: <Feather className="w-3.5 h-3.5" /> },
  note: { label: 'Note', icon: <BookOpen className="w-3.5 h-3.5" /> },
  collection: { label: 'Collection', icon: <Database className="w-3.5 h-3.5" /> },
  bookmark: { label: 'Bookmark', icon: <Bookmark className="w-3.5 h-3.5" /> },
  snippet: { label: 'Snippet', icon: <Code2 className="w-3.5 h-3.5" /> },
  file: { label: 'File', icon: <FileText className="w-3.5 h-3.5" /> },
  habit: { label: 'Habit', icon: <Target className="w-3.5 h-3.5" /> },
  goal: { label: 'Goal', icon: <Target className="w-3.5 h-3.5" /> },
  event: { label: 'Event', icon: <Calendar className="w-3.5 h-3.5" /> },
  inbox: { label: 'Inbox', icon: <Inbox className="w-3.5 h-3.5" /> },
};

export const CommandPalette: React.FC = () => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    navigate,
    resolvedTheme,
    toggleTheme,
    toggleZenMode,
    setScratchpadOpen,
    settings,
    timer,
    toast,
    triggerRefresh,
  } = useApp();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const close = useCallback(() => {
    setCommandPaletteOpen(false);
  }, [setCommandPaletteOpen]);

  const quickActions: QuickAction[] = useMemo(
    () => [
      {
        id: 'new-task',
        label: 'New Task',
        description: 'Open Tasks and create a new task',
        keywords: 'create add todo task',
        icon: <Plus className="w-4 h-4" />,
        run: () => {
          navigate('tasks', { action: 'new' });
        },
      },
      {
        id: 'today-diary',
        label: "Open Today's Diary",
        description: 'Write or review your daily reflection',
        keywords: 'journal diary reflection write today',
        icon: <Feather className="w-4 h-4" />,
        shortcut: 'g d',
        run: () => {
          navigate('diary', { diaryDate: todayStr() });
        },
      },
      {
        id: 'start-pomodoro',
        label: 'Start Pomodoro',
        description: `Begin a ${settings.pomodoroMinutes || 25}m focus timer`,
        keywords: 'focus timer pomodoro deep work clock',
        icon: <Timer className="w-4 h-4" />,
        run: () => {
          timer.start({
            mode: 'pomodoro',
            minutes: settings.pomodoroMinutes || 25,
          });
          navigate('focus');
          toast('Pomodoro session started', 'success');
        },
      },
      {
        id: 'new-note',
        label: 'New Note',
        description: 'Create a fresh note in Knowledge Base',
        keywords: 'create add note markdown knowledge wiki',
        icon: <BookOpen className="w-4 h-4" />,
        run: async () => {
          try {
            const created = await api.post<Note>('/api/notes', {
              title: 'Untitled Note',
              content: '# Untitled Note\n\n',
              folder: 'General',
            });
            triggerRefresh();
            navigate('knowledge', { noteId: created.id });
          } catch (err) {
            toast(
              err instanceof Error ? err.message : 'Failed to create note',
              'error',
            );
            navigate('knowledge');
          }
        },
      },
      {
        id: 'knowledge-graph',
        label: 'Knowledge Graph',
        description: 'Explore interlinked notes & projects visually',
        keywords: 'graph network backlinks wiki notes',
        icon: <Network className="w-4 h-4" />,
        run: () => {
          navigate('knowledge', { mode: 'graph' });
        },
      },
      {
        id: 'toggle-theme',
        label: 'Toggle Theme',
        description:
          resolvedTheme === 'dark'
            ? 'Switch to Warm Paper Light'
            : 'Switch to Obsidian Dark',
        keywords: 'dark light appearance theme color',
        icon:
          resolvedTheme === 'dark' ? (
            <Sun className="w-4 h-4" />
          ) : (
            <Moon className="w-4 h-4" />
          ),
        run: () => {
          toggleTheme();
        },
      },
      {
        id: 'toggle-zen',
        label: 'Toggle Zen Mode',
        description: 'Hide navigation chrome for distraction-free focus',
        keywords: 'zen distraction free fullscreen focus',
        icon: <Maximize2 className="w-4 h-4" />,
        shortcut: 'Ctrl+\\',
        run: () => {
          toggleZenMode();
        },
      },
      {
        id: 'quick-scratchpad',
        label: 'Quick Scratchpad',
        description: 'Capture or triage quick thoughts from anywhere',
        keywords: 'scratchpad inbox capture note thought',
        icon: <StickyNote className="w-4 h-4" />,
        shortcut: 'Alt+S',
        run: () => {
          setScratchpadOpen(true);
        },
      },
    ],
    [
      navigate,
      resolvedTheme,
      setScratchpadOpen,
      settings.pomodoroMinutes,
      timer,
      toast,
      toggleTheme,
      toggleZenMode,
      triggerRefresh,
    ],
  );

  // Reset & focus on open
  useEffect(() => {
    if (!commandPaletteOpen) return;
    setQuery('');
    setResults([]);
    setActiveIndex(0);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, [commandPaletteOpen]);

  // Debounced live FTS5 search
  useEffect(() => {
    if (!commandPaletteOpen) return;
    const q = query.trim();
    if (!q) {
      setResults([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const handle = setTimeout(() => {
      void api
        .get<SearchResult[]>('/api/search', { q, limit: 18 })
        .then((data) => {
          if (!cancelled) {
            setResults(Array.isArray(data) ? data : []);
            setActiveIndex(0);
          }
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 140);

    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [commandPaletteOpen, query]);

  const filteredActions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return quickActions;
    return quickActions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.keywords.toLowerCase().includes(q),
    );
  }, [query, quickActions]);

  const items: PaletteItem[] = useMemo(() => {
    const list: PaletteItem[] = [];
    for (const r of results) {
      list.push({ kind: 'result', result: r });
    }
    for (const a of filteredActions) {
      list.push({ kind: 'action', action: a });
    }
    return list;
  }, [filteredActions, results]);

  useEffect(() => {
    if (activeIndex >= items.length) {
      setActiveIndex(Math.max(0, items.length - 1));
    }
  }, [activeIndex, items.length]);

  // Scroll highlighted row into view
  useEffect(() => {
    if (!listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-palette-index="${activeIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const openSearchResult = useCallback(
    (result: SearchResult) => {
      switch (result.entityType) {
        case 'project':
          navigate('projects', { projectId: result.entityId });
          break;
        case 'task':
          navigate('tasks', { taskId: result.entityId });
          break;
        case 'diary': {
          const dateMatch = result.subtitle?.match(/^\d{4}-\d{2}-\d{2}/);
          navigate('diary', {
            diaryDate: dateMatch ? dateMatch[0] : todayStr(),
          });
          break;
        }
        case 'note':
          navigate('knowledge', { noteId: result.entityId });
          break;
        case 'collection':
          navigate('vault', { tab: 'collections' });
          break;
        case 'bookmark':
          navigate('vault', { tab: 'bookmarks' });
          break;
        case 'snippet':
          navigate('vault', { tab: 'snippets' });
          break;
        case 'file':
          navigate('vault', { tab: 'files' });
          break;
        case 'habit':
          navigate('habits', { tab: 'habits' });
          break;
        case 'goal':
          navigate('habits', { tab: 'goals' });
          break;
        case 'event': {
          const dateMatch = result.subtitle?.match(/^\d{4}-\d{2}-\d{2}/);
          navigate('calendar', dateMatch ? { date: dateMatch[0] } : {});
          break;
        }
        case 'inbox':
          navigate('inbox');
          break;
      }
      close();
    },
    [close, navigate],
  );

  const executeItem = useCallback(
    (item: PaletteItem | undefined) => {
      if (!item) return;
      if (item.kind === 'result') {
        openSearchResult(item.result);
      } else {
        close();
        void item.action.run();
      }
    },
    [close, openSearchResult],
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (items.length > 0) {
        setActiveIndex((prev) => (prev + 1) % items.length);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length > 0) {
        setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      executeItem(items[activeIndex]);
    }
  };

  if (!commandPaletteOpen) return null;

  let runningIndex = 0;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center pt-[12vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      onKeyDown={handleKeyDown}
    >
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
        onClick={close}
      />

      <div className="relative z-10 w-full max-w-xl rounded-2xl border border-hairline bg-surface shadow-popover overflow-hidden flex flex-col">
        {/* Search Input */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-hairline">
          <Search className="w-4 h-4 text-muted shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notes, tasks, diary, vault… or type a command"
            className="flex-1 bg-transparent text-sm text-ink placeholder:text-muted/70 focus:outline-none"
          />
          {loading && (
            <Loader2 className="w-4 h-4 text-muted animate-spin shrink-0" />
          )}
          <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sidebar border border-hairline text-muted">
            ESC
          </kbd>
        </div>

        {/* Results + Actions List */}
        <div
          ref={listRef}
          className="max-h-[60vh] overflow-y-auto py-2 px-2 space-y-3"
        >
          {results.length > 0 && (
            <div>
              <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
                Workspace Results ({results.length})
              </div>
              <div className="space-y-0.5">
                {results.map((r) => {
                  const idx = runningIndex++;
                  const active = idx === activeIndex;
                  const meta = ENTITY_META[r.entityType] || {
                    label: r.entityType,
                    icon: <FileText className="w-3.5 h-3.5" />,
                  };

                  return (
                    <button
                      key={`${r.entityType}-${r.entityId}`}
                      data-palette-index={idx}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => openSearchResult(r)}
                      className={cn(
                        'w-full flex items-start justify-between gap-3 px-2.5 py-2 rounded-lg text-left transition-colors',
                        active ? 'bg-accent-soft' : 'hover:bg-sidebar',
                      )}
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <span className="mt-0.5 text-muted shrink-0">
                          {meta.icon}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-ink truncate">
                            {r.title || 'Untitled'}
                          </div>
                          {(r.subtitle || r.snippet) && (
                            <div className="text-xs text-muted truncate mt-0.5">
                              {r.subtitle && (
                                <span className="font-medium text-ink/70">
                                  {r.subtitle}
                                </span>
                              )}
                              {r.subtitle && r.snippet && ' · '}
                              {r.snippet}
                            </div>
                          )}
                        </div>
                      </div>
                      <Badge variant="outline" size="sm" className="shrink-0 mt-0.5">
                        {meta.label}
                      </Badge>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {filteredActions.length > 0 && (
            <div>
              <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
                Quick Actions
              </div>
              <div className="space-y-0.5">
                {filteredActions.map((action) => {
                  const idx = runningIndex++;
                  const active = idx === activeIndex;

                  return (
                    <button
                      key={action.id}
                      data-palette-index={idx}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        close();
                        void action.run();
                      }}
                      className={cn(
                        'w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-left transition-colors',
                        active ? 'bg-accent-soft' : 'hover:bg-sidebar',
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-muted shrink-0">{action.icon}</span>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-ink truncate">
                            {action.label}
                          </div>
                          <div className="text-xs text-muted truncate">
                            {action.description}
                          </div>
                        </div>
                      </div>
                      {action.shortcut ? (
                        <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sidebar border border-hairline text-muted shrink-0">
                          {action.shortcut}
                        </kbd>
                      ) : (
                        <CornerDownLeft className="w-3.5 h-3.5 text-muted/60 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {items.length === 0 && !loading && (
            <div className="py-10 text-center text-sm text-muted">
              No matching records or commands for “{query}”
            </div>
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2 border-t border-hairline bg-sidebar/50 flex items-center justify-between text-[11px] text-muted">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Open</span>
            <span>ESC Close</span>
          </div>
          <span>FTS5 Workspace Search</span>
        </div>
      </div>
    </div>
  );
};
