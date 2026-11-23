import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Flame,
  FolderKanban,
  Inbox,
  Minus,
  PenLine,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Target,
} from 'lucide-react';
import type {
  DashboardData,
  DiaryMood,
  HabitWithStats,
  InboxItem,
  Note,
  Task,
  TaskPriority,
} from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api, ApiError } from '../../lib/api';
import {
  cn,
  formatDurationSeconds,
  formatMinutes,
  formatShortDate,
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
  EmptyState,
  SkeletonCard,
} from '../../components/ui';

type QuickCaptureMode = 'task' | 'inbox' | 'note';

const PRIORITY_STYLES: Record<
  TaskPriority,
  { label: string; dotClass: string; badgeVariant: 'danger' | 'warning' | 'accent' | 'muted' }
> = {
  urgent: {
    label: 'Urgent',
    dotClass: 'bg-red-500',
    badgeVariant: 'danger',
  },
  high: {
    label: 'High',
    dotClass: 'bg-amber-500',
    badgeVariant: 'warning',
  },
  medium: {
    label: 'Medium',
    dotClass: 'bg-sky-500',
    badgeVariant: 'accent',
  },
  low: {
    label: 'Low',
    dotClass: 'bg-muted/60',
    badgeVariant: 'muted',
  },
};

const MOOD_BADGES: Record<
  DiaryMood,
  { label: string; variant: 'success' | 'accent' | 'warning' | 'muted' | 'danger' }
