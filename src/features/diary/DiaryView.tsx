import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudSun,
  Flame,
  Grid3X3,
  Heart,
  History,
  Maximize2,
  Minimize2,
  Pin,
  Plus,
  Save,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DiaryActivity,
  DiaryEntry,
  DiaryMood,
} from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { ApiError, api } from '../../lib/api';
import {
  addDays,
  cn,
  formatDate,
  formatMinutes,
  parseTags,
  todayStr,
} from '../../lib/utils';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Input,
  MarkdownEditor,
  Skeleton,
  SkeletonCard,
  Tabs,
} from '../../components/ui';
import { YearInPixels } from './YearInPixels';

type DiaryMode = 'daily' | 'archive' | 'pixels';
type SaveStatus = 'idle' | 'unsaved' | 'saving' | 'saved' | 'error';

interface DiaryDraft {
  entryDate: string;
  title: string;
  content: string;
  mood: DiaryMood;
  energy: number;
  weather: string;
  gratitude: [string, string, string];
  highlights: string[];
  tags: string[];
  isPinned: boolean;
}

const MOOD_OPTIONS: Array<{
  id: DiaryMood;
  label: string;
  dotClass: string;
  activeClass: string;
}> = [
  {
    id: 'great',
    label: 'Great',
    dotClass: 'bg-emerald-500',
    activeClass:
      'bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300',
  },
  {
    id: 'good',
    label: 'Good',
    dotClass: 'bg-teal-500',
    activeClass:
      'bg-teal-500/12 border-teal-500/40 text-teal-700 dark:text-teal-300',
  },
  {
    id: 'okay',
    label: 'Okay',
    dotClass: 'bg-amber-400',
    activeClass:
      'bg-amber-500/12 border-amber-500/40 text-amber-800 dark:text-amber-300',
  },
  {
    id: 'low',
    label: 'Low',
    dotClass: 'bg-slate-400',
    activeClass:
      'bg-slate-500/12 border-slate-500/40 text-slate-700 dark:text-slate-300',
  },
  {
    id: 'rough',
    label: 'Rough',
    dotClass: 'bg-rose-500',
    activeClass:
      'bg-rose-500/12 border-rose-500/40 text-rose-700 dark:text-rose-300',
  },
];

const WEATHER_PRESETS = ['Clear', 'Rain', 'Calm', 'Travel', 'Deep Work'];

function createBlankDraft(date: string): DiaryDraft {
  return {
    entryDate: date,
    title: '',
    content: '',
    mood: 'good',
    energy: 3,
    weather: '',
    gratitude: ['', '', ''],
    highlights: [],
    tags: [],
    isPinned: false,
  };
}

