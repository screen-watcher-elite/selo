import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  RefreshCw,
  Target,
  Trash2,
} from 'lucide-react';
import type {
  CalendarEvent,
  DiaryMood,
  Milestone,
  Project,
  Task,
  UnifiedCalendarData,
} from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api, ApiError } from '../../lib/api';
import {
  addDays,
  cn,
  formatDate,
  getMonthGrid,
  parseLocalDate,
  todayStr,
} from '../../lib/utils';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Input,
  Modal,
  Select,
  SkeletonCard,
  Tabs,
  Textarea,
} from '../../components/ui';

type CalendarMode = 'month' | 'week' | 'day';

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const EVENT_COLORS = [
  { value: '#3B6E52', label: 'Sage' },
  { value: '#2D5DA8', label: 'Cobalt' },
  { value: '#B85A3A', label: 'Terracotta' },
  { value: '#A8711A', label: 'Amber' },
  { value: '#191918', label: 'Ink' },
  { value: '#6D4C9E', label: 'Plum' },
];

const EVENT_CATEGORIES = [
  'Deep Work',
  'Focus',
  'Planning',
  'Review',
  'Meeting',
  'Personal',
];

const MOOD_DOT_COLORS: Record<DiaryMood, { color: string; label: string }> = {
  great: { color: '#10B981', label: 'Great' },
  good: { color: '#3B6E52', label: 'Good' },
  okay: { color: '#A8711A', label: 'Okay' },
  low: { color: '#64748B', label: 'Low' },
  rough: { color: '#B85A3A', label: 'Rough' },
};

const START_HOUR = 6;
const END_HOUR = 22;
const HOUR_HEIGHT = 48; // px per hour

function timeToMinutes(timeStr: string | null): number | null {
  if (!timeStr) return null;
  const [hh, mm] = timeStr.split(':').map(Number);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return null;
  return hh * 60 + mm;
}