> = {
  great: { label: 'Great', variant: 'success' },
  good: { label: 'Good', variant: 'accent' },
  okay: { label: 'Okay', variant: 'warning' },
  low: { label: 'Low', variant: 'muted' },
  rough: { label: 'Rough', variant: 'danger' },
};

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatTodayHeader(dateStr: string): string {
  const dt = parseLocalDate(dateStr);
  return dt.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

function stripMarkdownPreview(markdown: string): string {
  return markdown
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/^---+\s*$/gm, '')
    .replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`>~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const TodayView: React.FC = () => {
  const {
    settings,
    updateSettings,
    navigate,
    timer,
    toast,
    refreshKey,
    triggerRefresh,
    inboxCount,
    setInboxCount,
  } = useApp();

  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Editable One Thing Today intention
  const [editingIntention, setEditingIntention] = useState<boolean>(false);
  const [intentionDraft, setIntentionDraft] = useState<string>('');
  const [savingIntention, setSavingIntention] = useState<boolean>(false);

  // Quick capture bar
  const [captureMode, setCaptureMode] = useState<QuickCaptureMode>('task');
  const [captureText, setCaptureText] = useState<string>('');
  const [capturing, setCapturing] = useState<boolean>(false);

  // Pending task/habit mutation IDs to prevent double clicks
  const [busyTaskIds, setBusyTaskIds] = useState<Set<string>>(new Set());
  const [busyHabitIds, setBusyHabitIds] = useState<Set<string>>(new Set());

  const fetchDashboard = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await api.get<DashboardData>('/api/dashboard');
        setData(res);
        setInboxCount(res.inboxCount);
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.message : 'Unable to load today overview';
        setError(msg);
        if (!silent) {
          toast(msg, 'error');
        }
      } finally {
        setLoading(false);
      }
    },
    [setInboxCount, toast],
  );

  useEffect(() => {
    void fetchDashboard(Boolean(data));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const activeToday = data?.today || todayStr();

  const effectiveIntention = useMemo(() => {
    if (settings.dailyIntentionDate === activeToday && settings.dailyIntention) {
      return settings.dailyIntention;
    }
    if (data?.dailyIntentionDate === activeToday && data?.dailyIntention) {
      return data.dailyIntention;
    }
    return '';
  }, [
    activeToday,
    data?.dailyIntention,
    data?.dailyIntentionDate,
    settings.dailyIntention,
    settings.dailyIntentionDate,
  ]);

  useEffect(() => {
    if (!editingIntention) {
      setIntentionDraft(effectiveIntention);
    }
  }, [editingIntention, effectiveIntention]);

  const handleSaveIntention = async () => {
    const trimmed = intentionDraft.trim();
    setSavingIntention(true);
    try {
      await updateSettings({
        dailyIntention: trimmed,
        dailyIntentionDate: activeToday,
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              dailyIntention: trimmed,
              dailyIntentionDate: activeToday,
            }
          : prev,
      );
      setEditingIntention(false);
      toast(trimmed ? 'Daily intention updated' : 'Daily intention cleared', 'success');
    } catch {
      toast('Could not save daily intention', 'error');
    } finally {
      setSavingIntention(false);
    }
  };

  const handleQuickCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = captureText.trim();
    if (!text || capturing) return;

    setCapturing(true);
    try {
      if (captureMode === 'task') {
        await api.post<Task>('/api/tasks', {
          title: text,
          status: 'todo',
          priority: 'medium',
          quadrant: 'do',
          dueDate: activeToday,
        });
        toast('Task added for today', 'success');
      } else if (captureMode === 'inbox') {
        await api.post<InboxItem>('/api/inbox', {
          content: text,
          source: 'today_capture',
        });
        setInboxCount(inboxCount + 1);
        toast('Captured to Inbox', 'success');
      } else {
        await api.post<Note>('/api/notes', {
          title: text,
          content: `# ${text}\n\n`,
          folder: 'General',
        });
        toast('Quick note created', 'success');
      }
      setCaptureText('');
      triggerRefresh();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Quick capture failed';
      toast(msg, 'error');
    } finally {
      setCapturing(false);
    }
  };

  const handleToggleTask = async (task: Task) => {
    if (busyTaskIds.has(task.id)) return;
    const nextStatus = task.status === 'done' ? 'todo' : 'done';
    setBusyTaskIds((prev) => new Set(prev).add(task.id));

    const updateList = (list: Task[]) =>
      list.map((t) =>
        t.id === task.id
          ? {
              ...t,
              status: nextStatus as Task['status'],
              completedAt: nextStatus === 'done' ? new Date().toISOString() : null,
            }
          : t,
      );

    setData((prev) =>
      prev
        ? {
            ...prev,
            todayTasks: updateList(prev.todayTasks),
            overdueTasks: updateList(prev.overdueTasks),
          }
        : prev,
    );

    try {
      await api.patch<Task>(`/api/tasks/${task.id}`, { status: nextStatus });
      toast(
        nextStatus === 'done' ? `Completed "${task.title}"` : `Reopened "${task.title}"`,
        nextStatus === 'done' ? 'success' : 'default',
      );
      triggerRefresh();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Failed to update task';
      toast(msg, 'error');
      void fetchDashboard(true);
    } finally {
      setBusyTaskIds((prev) => {
        const next = new Set(prev);
        next.delete(task.id);
        return next;
      });
    }
  };

  const handleLogHabit = async (habit: HabitWithStats, nextCount: number) => {
    if (busyHabitIds.has(habit.id)) return;
    const clamped = Math.max(0, nextCount);
    setBusyHabitIds((prev) => new Set(prev).add(habit.id));

    setData((prev) =>
      prev
        ? {
            ...prev,
            todayHabits: prev.todayHabits.map((h) =>
              h.id === habit.id ? { ...h, todayCount: clamped } : h,
            ),
          }
        : prev,
    );

    try {
      const updated = await api.post<HabitWithStats>(`/api/habits/${habit.id}/log`, {
        date: activeToday,
        count: clamped,
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              todayHabits: prev.todayHabits.map((h) =>
                h.id === habit.id ? { ...h, ...updated } : h,
              ),
            }
          : prev,
      );
      triggerRefresh();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Could not log habit';
      toast(msg, 'error');
      void fetchDashboard(true);
    } finally {
      setBusyHabitIds((prev) => {
        const next = new Set(prev);
        next.delete(habit.id);
        return next;
      });
    }
  };

  if (loading && !data) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="space-y-2">
          <div className="h-8 w-64 rounded-lg bg-hairline/70 animate-pulse" />
          <div className="h-4 w-44 rounded-md bg-hairline/60 animate-pulse" />
        </div>
        <SkeletonCard rows={2} />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-5">
            <SkeletonCard rows={5} />
            <SkeletonCard rows={3} />
          </div>
          <div className="lg:col-span-5 space-y-5">
            <SkeletonCard rows={3} />
            <SkeletonCard rows={4} />
          </div>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
        <EmptyState
          icon={<AlertCircle className="w-5 h-5" />}
          title="Could not load your Today workspace"
          description={error}
          action={
            <Button
              size="sm"
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void fetchDashboard(false)}
            >
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  if (!data) return null;

  const greetingName = data.greetingName || settings.userName || 'there';
  const openTodayTasks = data.todayTasks.filter((t) => t.status !== 'done');
  const completedTodayCount = data.todayTasks.filter((t) => t.status === 'done').length;
  const completedHabitsCount = data.todayHabits.filter(
    (h) => h.todayCount >= h.targetPerDay,
  ).length;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header: Calm Greeting + Quick Metrics */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted">
            {formatTodayHeader(activeToday)}
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold text-ink tracking-tight mt-1">
            {getTimeGreeting()}, {greetingName}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('inbox')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-sidebar transition-colors"
          >
            <Inbox className="w-3.5 h-3.5 text-muted" />
            <span>Inbox</span>
            <span className="tabular-nums px-1.5 py-0.5 rounded-full bg-accent-soft text-accent text-[10px]">
              {inboxCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => navigate('focus')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-sidebar transition-colors"
          >
            <Clock className="w-3.5 h-3.5 text-accent" />
            <span className="tabular-nums">
              {formatMinutes(data.focusTodayMinutes)} focused
            </span>
          </button>
        </div>
      </header>

      {/* One Thing Today Banner */}
      <Card className="bg-surface border-hairline shadow-card">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-8 h-8 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0 mt-0.5">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                One Thing Today
              </div>
              {editingIntention ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSaveIntention();
                  }}
                  className="mt-1.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                >
                  <input
                    type="text"
                    autoFocus
                    value={intentionDraft}
                    onChange={(e) => setIntentionDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setEditingIntention(false);
                        setIntentionDraft(effectiveIntention);
                      }
                    }}
                    placeholder="What matters most today?"
                    className="flex-1 h-9 rounded-lg border border-hairline bg-canvas px-3 text-sm text-ink placeholder:text-muted/70 focus:outline-none focus:border-accent"
                  />
                  <div className="flex items-center gap-1.5">
                    <Button type="submit" size="sm" loading={savingIntention}>
                      Save
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditingIntention(false);
                        setIntentionDraft(effectiveIntention);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingIntention(true)}
                  className="mt-0.5 text-left group flex items-center gap-2 w-full"
                >
                  <span
                    className={cn(
                      'font-editorial text-lg leading-snug',
                      effectiveIntention ? 'text-ink' : 'text-muted italic',
                    )}
                  >
                    {effectiveIntention ||
                      'Set a single calm intention for today…'}
                  </span>
                  <PenLine className="w-3.5 h-3.5 text-muted opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                </button>
              )}
            </div>
          </div>
          {!editingIntention && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setEditingIntention(true)}
              className="self-start sm:self-center shrink-0"
            >
              Edit
            </Button>
          )}
        </div>
      </Card>

      {/* Quick-Capture Inline Bar */}
      <Card padding="sm" className="bg-surface">
        <form
          onSubmit={(e) => void handleQuickCapture(e)}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
        >
          <div
            role="group"
            aria-label="Capture mode"
            className="inline-flex items-center p-0.5 rounded-lg bg-sidebar border border-hairline shrink-0 self-start sm:self-auto"
          >
            {(
              [
                { id: 'task', label: 'Task', icon: <CheckCircle2 className="w-3 h-3" /> },
                { id: 'inbox', label: 'Inbox', icon: <Inbox className="w-3 h-3" /> },
                { id: 'note', label: 'Note', icon: <FileText className="w-3 h-3" /> },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setCaptureMode(pill.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors',
                  captureMode === pill.id
                    ? 'bg-surface text-ink shadow-subtle'
                    : 'text-muted hover:text-ink',
                )}
              >
                {pill.icon}
                <span>{pill.label}</span>
              </button>
            ))}
          </div>

          <input
            type="text"
            value={captureText}
            onChange={(e) => setCaptureText(e.target.value)}
            placeholder={
              captureMode === 'task'
                ? 'Add a task scheduled for today…'
                : captureMode === 'inbox'
                  ? 'Dump a quick thought into Inbox…'
                  : 'Create a quick note in General…'
            }
            className="flex-1 h-9 rounded-lg bg-canvas/70 border border-hairline px-3 text-sm text-ink placeholder:text-muted/70 focus:outline-none focus:border-accent"
          />

          <Button
            type="submit"
            size="md"
            loading={capturing}
            disabled={!captureText.trim()}
            leftIcon={<Plus className="w-3.5 h-3.5" />}
          >
            Capture
          </Button>
        </form>
      </Card>

      {/* Main 2-Column Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Overdue + Today Tasks & Active Projects */}
        <div className="lg:col-span-7 space-y-5">
          {/* Overdue Tasks */}
          {data.overdueTasks.length > 0 && (
            <Card className="border-amber-500/30">
              <CardHeader className="mb-2.5">
                <div className="flex items-center gap-2">
                  <CardTitle>Overdue</CardTitle>
                  <Badge variant="warning" className="tabular-nums">
                    {data.overdueTasks.length}
                  </Badge>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('tasks')}
                  className="text-xs text-muted hover:text-ink inline-flex items-center gap-1"
                >
                  <span>View all</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </CardHeader>
              <CardContent className="divide-y divide-hairline">
                {data.overdueTasks.map((task) => (
                  <TodayTaskRow
                    key={task.id}
                    task={task}
                    busy={busyTaskIds.has(task.id)}
                    isTimerActive={
                      timer.taskId === task.id && timer.status !== 'idle'
                    }
                    isOverdue
                    onToggle={() => void handleToggleTask(task)}
                    onStartFocus={() => timer.startTaskFocus(task)}
                    onOpen={() => navigate('tasks', { taskId: task.id })}
                  />
                ))}
              </CardContent>
            </Card>
          )}

          {/* Today Tasks */}
          <Card>
            <CardHeader className="mb-2.5">
              <div className="flex items-center gap-2">
                <CardTitle>Today’s Tasks</CardTitle>
                <Badge variant="default" className="tabular-nums">
                  {openTodayTasks.length} open
                  {completedTodayCount > 0 ? ` · ${completedTodayCount} done` : ''}
                </Badge>
              </div>
              <button
                type="button"
                onClick={() => navigate('tasks')}
                className="text-xs text-muted hover:text-ink inline-flex items-center gap-1"
              >
                <span>All tasks</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </CardHeader>
            <CardContent>
              {data.todayTasks.length === 0 ? (
                <EmptyState
                  compact
                  icon={<CheckCircle2 className="w-4 h-4" />}
                  title="Clear slate for today"
                  description="Use the quick capture bar above or pull tasks from your backlog."
                  action={
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => navigate('tasks')}
                    >
                      Browse Tasks
                    </Button>
                  }
                />
              ) : (
                <div className="divide-y divide-hairline">
                  {data.todayTasks.map((task) => (
                    <TodayTaskRow
                      key={task.id}
                      task={task}
                      busy={busyTaskIds.has(task.id)}
                      isTimerActive={
                        timer.taskId === task.id && timer.status !== 'idle'
                      }
                      onToggle={() => void handleToggleTask(task)}
                      onStartFocus={() => timer.startTaskFocus(task)}
                      onOpen={() => navigate('tasks', { taskId: task.id })}
                    />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Active Projects Pulse */}
          <Card>
            <CardHeader className="mb-3">
              <div className="flex items-center gap-2">
                <CardTitle>Active Projects</CardTitle>
                <Badge variant="muted" className="tabular-nums">
                  {data.activeProjects.length}
                </Badge>
              </div>
              <button
                type="button"
                onClick={() => navigate('projects')}
                className="text-xs text-muted hover:text-ink inline-flex items-center gap-1"
              >
                <span>All projects</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </CardHeader>
            <CardContent>
              {data.activeProjects.length === 0 ? (
                <EmptyState
                  compact
                  icon={<FolderKanban className="w-4 h-4" />}
                  title="No active projects"
                  description="Start a project to group milestones, tasks, and notes."
                  action={
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => navigate('projects')}
                    >
                      Open Projects
                    </Button>
                  }
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {data.activeProjects.map((project) => (
                    <button
                      key={project.id}
                      type="button"
                      onClick={() =>
                        navigate('projects', { projectId: project.id })
                      }
                      className="text-left rounded-xl border border-hairline bg-canvas/50 hover:bg-sidebar/70 hover:border-muted/40 p-3.5 transition-colors group"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: project.color || '#3B6E52' }}
                          />
                          <span className="text-sm font-medium text-ink truncate group-hover:text-accent transition-colors">
                            {project.title}
                          </span>
                        </div>
                        <span className="text-xs font-medium text-muted tabular-nums shrink-0">
                          {project.progress}%
                        </span>
                      </div>

                      <div className="mt-2.5 h-1.5 w-full rounded-full bg-hairline overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${Math.min(100, Math.max(0, project.progress))}%`,
                            backgroundColor: project.color || '#3B6E52',
                          }}
                        />
                      </div>

                      <div className="mt-2.5 flex items-center justify-between text-[11px] text-muted tabular-nums">
                        <span>
                          {project.completedTaskCount ?? 0}/
                          {project.taskCount ?? 0} tasks
                        </span>
                        {project.targetDate ? (
                          <span>Due {formatShortDate(project.targetDate)}</span>
                        ) : (
                          <span>{project.area}</span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Focus, Habits, Diary, Calendar & Milestones */}
        <div className="lg:col-span-5 space-y-5">
          {/* Focus Minutes Today Card */}
          <Card>
            <CardHeader className="mb-2">
              <div>
                <CardTitle>Focus Today</CardTitle>
                <p className="text-xs text-muted mt-0.5">
                  Deep work & Pomodoro sessions
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => navigate('focus')}
              >
                Focus Studio
              </Button>
            </CardHeader>
            <CardContent>
              <div className="flex items-baseline justify-between">
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-semibold text-ink tabular-nums">
                    {formatMinutes(data.focusTodayMinutes)}
                  </span>
                  <span className="text-xs text-muted tabular-nums">
                    across {data.focusSessionsToday}{' '}
                    {data.focusSessionsToday === 1 ? 'session' : 'sessions'}
                  </span>
                </div>
                {timer.status !== 'idle' && (
                  <Badge variant="accent" dot className="tabular-nums font-mono">
                    {timer.mode === 'stopwatch'
                      ? formatDurationSeconds(timer.elapsedSeconds)
                      : formatDurationSeconds(timer.secondsLeft)}
                  </Badge>
                )}
              </div>
              {timer.status !== 'idle' && (
                <div className="mt-3 pt-3 border-t border-hairline flex items-center justify-between gap-2 text-xs">
                  <span className="text-muted truncate">
                    Active: <strong className="text-ink">{timer.taskTitle || 'Focus Session'}</strong>
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        timer.status === 'running' ? timer.pause() : timer.resume()
                      }
                    >
                      {timer.status === 'running' ? 'Pause' : 'Resume'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void timer.complete()}
                      title="Finish & Log"
                    >
                      <Square className="w-3 h-3" />
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Today's Habits Check-In Pills */}
          <Card>
            <CardHeader className="mb-3">
              <div className="flex items-center gap-2">
                <CardTitle>Today’s Habits</CardTitle>
                {data.todayHabits.length > 0 && (
                  <Badge variant="default" className="tabular-nums">
                    {completedHabitsCount}/{data.todayHabits.length}
                  </Badge>
                )}
              </div>
              <button
                type="button"
                onClick={() => navigate('habits')}
                className="text-xs text-muted hover:text-ink inline-flex items-center gap-1"
              >
                <span>All habits</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </CardHeader>
            <CardContent>
              {data.todayHabits.length === 0 ? (
                <EmptyState
                  compact
                  title="No habits tracked yet"
                  description="Create daily rituals in Habits & Goals."
                  action={
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => navigate('habits')}
                    >
                      Set Up Habits
                    </Button>
                  }
                />
              ) : (
                <div className="space-y-2">
                  {data.todayHabits.map((habit) => {
                    const isDone = habit.todayCount >= habit.targetPerDay;
                    const isMulti = habit.targetPerDay > 1;
                    const busy = busyHabitIds.has(habit.id);

                    return (
                      <div
                        key={habit.id}
                        className={cn(
                          'flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors',
                          isDone
                            ? 'bg-accent-soft/60 border-accent/25'
                            : 'bg-canvas/40 border-hairline hover:bg-sidebar/50',
                        )}
                      >
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleLogHabit(
                              habit,
                              isDone ? 0 : habit.targetPerDay,
                            )
                          }
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        >
                          <span
                            className={cn(
                              'w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors',
                              isDone
                                ? 'border-transparent text-white'
                                : 'border-muted/40 bg-surface',
                            )}
                            style={
                              isDone
                                ? { backgroundColor: habit.color || '#3B6E52' }
                                : undefined
                            }
                          >
                            {isDone && <Check className="w-3 h-3 stroke-[2.5]" />}
                          </span>
                          <span
                            className={cn(
                              'text-sm font-medium truncate',
                              isDone ? 'text-ink' : 'text-ink/90',
                            )}
                          >
                            {habit.title}
                          </span>
                        </button>

                        <div className="flex items-center gap-2 shrink-0">
                          {isMulti && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busy || habit.todayCount <= 0}
                                onClick={() =>
                                  void handleLogHabit(habit, habit.todayCount - 1)
                                }
                                aria-label={`Decrease ${habit.title}`}
                                className="w-5 h-5 rounded border border-hairline bg-surface flex items-center justify-center text-muted hover:text-ink disabled:opacity-40"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="text-[11px] tabular-nums text-muted min-w-[3.5rem] text-center">
                                {habit.todayCount}/{habit.targetPerDay} {habit.unit}
                              </span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleLogHabit(habit, habit.todayCount + 1)
                                }
                                aria-label={`Increase ${habit.title}`}
                                className="w-5 h-5 rounded border border-hairline bg-surface flex items-center justify-center text-muted hover:text-ink disabled:opacity-40"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          )}

                          {habit.currentStreak > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-muted tabular-nums">
                              <Flame className="w-3 h-3 text-amber-500" />
                              {habit.currentStreak}d
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Today's Diary Preview Card */}
          <Card>
            <CardHeader className="mb-2.5">
              <div className="flex items-center gap-2">
                <CardTitle>Daily Diary</CardTitle>
                {data.todayDiary && (
                  <Badge variant={MOOD_BADGES[data.todayDiary.mood].variant}>
                    {MOOD_BADGES[data.todayDiary.mood].label}
                  </Badge>
                )}
              </div>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<BookOpen className="w-3.5 h-3.5" />}
                onClick={() => navigate('diary', { diaryDate: activeToday })}
              >
                {data.todayDiary ? 'Open Diary' : 'Write Entry'}
              </Button>
            </CardHeader>
            <CardContent>
              {data.todayDiary ? (
                <div className="space-y-2">
                  {data.todayDiary.title && (
                    <h4 className="font-editorial text-base font-medium text-ink">
                      {data.todayDiary.title}
                    </h4>
                  )}
                  <p className="font-editorial text-sm text-muted line-clamp-3 leading-relaxed">
                    {stripMarkdownPreview(data.todayDiary.content || '') ||
                      'Empty entry started for today.'}
                  </p>
                  <div className="flex items-center gap-3 text-[11px] text-muted tabular-nums pt-1">
                    <span>{data.todayDiary.wordCount} words</span>
                    <span>Energy {data.todayDiary.energy}/5</span>
                    {data.todayDiary.weather && (
                      <span>{data.todayDiary.weather}</span>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted leading-relaxed">
                  Take two quiet minutes to record your mood, gratitude, and key reflections for today.
                </p>
              )}
            </CardContent>
          </Card>

          {/* Today's Calendar Events & Upcoming Milestones */}
          <Card>
            <CardHeader className="mb-3">
              <CardTitle>Schedule & Milestones</CardTitle>
              <button
                type="button"
                onClick={() => navigate('calendar')}
                className="text-xs text-muted hover:text-ink inline-flex items-center gap-1"
              >
                <span>Calendar</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Today's Events */}
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-2">
                  Today’s Time Blocks
                </div>
                {data.todayEvents.length === 0 ? (
                  <p className="text-xs text-muted">
                    No time blocks scheduled for today.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {data.todayEvents.map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => navigate('calendar', { date: ev.eventDate })}
                        className="w-full text-left flex items-center gap-2.5 rounded-lg border border-hairline bg-canvas/40 hover:bg-sidebar/70 px-3 py-2 transition-colors"
                      >
                        <span
                          className="w-1 h-7 rounded-full shrink-0"
                          style={{ backgroundColor: ev.color || '#2D5DA8' }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-ink truncate">
                            {ev.title}
                          </div>
                          <div className="text-[11px] text-muted tabular-nums">
                            {ev.allDay
                              ? 'All day'
                              : `${ev.startTime || '--:--'}${ev.endTime ? ` – ${ev.endTime}` : ''}`}
                            {ev.category ? ` · ${ev.category}` : ''}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Upcoming Milestones */}
              <div className="pt-3 border-t border-hairline">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-2">
                  Upcoming Milestones
                </div>
                {data.upcomingMilestones.length === 0 ? (
                  <p className="text-xs text-muted">No upcoming milestones.</p>
                ) : (
                  <div className="space-y-1.5">
                    {data.upcomingMilestones.map((ms) => (
                      <button
                        key={ms.id}
                        type="button"
                        onClick={() =>
                          navigate('projects', { projectId: ms.projectId })
                        }
                        className="w-full text-left flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 hover:bg-sidebar/70 transition-colors"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Target
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: ms.projectColor || 'currentColor' }}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-ink truncate">
                              {ms.title}
                            </div>
                            {ms.projectTitle && (
                              <div className="text-[11px] text-muted truncate">
                                {ms.projectTitle}
                              </div>
                            )}
                          </div>
                        </div>
                        {ms.dueDate && (
                          <span className="text-[11px] text-muted tabular-nums shrink-0">
                            {formatShortDate(ms.dueDate)}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

interface TodayTaskRowProps {
  task: Task;
  busy: boolean;
  isTimerActive: boolean;
  isOverdue?: boolean;
  onToggle: () => void;
  onStartFocus: () => void;
  onOpen: () => void;
}

const TodayTaskRow: React.FC<TodayTaskRowProps> = ({
  task,
  busy,
  isTimerActive,
  isOverdue = false,
  onToggle,
  onStartFocus,
  onOpen,
}) => {
  const isDone = task.status === 'done';
  const priorityStyle = PRIORITY_STYLES[task.priority] || PRIORITY_STYLES.medium;

  return (
    <div className="py-2.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3 group">
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <button
          type="button"
          disabled={busy}
          onClick={onToggle}
          aria-label={isDone ? `Mark "${task.title}" incomplete` : `Complete "${task.title}"`}
          className={cn(
            'mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors',
            isDone
              ? 'bg-accent border-accent text-accent-fg'
              : 'border-muted/50 hover:border-accent bg-surface',
          )}
        >
          {isDone && <Check className="w-3 h-3 stroke-[2.5]" />}
        </button>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpen}
            className={cn(
              'text-left text-sm font-medium leading-snug hover:text-accent transition-colors block truncate w-full',
              isDone ? 'line-through text-muted' : 'text-ink',
            )}
          >
            {task.title}
          </button>

          <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-muted">
            <span className="inline-flex items-center gap-1">
              <span className={cn('w-1.5 h-1.5 rounded-full', priorityStyle.dotClass)} />
              <span>{priorityStyle.label}</span>
            </span>

            {task.projectTitle && (
              <span className="inline-flex items-center gap-1">
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: task.projectColor || '#3B6E52' }}
                />
                <span className="truncate max-w-[140px]">{task.projectTitle}</span>
              </span>
            )}

            {task.dueDate && (
              <span
                className={cn(
                  'inline-flex items-center gap-1 tabular-nums',
                  isOverdue && !isDone && 'text-amber-700 dark:text-amber-400 font-medium',
                )}
              >
                <CalendarIcon className="w-3 h-3" />
                {formatShortDate(task.dueDate)}
              </span>
            )}

            {task.estimatedMinutes && (
              <span className="inline-flex items-center gap-0.5 tabular-nums">
                ~{task.estimatedMinutes}m
              </span>
            )}
          </div>
        </div>
      </div>

      {!isDone && (
        <button
          type="button"
          onClick={onStartFocus}
          title="Start Focus Session"
          aria-label={`Start focus on ${task.title}`}
          className={cn(
            'h-7 px-2 rounded-md inline-flex items-center gap-1 text-xs font-medium border transition-colors shrink-0',
            isTimerActive
              ? 'bg-accent-soft text-accent border-accent/30'
              : 'border-hairline bg-canvas text-muted hover:text-ink hover:bg-sidebar opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100',
          )}
        >
          <Play className="w-3 h-3 fill-current" />
          <span className="hidden sm:inline">Focus</span>
        </button>
      )}
    </div>
  );
};