function toGratitudeTuple(items?: string[]): [string, string, string] {
  const safe = Array.isArray(items) ? items : [];
  return [safe[0] ?? '', safe[1] ?? '', safe[2] ?? ''];
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

function stripMarkdownPreview(markdown: string): string {
  return markdown
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, '$1')
    .replace(/[*_`>~-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const DiaryView: React.FC = () => {
  const { navParams, toast, triggerRefresh } = useApp();

  const initialDate =
    typeof navParams.diaryDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(navParams.diaryDate)
      ? navParams.diaryDate
      : todayStr();

  const [viewMode, setViewMode] = useState<DiaryMode>('daily');
  const [selectedDate, setSelectedDate] = useState<string>(initialDate);
  const [draft, setDraft] = useState<DiaryDraft>(() =>
    createBlankDraft(initialDate),
  );
  const [entryExists, setEntryExists] = useState<boolean>(false);
  const [loadingEntry, setLoadingEntry] = useState<boolean>(true);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [distractionFree, setDistractionFree] = useState<boolean>(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);

  // Rail metadata helper inputs
  const [newHighlight, setNewHighlight] = useState<string>('');
  const [newTag, setNewTag] = useState<string>('');

  // Daily Activity Rollup & On This Day
  const [activity, setActivity] = useState<DiaryActivity | null>(null);
  const [loadingActivity, setLoadingActivity] = useState<boolean>(false);
  const [activityExpanded, setActivityExpanded] = useState<{
    tasks: boolean;
    focus: boolean;
    habits: boolean;
  }>({ tasks: false, focus: false, habits: false });
  const [onThisDay, setOnThisDay] = useState<DiaryEntry[]>([]);

  // Timeline Archive state
  const [archiveEntries, setArchiveEntries] = useState<DiaryEntry[]>([]);
  const [archiveLoading, setArchiveLoading] = useState<boolean>(false);
  const [archiveSearch, setArchiveSearch] = useState<string>('');
  const [archiveMood, setArchiveMood] = useState<DiaryMood | 'all'>('all');

  // Refs for debounced autosave & race-condition protection
  const draftRef = useRef<DiaryDraft>(draft);
  const dirtyRef = useRef<boolean>(false);
  const entryExistsRef = useRef<boolean>(false);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadSeqRef = useRef<number>(0);

  draftRef.current = draft;
  entryExistsRef.current = entryExists;

  const hasMeaningfulDraft = useCallback((d: DiaryDraft, exists: boolean) => {
    return (
      exists ||
      d.title.trim().length > 0 ||
      d.content.trim().length > 0 ||
      d.weather.trim().length > 0 ||
      d.gratitude.some((g) => g.trim().length > 0) ||
      d.highlights.length > 0 ||
      d.tags.length > 0
    );
  }, []);

  const flushPendingSilently = useCallback(() => {
    if (!dirtyRef.current) return;
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    const target = draftRef.current;
    if (!hasMeaningfulDraft(target, entryExistsRef.current)) return;

    dirtyRef.current = false;
    void api
      .put<DiaryEntry>(`/api/diary/${target.entryDate}`, {
        title: target.title.trim(),
        content: target.content,
        mood: target.mood,
        energy: target.energy,
        weather: target.weather.trim(),
        gratitude: target.gratitude.map((item) => item.trim()).filter(Boolean),
        highlights: target.highlights.map((item) => item.trim()).filter(Boolean),
        tags: target.tags,
        isPinned: target.isPinned,
      })
      .then(() => {
        triggerRefresh();
      })
      .catch(() => {
        // Ignore silent unmount save error
      });
  }, [hasMeaningfulDraft, triggerRefresh]);

  // Flush unsaved edits on component unmount
  useEffect(() => {
    return () => {
      flushPendingSilently();
    };
  }, [flushPendingSilently]);

  // Sync when navigated from Calendar, Dashboard, or Command Palette
  useEffect(() => {
    if (
      typeof navParams.diaryDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(navParams.diaryDate)
    ) {
      if (navParams.diaryDate !== draftRef.current.entryDate) {
        flushPendingSilently();
      }
      setSelectedDate(navParams.diaryDate);
      setViewMode('daily');
    }
  }, [flushPendingSilently, navParams.diaryDate]);

  const persistDraft = useCallback(
    async (targetDraft: DiaryDraft, options?: { silent?: boolean }) => {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }

      setSaveStatus('saving');
      try {
        const payload = {
          title: targetDraft.title.trim(),
          content: targetDraft.content,
          mood: targetDraft.mood,
          energy: targetDraft.energy,
          weather: targetDraft.weather.trim(),
          gratitude: targetDraft.gratitude
            .map((item) => item.trim())
            .filter(Boolean),
          highlights: targetDraft.highlights
            .map((item) => item.trim())
            .filter(Boolean),
          tags: targetDraft.tags,
          isPinned: targetDraft.isPinned,
        };

        await api.put<DiaryEntry>(
          `/api/diary/${targetDraft.entryDate}`,
          payload,
        );

        // Only update active editor flags if still looking at the same date
        if (draftRef.current.entryDate === targetDraft.entryDate) {
          dirtyRef.current = false;
          setEntryExists(true);
          setSaveStatus('saved');
        }
        triggerRefresh();
        if (!options?.silent) {
          toast('Diary entry saved', 'success');
        }
      } catch (err) {
        if (draftRef.current.entryDate === targetDraft.entryDate) {
          setSaveStatus('error');
        }
        toast(
          err instanceof Error ? err.message : 'Failed to save diary entry',
          'error',
        );
      }
    },
    [toast, triggerRefresh],
  );

  // Load selected date entry + activity + on-this-day
  useEffect(() => {
    const seq = ++loadSeqRef.current;

    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }

    const loadDay = async () => {
      setLoadingEntry(true);
      setLoadingActivity(true);
      dirtyRef.current = false;
      setNewHighlight('');
      setNewTag('');

      const entryPromise = api
        .get<DiaryEntry>(`/api/diary/${selectedDate}`)
        .then((data) => ({ ok: true as const, data }))
        .catch((err) => ({ ok: false as const, err }));

      const activityPromise = api
        .get<DiaryActivity>(`/api/diary/${selectedDate}/activity`)
        .catch(() => null);

      const memoryPromise = api
        .get<DiaryEntry[]>(`/api/diary/on-this-day/${selectedDate}`)
        .catch(() => [] as DiaryEntry[]);

      const [entryRes, activityRes, memoryRes] = await Promise.all([
        entryPromise,
        activityPromise,
        memoryPromise,
      ]);

      if (loadSeqRef.current !== seq) return;

      if (entryRes.ok) {
        const e = entryRes.data;
        setDraft({
          entryDate: e.entryDate || selectedDate,
          title: e.title || '',
          content: e.content || '',
          mood: e.mood || 'okay',
          energy: e.energy || 3,
          weather: e.weather || '',
          gratitude: toGratitudeTuple(e.gratitude),
          highlights: Array.isArray(e.highlights) ? e.highlights : [],
          tags: Array.isArray(e.tags) ? e.tags : [],
          isPinned: Boolean(e.isPinned),
        });
        setEntryExists(true);
        setSaveStatus('saved');
      } else {
        const err = entryRes.err;
        if (err instanceof ApiError && err.status === 404) {
          setDraft(createBlankDraft(selectedDate));
          setEntryExists(false);
          setSaveStatus('idle');
        } else {
          setDraft(createBlankDraft(selectedDate));
          setEntryExists(false);
          setSaveStatus('error');
          toast(
            err instanceof Error ? err.message : 'Failed to load diary entry',
            'error',
          );
        }
      }

      setActivity(activityRes);
      setOnThisDay(Array.isArray(memoryRes) ? memoryRes : []);
      setLoadingEntry(false);
      setLoadingActivity(false);
    };

    void loadDay();

    return () => {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
      }
    };
  }, [selectedDate, toast]);

  // Flush pending changes before changing selected date
  const changeDate = useCallback(
    (nextDate: string) => {
      if (!nextDate || nextDate === selectedDate) return;
      if (dirtyRef.current) {
        const current = draftRef.current;
        const hasContent =
          current.title.trim().length > 0 ||
          current.content.trim().length > 0 ||
          current.weather.trim().length > 0 ||
          current.gratitude.some((g) => g.trim().length > 0) ||
          current.highlights.length > 0 ||
          current.tags.length > 0 ||
          entryExistsRef.current;

        if (hasContent) {
          void persistDraft(current, { silent: true });
        }
      }
      setSelectedDate(nextDate);
    },
    [persistDraft, selectedDate],
  );

  // Schedule debounced autosave whenever draft mutates
  const updateDraft = useCallback(
    (updater: (prev: DiaryDraft) => DiaryDraft) => {
      setDraft((prev) => {
        const next = updater(prev);
        draftRef.current = next;
        dirtyRef.current = true;
        setSaveStatus('unsaved');

        if (autosaveTimerRef.current) {
          clearTimeout(autosaveTimerRef.current);
        }
        autosaveTimerRef.current = setTimeout(() => {
          void persistDraft(draftRef.current, { silent: true });
        }, 900);

        return next;
      });
    },
    [persistDraft],
  );

  const handleDeleteEntry = async () => {
    setDeleting(true);
    try {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      await api.delete(`/api/diary/${selectedDate}`);
      dirtyRef.current = false;
      setEntryExists(false);
      setDraft(createBlankDraft(selectedDate));
      setSaveStatus('idle');
      setDeleteConfirmOpen(false);
      triggerRefresh();
      toast('Diary entry deleted', 'default');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Could not delete entry',
        'error',
      );
    } finally {
      setDeleting(false);
    }
  };

  // Load Timeline Archive when active
  const fetchArchive = useCallback(async () => {
    setArchiveLoading(true);
    try {
      const entries = await api.get<DiaryEntry[]>('/api/diary', {
        search: archiveSearch.trim() || undefined,
        mood: archiveMood === 'all' ? undefined : archiveMood,
        limit: 100,
      });
      setArchiveEntries(Array.isArray(entries) ? entries : []);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Could not load diary archive',
        'error',
      );
    } finally {
      setArchiveLoading(false);
    }
  }, [archiveMood, archiveSearch, toast]);

  useEffect(() => {
    if (viewMode !== 'archive') return;
    const handle = setTimeout(() => {
      void fetchArchive();
    }, 220);
    return () => clearTimeout(handle);
  }, [fetchArchive, viewMode]);

  const wordCount = useMemo(() => countWords(draft.content), [draft.content]);
  const today = todayStr();
  const isToday = selectedDate === today;

  const addHighlight = () => {
    const clean = newHighlight.trim();
    if (!clean) return;
    updateDraft((prev) => ({
      ...prev,
      highlights: [...prev.highlights, clean],
    }));
    setNewHighlight('');
  };

  const addTag = () => {
    const incoming = parseTags(newTag);
    if (incoming.length === 0) return;
    updateDraft((prev) => ({
      ...prev,
      tags: Array.from(new Set([...prev.tags, ...incoming])),
    }));
    setNewTag('');
  };

  const renderSavePill = () => {
    if (saveStatus === 'saving') {
      return (
        <Badge variant="muted" size="sm" className="gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
          Saving…
        </Badge>
      );
    }
    if (saveStatus === 'unsaved') {
      return (
        <Badge variant="warning" size="sm" dot>
          Unsaved
        </Badge>
      );
    }
    if (saveStatus === 'saved') {
      return (
        <Badge variant="success" size="sm" className="gap-1">
          <Check className="w-3 h-3" />
          Saved
        </Badge>
      );
    }
    if (saveStatus === 'error') {
      return (
        <Badge variant="danger" size="sm" dot>
          Save error
        </Badge>
      );
    }
    return (
      <Badge variant="outline" size="sm">
        New entry
      </Badge>
    );
  };

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Header & Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink tracking-tight">
            Diary & Reflection
          </h1>
          <p className="text-xs text-muted mt-0.5">
            Unhurried daily writing, mood patterns, and automatic day rollups.
          </p>
        </div>

        <Tabs
          variant="pill"
          size="sm"
          value={viewMode}
          onChange={(id) => {
            const next = id as DiaryMode;
            if (viewMode === 'daily' && next !== 'daily') {
              flushPendingSilently();
            }
            setViewMode(next);
          }}
          items={[
            {
              id: 'daily',
              label: 'Daily Entry',
              icon: <BookOpen className="w-3.5 h-3.5" />,
            },
            {
              id: 'archive',
              label: 'Timeline Archive',
              icon: <History className="w-3.5 h-3.5" />,
            },
            {
              id: 'pixels',
              label: 'Year in Pixels',
              icon: <Grid3X3 className="w-3.5 h-3.5" />,
            },
          ]}
        />
      </div>

      {/* Mode 1: Daily Entry */}
      {viewMode === 'daily' && (
        <div className="space-y-4">
          {/* Top Navigation & Controls Bar */}
          <Card padding="sm" className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <IconButton
                label="Previous day"
                size="sm"
                variant="outline"
                onClick={() => changeDate(addDays(selectedDate, -1))}
              >
                <ChevronLeft className="w-4 h-4" />
              </IconButton>

              <div className="relative flex items-center">
                <Calendar className="w-3.5 h-3.5 text-muted absolute left-2.5 pointer-events-none" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => {
                    if (e.target.value) changeDate(e.target.value);
                  }}
                  aria-label="Select diary date"
                  className="h-7 pl-8 pr-2.5 rounded-md border border-hairline bg-canvas text-xs font-medium text-ink tabular-nums focus:outline-none focus:border-accent"
                />
              </div>

              <IconButton
                label="Next day"
                size="sm"
                variant="outline"
                onClick={() => changeDate(addDays(selectedDate, 1))}
              >
                <ChevronRight className="w-4 h-4" />
              </IconButton>

              <Button
                size="sm"
                variant={isToday ? 'secondary' : 'outline'}
                disabled={isToday}
                onClick={() => changeDate(today)}
              >
                Today
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted tabular-nums px-1.5">
                {wordCount} {wordCount === 1 ? 'word' : 'words'}
              </span>

              {renderSavePill()}

              <IconButton
                label={draft.isPinned ? 'Unpin entry' : 'Pin entry'}
                size="sm"
                variant="outline"
                active={draft.isPinned}
                onClick={() =>
                  updateDraft((prev) => ({ ...prev, isPinned: !prev.isPinned }))
                }
              >
                <Pin className="w-3.5 h-3.5" />
              </IconButton>

              <Button
                size="sm"
                variant={distractionFree ? 'secondary' : 'outline'}
                leftIcon={
                  distractionFree ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )
                }
                onClick={() => setDistractionFree((prev) => !prev)}
                title="Toggle distraction-free writing"
              >
                {distractionFree ? 'Show Context' : 'Focus'}
              </Button>

              {entryExists && (
                <IconButton
                  label="Delete entry"
                  size="sm"
                  variant="ghost"
                  className="text-muted hover:text-red-600 dark:hover:text-red-400"
                  onClick={() => setDeleteConfirmOpen(true)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </IconButton>
              )}

              <Button
                size="sm"
                variant="primary"
                leftIcon={<Save className="w-3.5 h-3.5" />}
                loading={saveStatus === 'saving'}
                onClick={() => void persistDraft(draft, { silent: false })}
              >
                Save Now
              </Button>
            </div>
          </Card>

          {/* Main Editorial Grid */}
          {loadingEntry ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-8">
                <SkeletonCard rows={8} />
              </div>
              {!distractionFree && (
                <div className="lg:col-span-4 space-y-4">
                  <SkeletonCard rows={4} />
                  <SkeletonCard rows={4} />
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Main Writing Sheet */}
              <div
                className={cn(
                  distractionFree
                    ? 'lg:col-span-10 lg:col-start-2 max-w-3xl w-full mx-auto'
                    : 'lg:col-span-8',
                )}
              >
                <Card padding="lg" className="space-y-4">
                  <div className="border-b border-hairline pb-3">
                    <div className="flex items-center justify-between gap-2 text-xs text-muted mb-1.5">
                      <span className="font-medium uppercase tracking-wider text-[11px]">
                        {formatDate(selectedDate, {
                          weekday: 'long',
                          month: 'long',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </span>
                      {isToday && (
                        <Badge variant="accent" size="sm">
                          Today
                        </Badge>
                      )}
                    </div>
                    <input
                      type="text"
                      value={draft.title}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          title: e.target.value,
                        }))
                      }
                      placeholder="Give today a quiet title…"
                      className="w-full bg-transparent font-editorial text-2xl sm:text-[26px] font-medium text-ink placeholder:text-muted/45 focus:outline-none tracking-tight"
                    />
                  </div>

                  <MarkdownEditor
                    value={draft.content}
                    onChange={(val) =>
                      updateDraft((prev) => ({ ...prev, content: val }))
                    }
                    editorial
                    minHeight={distractionFree ? 520 : 440}
                    placeholder="Begin writing freely… Type / for headings, checklists, quotes, callouts, timestamps, or dividers."
                  />
                </Card>
              </div>

              {/* Collapsible Right Metadata Rail */}
              {!distractionFree && (
                <aside className="lg:col-span-4 space-y-4">
                  {/* Mood, Energy & Context Card */}
                  <Card padding="md" className="space-y-4">
                    <div>
                      <div className="text-xs font-semibold text-ink mb-2">
                        Mood
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {MOOD_OPTIONS.map((m) => {
                          const active = draft.mood === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() =>
                                updateDraft((prev) => ({ ...prev, mood: m.id }))
                              }
                              className={cn(
                                'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors',
                                active
                                  ? m.activeClass
                                  : 'bg-canvas border-hairline text-muted hover:text-ink',
                              )}
                            >
                              <span
                                className={cn(
                                  'w-1.5 h-1.5 rounded-full',
                                  m.dotClass,
                                )}
                              />
                              {m.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-ink">
                          Energy Level
                        </span>
                        <span className="text-xs text-muted tabular-nums">
                          {draft.energy} / 5
                        </span>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {[1, 2, 3, 4, 5].map((lvl) => {
                          const filled = lvl <= draft.energy;
                          return (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() =>
                                updateDraft((prev) => ({ ...prev, energy: lvl }))
                              }
                              aria-label={`Set energy to ${lvl} of 5`}
                              className={cn(
                                'h-7 rounded-md border text-xs font-medium tabular-nums transition-all flex items-center justify-center gap-1',
                                filled
                                  ? 'bg-accent text-accent-fg border-accent'
                                  : 'bg-canvas text-muted border-hairline hover:text-ink',
                              )}
                            >
                              {lvl}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink mb-1.5">
                        <CloudSun className="w-3.5 h-3.5 text-muted" />
                        <span>Weather / Context</span>
                      </div>
                      <Input
                        inputSize="sm"
                        value={draft.weather}
                        onChange={(e) =>
                          updateDraft((prev) => ({
                            ...prev,
                            weather: e.target.value,
                          }))
                        }
                        placeholder="e.g., Clear morning, Quiet rain…"
                      />
                      <div className="flex flex-wrap gap-1 mt-2">
                        {WEATHER_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() =>
                              updateDraft((prev) => ({
                                ...prev,
                                weather: preset,
                              }))
                            }
                            className={cn(
                              'px-2 py-0.5 rounded-md text-[11px] border transition-colors',
                              draft.weather === preset
                                ? 'bg-accent-soft text-accent border-accent/25'
                                : 'bg-sidebar/70 text-muted border-hairline hover:text-ink',
                            )}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>
                  </Card>

                  {/* Gratitude & Daily Highlights */}
                  <Card padding="md" className="space-y-4">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink mb-2">
                        <Heart className="w-3.5 h-3.5 text-rose-500" />
                        <span>3 Gratitudes</span>
                      </div>
                      <div className="space-y-1.5">
                        {([0, 1, 2] as const).map((idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <span className="text-[11px] text-muted tabular-nums w-3">
                              {idx + 1}.
                            </span>
                            <Input
                              inputSize="sm"
                              wrapperClassName="flex-1"
                              value={draft.gratitude[idx]}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateDraft((prev) => {
                                  const next: [string, string, string] = [
                                    ...prev.gratitude,
                                  ] as [string, string, string];
                                  next[idx] = val;
                                  return { ...prev, gratitude: next };
                                });
                              }}
                              placeholder={
                                idx === 0
                                  ? 'Something small that brought ease…'
                                  : idx === 1
                                    ? 'Someone or something helpful…'
                                    : 'One bright moment today…'
                              }
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-hairline">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink mb-2">
                        <Sparkles className="w-3.5 h-3.5 text-accent" />
                        <span>Daily Highlights</span>
                      </div>
                      {draft.highlights.length > 0 && (
                        <ul className="space-y-1.5 mb-2">
                          {draft.highlights.map((item, idx) => (
                            <li
                              key={`${item}-${idx}`}
                              className="flex items-start justify-between gap-2 rounded-lg bg-sidebar/70 border border-hairline px-2.5 py-1.5 text-xs text-ink"
                            >
                              <span className="leading-snug">{item}</span>
                              <button
                                type="button"
                                aria-label="Remove highlight"
                                onClick={() =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    highlights: prev.highlights.filter(
                                      (_, i) => i !== idx,
                                    ),
                                  }))
                                }
                                className="text-muted hover:text-ink shrink-0 mt-0.5"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="flex gap-1.5">
                        <Input
                          inputSize="sm"
                          wrapperClassName="flex-1"
                          value={newHighlight}
                          onChange={(e) => setNewHighlight(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addHighlight();
                            }
                          }}
                          placeholder="Add a key win or moment…"
                        />
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={addHighlight}
                          disabled={!newHighlight.trim()}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-hairline">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink mb-2">
                        <Tag className="w-3.5 h-3.5 text-muted" />
                        <span>Tags</span>
                      </div>
                      {draft.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mb-2">
                          {draft.tags.map((tag) => (
                            <span
                              key={tag}
                              className="inline-flex items-center gap-1 rounded-full bg-accent-soft text-accent border border-accent/20 px-2 py-0.5 text-[11px] font-medium"
                            >
                              #{tag}
                              <button
                                type="button"
                                aria-label={`Remove tag ${tag}`}
                                onClick={() =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    tags: prev.tags.filter((t) => t !== tag),
                                  }))
                                }
                                className="hover:opacity-70"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="flex gap-1.5">
                        <Input
                          inputSize="sm"
                          wrapperClassName="flex-1"
                          value={newTag}
                          onChange={(e) => setNewTag(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addTag();
                            }
                          }}
                          placeholder="Add tags (comma-separated)…"
                        />
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={addTag}
                          disabled={!newTag.trim()}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  </Card>

                  {/* Daily Activity Rollup */}
                  <Card padding="md" className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-ink">
                        Daily Activity Rollup
                      </span>
                      <span className="text-[11px] text-muted tabular-nums">
                        {selectedDate}
                      </span>
                    </div>

                    {loadingActivity ? (
                      <Skeleton lines={3} />
                    ) : activity ? (
                      <div className="space-y-2">
                        {/* Completed Tasks */}
                        <div className="rounded-lg border border-hairline bg-canvas/60">
                          <button
                            type="button"
                            onClick={() =>
                              setActivityExpanded((prev) => ({
                                ...prev,
                                tasks: !prev.tasks,
                              }))
                            }
                            className="w-full flex items-center justify-between px-2.5 py-2 text-xs hover:bg-sidebar/50 transition-colors rounded-lg"
                          >
                            <span className="inline-flex items-center gap-2 text-ink">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>Tasks completed</span>
                            </span>
                            <span className="inline-flex items-center gap-1.5 font-medium tabular-nums text-ink">
                              {activity.completedTasks}
                              {(activity.taskItems?.length ?? 0) > 0 && (
                                <ChevronDown
                                  className={cn(
                                    'w-3.5 h-3.5 text-muted transition-transform',
                                    activityExpanded.tasks && 'rotate-180',
                                  )}
                                />
                              )}
                            </span>
                          </button>
                          {activityExpanded.tasks &&
                            activity.taskItems &&
                            activity.taskItems.length > 0 && (
                              <ul className="px-2.5 pb-2 pt-1 border-t border-hairline space-y-1">
                                {activity.taskItems.map((t) => (
                                  <li
                                    key={t.id}
                                    className="text-[11px] text-muted flex items-center justify-between gap-2"
                                  >
                                    <span className="truncate text-ink/85">
                                      • {t.title}
                                    </span>
                                    {t.projectTitle && (
                                      <span className="shrink-0 text-[10px] text-muted">
                                        {t.projectTitle}
                                      </span>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            )}
                        </div>

                        {/* Focus Minutes */}
                        <div className="rounded-lg border border-hairline bg-canvas/60">
                          <button
                            type="button"
                            onClick={() =>
                              setActivityExpanded((prev) => ({
                                ...prev,
                                focus: !prev.focus,
                              }))
                            }
                            className="w-full flex items-center justify-between px-2.5 py-2 text-xs hover:bg-sidebar/50 transition-colors rounded-lg"
                          >
                            <span className="inline-flex items-center gap-2 text-ink">
                              <Clock className="w-3.5 h-3.5 text-accent" />
                              <span>Focus logged</span>
                            </span>
                            <span className="inline-flex items-center gap-1.5 font-medium tabular-nums text-ink">
                              {formatMinutes(activity.focusMinutes)}
                              {(activity.focusItems?.length ?? 0) > 0 && (
                                <ChevronDown
                                  className={cn(
                                    'w-3.5 h-3.5 text-muted transition-transform',
                                    activityExpanded.focus && 'rotate-180',
                                  )}
                                />
                              )}
                            </span>
                          </button>
                          {activityExpanded.focus &&
                            activity.focusItems &&
                            activity.focusItems.length > 0 && (
                              <ul className="px-2.5 pb-2 pt-1 border-t border-hairline space-y-1">
                                {activity.focusItems.map((f) => (
                                  <li
                                    key={f.id}
                                    className="text-[11px] text-muted flex items-center justify-between gap-2"
                                  >
                                    <span className="truncate text-ink/85">
                                      {f.label || f.mode}
                                    </span>
                                    <span className="shrink-0 tabular-nums">
                                      {f.durationMinutes}m
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                        </div>

                        {/* Habits Checked */}
                        <div className="rounded-lg border border-hairline bg-canvas/60">
                          <button
                            type="button"
                            onClick={() =>
                              setActivityExpanded((prev) => ({
                                ...prev,
                                habits: !prev.habits,
                              }))
                            }
                            className="w-full flex items-center justify-between px-2.5 py-2 text-xs hover:bg-sidebar/50 transition-colors rounded-lg"
                          >
                            <span className="inline-flex items-center gap-2 text-ink">
                              <Flame className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                              <span>Habits checked</span>
                            </span>
                            <span className="inline-flex items-center gap-1.5 font-medium tabular-nums text-ink">
                              {activity.completedHabits}
                              {(activity.habitItems?.length ?? 0) > 0 && (
                                <ChevronDown
                                  className={cn(
                                    'w-3.5 h-3.5 text-muted transition-transform',
                                    activityExpanded.habits && 'rotate-180',
                                  )}
                                />
                              )}
                            </span>
                          </button>
                          {activityExpanded.habits &&
                            activity.habitItems &&
                            activity.habitItems.length > 0 && (
                              <ul className="px-2.5 pb-2 pt-1 border-t border-hairline space-y-1">
                                {activity.habitItems.map((h) => (
                                  <li
                                    key={h.id}
                                    className="text-[11px] text-ink/85 flex items-center gap-1.5"
                                  >
                                    <span
                                      className="w-2 h-2 rounded-full shrink-0"
                                      style={{ backgroundColor: h.color }}
                                    />
                                    <span className="truncate">{h.title}</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-muted">
                        No recorded activity for this day yet.
                      </p>
                    )}
                  </Card>

                  {/* On This Day */}
                  {onThisDay.length > 0 && (
                    <Card padding="md" className="space-y-3">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                        <History className="w-3.5 h-3.5 text-accent" />
                        <span>On This Day</span>
                      </div>
                      <div className="space-y-2">
                        {onThisDay.map((mem) => (
                          <button
                            key={mem.id}
                            type="button"
                            onClick={() => changeDate(mem.entryDate)}
                            className="w-full text-left rounded-lg border border-hairline bg-canvas/60 hover:bg-sidebar/60 p-2.5 transition-colors"
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                              <span className="font-medium text-ink">
                                {formatDate(mem.entryDate)}
                              </span>
                              <span className="capitalize">{mem.mood}</span>
                            </div>
                            {mem.title && (
                              <div className="text-xs font-medium text-ink mt-1 truncate">
                                {mem.title}
                              </div>
                            )}
                            {mem.content && (
                              <p className="text-[11px] text-muted mt-0.5 line-clamp-2">
                                {stripMarkdownPreview(mem.content)}
                              </p>
                            )}
                          </button>
                        ))}
                      </div>
                    </Card>
                  )}
                </aside>
              )}
            </div>
          )}
        </div>
      )}

      {/* Mode 2: Timeline Archive */}
      {viewMode === 'archive' && (
        <div className="space-y-4">
          <Card padding="sm" className="flex flex-wrap items-center justify-between gap-3">
            <Input
              inputSize="sm"
              wrapperClassName="flex-1 min-w-[220px] max-w-sm"
              leftIcon={<Search className="w-3.5 h-3.5" />}
              value={archiveSearch}
              onChange={(e) => setArchiveSearch(e.target.value)}
              placeholder="Search past entries, highlights, tags…"
            />

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setArchiveMood('all')}
                className={cn(
                  'px-2.5 py-1 rounded-full text-xs font-medium border transition-colors',
                  archiveMood === 'all'
                    ? 'bg-accent text-accent-fg border-accent'
                    : 'bg-canvas text-muted border-hairline hover:text-ink',
                )}
              >
                All moods
              </button>
              {MOOD_OPTIONS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setArchiveMood(m.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors',
                    archiveMood === m.id
                      ? m.activeClass
                      : 'bg-canvas text-muted border-hairline hover:text-ink',
                  )}
                >
                  <span className={cn('w-1.5 h-1.5 rounded-full', m.dotClass)} />
                  {m.label}
                </button>
              ))}
            </div>
          </Card>

          {archiveLoading ? (
            <div className="space-y-3">
              <SkeletonCard rows={3} />
              <SkeletonCard rows={3} />
              <SkeletonCard rows={3} />
            </div>
          ) : archiveEntries.length === 0 ? (
            <EmptyState
              icon={<BookOpen className="w-5 h-5" />}
              title="No matching diary entries"
              description={
                archiveSearch || archiveMood !== 'all'
                  ? 'Try clearing your search or mood filter.'
                  : 'Start writing today to build your personal reflection timeline.'
              }
              action={
                <Button
                  size="sm"
                  onClick={() => {
                    setViewMode('daily');
                    changeDate(today);
                  }}
                >
                  Write Today’s Entry
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {archiveEntries.map((entry) => {
                const moodMeta = MOOD_OPTIONS.find((m) => m.id === entry.mood);
                const excerpt = stripMarkdownPreview(entry.content);
                return (
                  <Card
                    key={entry.id}
                    interactive
                    onClick={() => {
                      changeDate(entry.entryDate);
                      setViewMode('daily');
                    }}
                    className="group"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                          <span className="font-medium text-ink tabular-nums">
                            {formatDate(entry.entryDate, {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })}
                          </span>
                          {entry.isPinned && (
                            <Badge variant="accent" size="sm">
                              Pinned
                            </Badge>
                          )}
                          {moodMeta && (
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border',
                                moodMeta.activeClass,
                              )}
                            >
                              <span
                                className={cn(
                                  'w-1.5 h-1.5 rounded-full',
                                  moodMeta.dotClass,
                                )}
                              />
                              {moodMeta.label}
                            </span>
                          )}
                          {entry.weather && (
                            <span className="text-[11px] text-muted">
                              · {entry.weather}
                            </span>
                          )}
                        </div>

                        <h3 className="font-editorial text-lg font-medium text-ink group-hover:text-accent transition-colors">
                          {entry.title || 'Untitled Reflection'}
                        </h3>

                        {excerpt && (
                          <p className="text-sm text-muted line-clamp-2 leading-relaxed">
                            {excerpt}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col items-end gap-1.5 shrink-0 text-xs text-muted tabular-nums">
                        <span>{entry.wordCount} words</span>
                        <span>Energy {entry.energy}/5</span>
                      </div>
                    </div>

                    {(entry.tags.length > 0 || entry.highlights.length > 0) && (
                      <div className="mt-3 pt-2.5 border-t border-hairline flex flex-wrap items-center gap-1.5">
                        {entry.highlights.slice(0, 2).map((h, i) => (
                          <Badge key={i} variant="default" size="sm">
                            {h}
                          </Badge>
                        ))}
                        {entry.tags.map((tag) => (
                          <Badge key={tag} variant="outline" size="sm">
                            #{tag}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Mode 3: Year in Pixels */}
      {viewMode === 'pixels' && (
        <YearInPixels
          initialYear={Number(selectedDate.slice(0, 4)) || new Date().getFullYear()}
          onSelectDate={(date) => {
            changeDate(date);
            setViewMode('daily');
          }}
        />
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        onConfirm={handleDeleteEntry}
        loading={deleting}
        title="Delete diary entry?"
        description={`This will permanently remove the entry for ${formatDate(selectedDate)}.`}
        confirmLabel="Delete Entry"
      />
    </div>
  );
};