function getWeekDays(anchorDate: string): string[] {
  const dt = parseLocalDate(anchorDate);
  const mondayOffset = (dt.getDay() + 6) % 7;
  const monday = addDays(anchorDate, -mondayOffset);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export const CalendarView: React.FC = () => {
  const { navParams, navigate, toast, refreshKey, triggerRefresh } = useApp();

  const [viewMode, setViewMode] = useState<CalendarMode>('month');
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    typeof navParams.date === 'string' && navParams.date
      ? navParams.date
      : todayStr(),
  );

  const [data, setData] = useState<UnifiedCalendarData | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [allTasks, setAllTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Time Block Modal state
  const [eventModalOpen, setEventModalOpen] = useState<boolean>(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [evTitle, setEvTitle] = useState('');
  const [evDate, setEvDate] = useState(todayStr());
  const [evAllDay, setEvAllDay] = useState(false);
  const [evStartTime, setEvStartTime] = useState('09:00');
  const [evEndTime, setEvEndTime] = useState('10:00');
  const [evCategory, setEvCategory] = useState('Deep Work');
  const [evColor, setEvColor] = useState('#3B6E52');
  const [evDescription, setEvDescription] = useState('');
  const [evProjectId, setEvProjectId] = useState('');
  const [evTaskId, setEvTaskId] = useState('');
  const [savingEvent, setSavingEvent] = useState(false);
  const [confirmDeleteEvent, setConfirmDeleteEvent] =
    useState<CalendarEvent | null>(null);
  const [deletingEvent, setDeletingEvent] = useState(false);

  useEffect(() => {
    if (typeof navParams.date === 'string' && navParams.date) {
      setSelectedDate(navParams.date);
    }
  }, [navParams.date]);

  const anchorDt = useMemo(() => parseLocalDate(selectedDate), [selectedDate]);
  const monthGrid = useMemo(
    () => getMonthGrid(anchorDt.getFullYear(), anchorDt.getMonth(), 1),
    [anchorDt],
  );
  const weekDays = useMemo(() => getWeekDays(selectedDate), [selectedDate]);

  const queryRange = useMemo(() => {
    if (viewMode === 'month') {
      return {
        start: monthGrid[0].date,
        end: monthGrid[monthGrid.length - 1].date,
      };
    }
    if (viewMode === 'week') {
      return {
        start: weekDays[0],
        end: weekDays[6],
      };
    }
    return {
      start: selectedDate,
      end: selectedDate,
    };
  }, [monthGrid, selectedDate, viewMode, weekDays]);

  const loadCalendar = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const [unified, projList, taskList] = await Promise.all([
          api.get<UnifiedCalendarData>('/api/calendar/unified', queryRange),
          api.get<Project[]>('/api/projects').catch(() => [] as Project[]),
          api.get<Task[]>('/api/tasks', { flat: 'true' }).catch(() => [] as Task[]),
        ]);
        setData(unified);
        setProjects(projList);
        setAllTasks(taskList);
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.message : 'Failed to load calendar';
        setError(msg);
        if (!silent) toast(msg, 'error');
      } finally {
        setLoading(false);
      }
    },
    [queryRange, toast],
  );

  useEffect(() => {
    void loadCalendar(Boolean(data));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryRange.start, queryRange.end, refreshKey]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    if (!data) return map;
    for (const ev of data.events) {
      const list = map.get(ev.eventDate) || [];
      list.push(ev);
      map.set(ev.eventDate, list);
    }
    for (const [k, list] of map.entries()) {
      list.sort((a, b) => {
        if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
        return (a.startTime || '').localeCompare(b.startTime || '');
      });
      map.set(k, list);
    }
    return map;
  }, [data]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, Task[]>();
    if (!data) return map;
    for (const t of data.tasks) {
      if (!t.dueDate) continue;
      const list = map.get(t.dueDate) || [];
      list.push(t);
      map.set(t.dueDate, list);
    }
    return map;
  }, [data]);

  const milestonesByDate = useMemo(() => {
    const map = new Map<
      string,
      Array<Milestone & { projectTitle?: string; projectColor?: string }>
    >();
    if (!data) return map;
    for (const ms of data.milestones) {
      if (!ms.dueDate) continue;
      const list = map.get(ms.dueDate) || [];
      list.push(ms);
      map.set(ms.dueDate, list);
    }
    return map;
  }, [data]);

  const diaryByDate = useMemo(() => {
    const map = new Map<
      string,
      UnifiedCalendarData['diaryEntries'][number]
    >();
    if (!data) return map;
    for (const d of data.diaryEntries) {
      map.set(d.entryDate, d);
    }
    return map;
  }, [data]);

  const handleNavigateRange = (direction: -1 | 0 | 1) => {
    if (direction === 0) {
      setSelectedDate(todayStr());
      return;
    }
    if (viewMode === 'month') {
      const target = new Date(
        anchorDt.getFullYear(),
        anchorDt.getMonth() + direction,
        1,
      );
      const y = target.getFullYear();
      const m = String(target.getMonth() + 1).padStart(2, '0');
      setSelectedDate(`${y}-${m}-01`);
    } else if (viewMode === 'week') {
      setSelectedDate(addDays(selectedDate, direction * 7));
    } else {
      setSelectedDate(addDays(selectedDate, direction));
    }
  };

  const rangeLabel = useMemo(() => {
    if (viewMode === 'month') {
      return anchorDt.toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric',
      });
    }
    if (viewMode === 'week') {
      const startDt = parseLocalDate(weekDays[0]);
      const endDt = parseLocalDate(weekDays[6]);
      const startFmt = startDt.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      });
      const endFmt = endDt.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      return `${startFmt} – ${endFmt}`;
    }
    return anchorDt.toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  }, [anchorDt, viewMode, weekDays]);

  const openCreateEventModal = (date = selectedDate, startHour?: number) => {
    setEditingEvent(null);
    setEvTitle('');
    setEvDate(date);
    setEvAllDay(false);
    if (typeof startHour === 'number') {
      setEvStartTime(`${String(startHour).padStart(2, '0')}:00`);
      setEvEndTime(`${String(Math.min(23, startHour + 1)).padStart(2, '0')}:00`);
    } else {
      setEvStartTime('09:00');
      setEvEndTime('10:00');
    }
    setEvCategory('Deep Work');
    setEvColor('#3B6E52');
    setEvDescription('');
    setEvProjectId('');
    setEvTaskId('');
    setEventModalOpen(true);
  };

  const openEditEventModal = (ev: CalendarEvent) => {
    setEditingEvent(ev);
    setEvTitle(ev.title);
    setEvDate(ev.eventDate);
    setEvAllDay(ev.allDay);
    setEvStartTime(ev.startTime || '09:00');
    setEvEndTime(ev.endTime || '10:00');
    setEvCategory(ev.category || 'Deep Work');
    setEvColor(ev.color || '#3B6E52');
    setEvDescription(ev.description || '');
    setEvProjectId(ev.projectId || '');
    setEvTaskId(ev.taskId || '');
    setEventModalOpen(true);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = evTitle.trim();
    if (!cleanTitle) {
      toast('Time block title is required', 'warning');
      return;
    }
    setSavingEvent(true);
    try {
      const payload = {
        title: cleanTitle,
        description: evDescription.trim(),
        eventDate: evDate,
        allDay: evAllDay,
        startTime: evAllDay ? null : evStartTime || null,
        endTime: evAllDay ? null : evEndTime || null,
        category: evCategory.trim() || 'Focus',
        color: evColor,
        projectId: evProjectId || null,
        taskId: evTaskId || null,
      };
      if (editingEvent) {
        await api.patch<CalendarEvent>(
          `/api/calendar/events/${editingEvent.id}`,
          payload,
        );
        toast('Time block updated', 'success');
      } else {
        await api.post<CalendarEvent>('/api/calendar/events', payload);
        toast('Time block scheduled', 'success');
      }
      setEventModalOpen(false);
      await loadCalendar(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not save time block',
        'error',
      );
    } finally {
      setSavingEvent(false);
    }
  };

  const handleDeleteEvent = async () => {
    if (!confirmDeleteEvent) return;
    setDeletingEvent(true);
    try {
      await api.delete(`/api/calendar/events/${confirmDeleteEvent.id}`);
      toast('Time block removed', 'success');
      setConfirmDeleteEvent(null);
      setEventModalOpen(false);
      await loadCalendar(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Failed to delete time block',
        'error',
      );
    } finally {
      setDeletingEvent(false);
    }
  };

  const handleToggleDueTask = async (task: Task) => {
    const nextStatus = task.status === 'done' ? 'todo' : 'done';
    try {
      await api.patch<Task>(`/api/tasks/${task.id}`, { status: nextStatus });
      toast(
        nextStatus === 'done' ? 'Task completed' : 'Task reopened',
        nextStatus === 'done' ? 'success' : 'default',
      );
      await loadCalendar(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Failed to update task',
        'error',
      );
    }
  };

  const selectedDayEvents = eventsByDate.get(selectedDate) || [];
  const selectedDayTasks = tasksByDate.get(selectedDate) || [];
  const selectedDayMilestones = milestonesByDate.get(selectedDate) || [];
  const selectedDayDiary = diaryByDate.get(selectedDate) || null;

  const today = todayStr();

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-ink tracking-tight">
              Calendar
            </h1>
            <p className="text-xs text-muted mt-0.5">
              Time blocks, due tasks, project milestones, and daily reflections.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Date Navigator */}
          <div className="inline-flex items-center rounded-lg border border-hairline bg-surface p-0.5">
            <IconButton
              label="Previous period"
              size="sm"
              onClick={() => handleNavigateRange(-1)}
            >
              <ChevronLeft className="w-4 h-4" />
            </IconButton>
            <button
              type="button"
              onClick={() => handleNavigateRange(0)}
              className="px-2.5 h-7 text-xs font-medium text-ink hover:bg-sidebar rounded-md transition-colors"
            >
              Today
            </button>
            <IconButton
              label="Next period"
              size="sm"
              onClick={() => handleNavigateRange(1)}
            >
              <ChevronRight className="w-4 h-4" />
            </IconButton>
          </div>

          <span className="text-sm font-semibold text-ink min-w-[160px] text-center">
            {rangeLabel}
          </span>

          <Tabs
            variant="pill"
            size="sm"
            value={viewMode}
            onChange={(v) => setViewMode(v as CalendarMode)}
            items={[
              { id: 'month', label: 'Month' },
              { id: 'week', label: 'Week' },
              { id: 'day', label: 'Day' },
            ]}
          />

          <Button
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => openCreateEventModal(selectedDate)}
          >
            Add Time Block
          </Button>
        </div>
      </div>

      {loading && !data ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8">
            <SkeletonCard rows={8} />
          </div>
          <div className="lg:col-span-4">
            <SkeletonCard rows={5} />
          </div>
        </div>
      ) : error && !data ? (
        <EmptyState
          title="Could not load calendar"
          description={error}
          action={
            <Button
              size="sm"
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void loadCalendar(false)}
            >
              Retry
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Calendar Surface */}
          <div className="lg:col-span-8 xl:col-span-9">
            {viewMode === 'month' ? (
              <Card padding="none" className="overflow-hidden">
                {/* Weekday Header */}
                <div className="grid grid-cols-7 border-b border-hairline bg-sidebar/50">
                  {WEEKDAY_LABELS.map((day) => (
                    <div
                      key={day}
                      className="px-2 py-2 text-center text-[11px] font-semibold uppercase tracking-wider text-muted"
                    >
                      {day}
                    </div>
                  ))}
                </div>

                {/* 6x7 Month Cells */}
                <div className="grid grid-cols-7 divide-x divide-y divide-hairline">
                  {monthGrid.map((cell) => {
                    const dayEvents = eventsByDate.get(cell.date) || [];
                    const dayTasks = tasksByDate.get(cell.date) || [];
                    const dayMilestones = milestonesByDate.get(cell.date) || [];
                    const dayDiary = diaryByDate.get(cell.date);
                    const isSelected = cell.date === selectedDate;

                    const combinedPills: Array<{
                      key: string;
                      label: string;
                      color: string;
                      kind: 'event' | 'task' | 'milestone';
                      done?: boolean;
                    }> = [
                      ...dayEvents.map((ev) => ({
                        key: `ev-${ev.id}`,
                        label: ev.allDay
                          ? ev.title
                          : `${ev.startTime || ''} ${ev.title}`.trim(),
                        color: ev.color || '#2D5DA8',
                        kind: 'event' as const,
                      })),
                      ...dayTasks.map((t) => ({
                        key: `tk-${t.id}`,
                        label: t.title,
                        color: t.projectColor || '#6B6A65',
                        kind: 'task' as const,
                        done: t.status === 'done',
                      })),
                      ...dayMilestones.map((ms) => ({
                        key: `ms-${ms.id}`,
                        label: ms.title,
                        color: ms.projectColor || '#B85A3A',
                        kind: 'milestone' as const,
                        done: ms.completed,
                      })),
                    ];

                    const visiblePills = combinedPills.slice(0, 3);
                    const overflowCount = Math.max(
                      0,
                      combinedPills.length - visiblePills.length,
                    );

                    return (
                      <button
                        key={cell.date}
                        type="button"
                        onClick={() => setSelectedDate(cell.date)}
                        className={cn(
                          'min-h-[104px] p-1.5 sm:p-2 text-left flex flex-col gap-1 transition-colors focus:outline-none',
                          !cell.inMonth && 'bg-sidebar/30 text-muted/60',
                          isSelected
                            ? 'bg-accent-soft/45 ring-1 ring-inset ring-accent/50'
                            : 'hover:bg-sidebar/40',
                        )}
                      >
                        <div className="flex items-center justify-between gap-1 w-full">
                          <span
                            className={cn(
                              'w-6 h-6 rounded-full inline-flex items-center justify-center text-xs font-medium tabular-nums',
                              cell.isToday
                                ? 'bg-accent text-accent-fg font-semibold'
                                : cell.inMonth
                                  ? 'text-ink'
                                  : 'text-muted/60',
                            )}
                          >
                            {cell.day}
                          </span>
                          {dayDiary && (
                            <span
                              title={`Diary mood: ${MOOD_DOT_COLORS[dayDiary.mood].label}`}
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{
                                backgroundColor:
                                  MOOD_DOT_COLORS[dayDiary.mood].color,
                              }}
                            />
                          )}
                        </div>

                        <div className="space-y-1 w-full overflow-hidden">
                          {visiblePills.map((item) => (
                            <div
                              key={item.key}
                              className={cn(
                                'px-1.5 py-0.5 rounded text-[10px] leading-tight truncate flex items-center gap-1',
                                item.kind === 'event'
                                  ? 'text-white font-medium'
                                  : 'bg-sidebar border border-hairline text-ink/90',
                                item.done && 'line-through opacity-60',
                              )}
                              style={
                                item.kind === 'event'
                                  ? { backgroundColor: item.color }
                                  : undefined
                              }
                            >
                              {item.kind !== 'event' && (
                                <span
                                  className="w-1.5 h-1.5 rounded-full shrink-0"
                                  style={{ backgroundColor: item.color }}
                                />
                              )}
                              <span className="truncate">{item.label}</span>
                            </div>
                          ))}
                          {overflowCount > 0 && (
                            <div className="text-[10px] text-muted px-1 tabular-nums">
                              +{overflowCount} more
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </Card>
            ) : viewMode === 'week' ? (
              /* ---------------- WEEK VIEW ---------------- */
              <Card padding="none" className="overflow-hidden">
                <div className="overflow-x-auto">
                  <div className="min-w-[700px]">
                    {/* Week Day Headers */}
                    <div className="grid grid-cols-[56px_repeat(7,1fr)] border-b border-hairline bg-sidebar/50">
                      <div className="p-2 text-[10px] text-muted uppercase tracking-wider flex items-end justify-center">
                        Time
                      </div>
                      {weekDays.map((dayStr) => {
                        const dt = parseLocalDate(dayStr);
                        const isToday = dayStr === today;
                        const isSel = dayStr === selectedDate;
                        const diary = diaryByDate.get(dayStr);
                        const dayTaskCount = (tasksByDate.get(dayStr) || [])
                          .length;
                        const dayMsCount = (milestonesByDate.get(dayStr) || [])
                          .length;

                        return (
                          <button
                            key={dayStr}
                            type="button"
                            onClick={() => setSelectedDate(dayStr)}
                            className={cn(
                              'p-2 border-l border-hairline text-left transition-colors',
                              isSel
                                ? 'bg-accent-soft/50'
                                : 'hover:bg-sidebar/70',
                            )}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[11px] font-medium text-muted">
                                {dt.toLocaleDateString(undefined, {
                                  weekday: 'short',
                                })}
                              </span>
                              {diary && (
                                <span
                                  title={`Mood: ${diary.mood}`}
                                  className="w-2 h-2 rounded-full"
                                  style={{
                                    backgroundColor:
                                      MOOD_DOT_COLORS[diary.mood].color,
                                  }}
                                />
                              )}
                            </div>
                            <div className="flex items-center justify-between mt-0.5">
                              <span
                                className={cn(
                                  'w-6 h-6 rounded-full inline-flex items-center justify-center text-xs font-semibold tabular-nums',
                                  isToday
                                    ? 'bg-accent text-accent-fg'
                                    : 'text-ink',
                                )}
                              >
                                {dt.getDate()}
                              </span>
                              {(dayTaskCount > 0 || dayMsCount > 0) && (
                                <span className="text-[10px] text-muted tabular-nums">
                                  {dayTaskCount + dayMsCount} due
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Hourly Grid */}
                    <div className="relative grid grid-cols-[56px_repeat(7,1fr)]">
                      {/* Hour labels */}
                      <div className="divide-y divide-hairline bg-canvas/40">
                        {Array.from(
                          { length: END_HOUR - START_HOUR },
                          (_, i) => START_HOUR + i,
                        ).map((hr) => (
                          <div
                            key={hr}
                            style={{ height: HOUR_HEIGHT }}
                            className="pr-2 pt-1 text-right text-[10px] text-muted tabular-nums"
                          >
                            {String(hr).padStart(2, '0')}:00
                          </div>
                        ))}
                      </div>

                      {/* 7 Day Columns */}
                      {weekDays.map((dayStr) => {
                        const timedEvents = (
                          eventsByDate.get(dayStr) || []
                        ).filter((e) => !e.allDay && e.startTime);
                        return (
                          <div
                            key={dayStr}
                            className={cn(
                              'relative border-l border-hairline',
                              dayStr === selectedDate && 'bg-accent-soft/15',
                            )}
                          >
                            {Array.from(
                              { length: END_HOUR - START_HOUR },
                              (_, i) => START_HOUR + i,
                            ).map((hr) => (
                              <button
                                key={hr}
                                type="button"
                                aria-label={`Add block on ${dayStr} at ${hr}:00`}
                                onClick={() => {
                                  setSelectedDate(dayStr);
                                  openCreateEventModal(dayStr, hr);
                                }}
                                style={{ height: HOUR_HEIGHT }}
                                className="w-full block border-b border-hairline/70 hover:bg-sidebar/50 transition-colors"
                              />
                            ))}

                            {/* Positioned Time Blocks */}
                            {timedEvents.map((ev) => {
                              const startMin = timeToMinutes(ev.startTime);
                              if (startMin === null) return null;
                              const endMin =
                                timeToMinutes(ev.endTime) ?? startMin + 60;
                              const topPx = Math.max(
                                0,
                                ((startMin - START_HOUR * 60) / 60) *
                                  HOUR_HEIGHT,
                              );
                              const heightPx = Math.max(
                                24,
                                ((Math.max(30, endMin - startMin)) / 60) *
                                  HOUR_HEIGHT,
                              );

                              return (
                                <button
                                  key={ev.id}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedDate(dayStr);
                                    openEditEventModal(ev);
                                  }}
                                  style={{
                                    top: topPx + 1,
                                    height: heightPx - 2,
                                    backgroundColor: ev.color || '#2D5DA8',
                                  }}
                                  className="absolute left-1 right-1 rounded-md px-1.5 py-1 text-left text-white shadow-subtle overflow-hidden hover:opacity-95 transition-opacity"
                                >
                                  <div className="text-[10px] font-semibold truncate">
                                    {ev.title}
                                  </div>
                                  <div className="text-[9px] opacity-85 tabular-nums truncate">
                                    {ev.startTime}
                                    {ev.endTime ? `–${ev.endTime}` : ''}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </Card>
            ) : (
              /* ---------------- DAY VIEW ---------------- */
              <Card padding="none" className="overflow-hidden">
                <div className="px-4 py-3 border-b border-hairline bg-sidebar/50 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CalendarIcon className="w-4 h-4 text-muted" />
                    <span className="text-sm font-semibold text-ink">
                      {formatDate(selectedDate)}
                    </span>
                    {selectedDate === today && (
                      <Badge variant="accent" size="sm">
                        Today
                      </Badge>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<Plus className="w-3.5 h-3.5" />}
                    onClick={() => openCreateEventModal(selectedDate)}
                  >
                    Add Block
                  </Button>
                </div>

                <div className="relative grid grid-cols-[64px_1fr]">
                  <div className="divide-y divide-hairline bg-canvas/40">
                    {Array.from(
                      { length: END_HOUR - START_HOUR },
                      (_, i) => START_HOUR + i,
                    ).map((hr) => (
                      <div
                        key={hr}
                        style={{ height: HOUR_HEIGHT }}
                        className="pr-3 pt-1.5 text-right text-xs text-muted tabular-nums"
                      >
                        {String(hr).padStart(2, '0')}:00
                      </div>
                    ))}
                  </div>

                  <div className="relative border-l border-hairline">
                    {Array.from(
                      { length: END_HOUR - START_HOUR },
                      (_, i) => START_HOUR + i,
                    ).map((hr) => (
                      <button
                        key={hr}
                        type="button"
                        onClick={() => openCreateEventModal(selectedDate, hr)}
                        style={{ height: HOUR_HEIGHT }}
                        className="w-full block border-b border-hairline/70 hover:bg-sidebar/40 transition-colors text-left px-3 text-[11px] text-transparent hover:text-muted"
                      >
                        + Click to schedule {String(hr).padStart(2, '0')}:00
                      </button>
                    ))}

                    {selectedDayEvents
                      .filter((ev) => !ev.allDay && ev.startTime)
                      .map((ev) => {
                        const startMin = timeToMinutes(ev.startTime);
                        if (startMin === null) return null;
                        const endMin =
                          timeToMinutes(ev.endTime) ?? startMin + 60;
                        const topPx = Math.max(
                          0,
                          ((startMin - START_HOUR * 60) / 60) * HOUR_HEIGHT,
                        );
                        const heightPx = Math.max(
                          32,
                          (Math.max(30, endMin - startMin) / 60) * HOUR_HEIGHT,
                        );
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditEventModal(ev);
                            }}
                            style={{
                              top: topPx + 2,
                              height: heightPx - 4,
                              backgroundColor: ev.color || '#2D5DA8',
                            }}
                            className="absolute left-2 right-2 rounded-lg px-3 py-1.5 text-left text-white shadow-card overflow-hidden hover:opacity-95"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold truncate">
                                {ev.title}
                              </span>
                              <span className="text-[11px] opacity-90 tabular-nums shrink-0">
                                {ev.startTime}
                                {ev.endTime ? ` – ${ev.endTime}` : ''}
                              </span>
                            </div>
                            {ev.description && heightPx >= 48 && (
                              <p className="text-[11px] opacity-85 truncate mt-0.5">
                                {ev.description}
                              </p>
                            )}
                          </button>
                        );
                      })}
                  </div>
                </div>
              </Card>
            )}
          </div>

          {/* Selected Day Agenda Panel */}
          <Card className="lg:col-span-4 xl:col-span-3 space-y-4">
            <CardHeader className="mb-0 pb-3 border-b border-hairline">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                  Day Agenda
                </div>
                <CardTitle className="text-base mt-0.5">
                  {parseLocalDate(selectedDate).toLocaleDateString(undefined, {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                  })}
                </CardTitle>
              </div>
              {selectedDate === today && (
                <Badge variant="accent" size="sm">
                  Today
                </Badge>
              )}
            </CardHeader>

            <CardContent className="space-y-4">
              {/* Quick Actions */}
              <div className="flex flex-col gap-2">
                <Button
                  size="sm"
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() => openCreateEventModal(selectedDate)}
                  className="w-full"
                >
                  Add Time Block
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<BookOpen className="w-3.5 h-3.5" />}
                  onClick={() =>
                    navigate('diary', { diaryDate: selectedDate })
                  }
                  className="w-full"
                >
                  Open Diary for Date
                </Button>
              </div>

              {/* Diary Mood Summary */}
              {selectedDayDiary && (
                <div className="rounded-lg border border-hairline bg-canvas/60 p-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{
                        backgroundColor:
                          MOOD_DOT_COLORS[selectedDayDiary.mood].color,
                      }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-ink truncate">
                        {selectedDayDiary.title || 'Diary Entry'}
                      </div>
                      <div className="text-[11px] text-muted">
                        Mood: {MOOD_DOT_COLORS[selectedDayDiary.mood].label} ·
                        Energy {selectedDayDiary.energy}/5
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Time Blocks */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                  Time Blocks ({selectedDayEvents.length})
                </div>
                {selectedDayEvents.length === 0 ? (
                  <p className="text-xs text-muted">
                    No time blocks scheduled.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedDayEvents.map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => openEditEventModal(ev)}
                        className="w-full text-left rounded-lg border border-hairline bg-canvas/50 hover:bg-sidebar/70 p-2.5 flex items-start gap-2.5 transition-colors"
                      >
                        <span
                          className="w-1.5 h-8 rounded-full shrink-0 mt-0.5"
                          style={{ backgroundColor: ev.color || '#2D5DA8' }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-ink truncate">
                            {ev.title}
                          </div>
                          <div className="text-[11px] text-muted tabular-nums flex items-center gap-1 mt-0.5">
                            <Clock className="w-3 h-3" />
                            <span>
                              {ev.allDay
                                ? 'All day'
                                : `${ev.startTime || '--:--'}${ev.endTime ? ` – ${ev.endTime}` : ''}`}
                            </span>
                            {ev.category && <span>· {ev.category}</span>}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Tasks Due */}
              <div className="space-y-2 pt-2 border-t border-hairline">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                  Tasks Due ({selectedDayTasks.length})
                </div>
                {selectedDayTasks.length === 0 ? (
                  <p className="text-xs text-muted">No tasks due on this day.</p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedDayTasks.map((t) => {
                      const done = t.status === 'done';
                      return (
                        <div
                          key={t.id}
                          className="flex items-start gap-2 rounded-lg border border-hairline bg-canvas/40 px-2.5 py-2"
                        >
                          <button
                            type="button"
                            onClick={() => void handleToggleDueTask(t)}
                            className={cn(
                              'mt-0.5 w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0',
                              done
                                ? 'bg-accent border-accent text-accent-fg'
                                : 'border-muted/50 bg-surface',
                            )}
                          >
                            {done && <Check className="w-2.5 h-2.5 stroke-[2.5]" />}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              navigate('tasks', { taskId: t.id })
                            }
                            className={cn(
                              'text-left text-xs font-medium leading-snug hover:text-accent flex-1',
                              done ? 'line-through text-muted' : 'text-ink',
                            )}
                          >
                            {t.title}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Milestones */}
              {selectedDayMilestones.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-hairline">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                    Milestones ({selectedDayMilestones.length})
                  </div>
                  <div className="space-y-1.5">
                    {selectedDayMilestones.map((ms) => (
                      <button
                        key={ms.id}
                        type="button"
                        onClick={() =>
                          navigate('projects', { projectId: ms.projectId })
                        }
                        className="w-full text-left flex items-start gap-2 rounded-lg border border-hairline bg-canvas/40 hover:bg-sidebar/70 px-2.5 py-2 transition-colors"
                      >
                        <Target
                          className="w-3.5 h-3.5 shrink-0 mt-0.5"
                          style={{ color: ms.projectColor || '#B85A3A' }}
                        />
                        <div className="min-w-0">
                          <div
                            className={cn(
                              'text-xs font-medium truncate',
                              ms.completed
                                ? 'line-through text-muted'
                                : 'text-ink',
                            )}
                          >
                            {ms.title}
                          </div>
                          {ms.projectTitle && (
                            <div className="text-[10px] text-muted truncate">
                              {ms.projectTitle}
                            </div>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Create / Edit Time Block Modal */}
      <Modal
        open={eventModalOpen}
        onClose={() => setEventModalOpen(false)}
        title={editingEvent ? 'Edit Time Block' : 'Add Time Block'}
        description="Reserve calm, protected blocks on your calendar."
        size="md"
        footer={
          <div className="flex items-center justify-between w-full gap-2">
            <div>
              {editingEvent && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-red-600 hover:text-red-700 dark:text-red-400"
                  leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                  onClick={() => setConfirmDeleteEvent(editingEvent)}
                >
                  Delete
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setEventModalOpen(false)}
                disabled={savingEvent}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                form="calendar-event-form"
                size="sm"
                loading={savingEvent}
              >
                {editingEvent ? 'Save Block' : 'Create Block'}
              </Button>
            </div>
          </div>
        }
      >
        <form
          id="calendar-event-form"
          onSubmit={(e) => void handleSaveEvent(e)}
          className="space-y-4"
        >
          <Input
            label="Title"
            value={evTitle}
            onChange={(e) => setEvTitle(e.target.value)}
            placeholder="e.g. Deep Work: Architecture Review"
            autoFocus
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Date"
              type="date"
              value={evDate}
              onChange={(e) => setEvDate(e.target.value)}
              required
            />

            <Select
              label="Category"
              value={evCategory}
              onChange={(e) => setEvCategory(e.target.value)}
              options={EVENT_CATEGORIES.map((c) => ({ value: c, label: c }))}
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer select-none">
            <input
              type="checkbox"
              checked={evAllDay}
              onChange={(e) => setEvAllDay(e.target.checked)}
              className="rounded border-hairline text-accent focus:ring-accent"
            />
            <span>All-day block</span>
          </label>

          {!evAllDay && (
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Start Time"
                type="time"
                value={evStartTime}
                onChange={(e) => setEvStartTime(e.target.value)}
              />
              <Input
                label="End Time"
                type="time"
                value={evEndTime}
                onChange={(e) => setEvEndTime(e.target.value)}
              />
            </div>
          )}

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-ink/90 block">Color</span>
            <div className="flex items-center gap-2">
              {EVENT_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  title={c.label}
                  aria-label={c.label}
                  onClick={() => setEvColor(c.value)}
                  className={cn(
                    'w-6 h-6 rounded-full border-2 transition-transform',
                    evColor === c.value
                      ? 'border-ink scale-110'
                      : 'border-transparent hover:scale-105',
                  )}
                  style={{ backgroundColor: c.value }}
                />
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Linked Project (optional)"
              value={evProjectId}
              onChange={(e) => setEvProjectId(e.target.value)}
            >
              <option value="">None</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </Select>

            <Select
              label="Linked Task (optional)"
              value={evTaskId}
              onChange={(e) => setEvTaskId(e.target.value)}
            >
              <option value="">None</option>
              {allTasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </Select>
          </div>

          <Textarea
            label="Notes"
            value={evDescription}
            onChange={(e) => setEvDescription(e.target.value)}
            placeholder="Agenda, prep notes, or intention…"
            rows={2}
          />
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDeleteEvent)}
        onClose={() => setConfirmDeleteEvent(null)}
        onConfirm={handleDeleteEvent}
        title="Delete Time Block?"
        description={
          confirmDeleteEvent
            ? `Remove "${confirmDeleteEvent.title}" from ${confirmDeleteEvent.eventDate}?`
            : ''
        }
        confirmLabel="Delete Block"
        loading={deletingEvent}
      />
    </div>
  );
};
