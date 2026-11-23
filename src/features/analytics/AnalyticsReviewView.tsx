import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  Flame,
  HeartPulse,
  Inbox,
  Sparkles,
  Target,
} from 'lucide-react';
import type {
  AnalyticsOverview,
  DiaryEntry,
  DiaryMood,
  Task,
  WeeklyReviewData,
} from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import {
  addDays,
  cn,
  formatDate,
  formatMinutes,
  formatShortDate,
  todayStr,
} from '../../lib/utils';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  Skeleton,
  SkeletonCard,
  Tabs,
  Textarea,
} from '../../components/ui';

const MOOD_TO_SCORE: Record<DiaryMood, number> = {
  rough: 1,
  low: 2,
  okay: 3,
  good: 4,
  great: 5,
};

const SCORE_LABELS: Record<number, string> = {
  1: 'Rough',
  2: 'Low',
  3: 'Okay',
  4: 'Good',
  5: 'Great',
};

const MOOD_BADGE_VARIANT: Record<
  DiaryMood,
  'success' | 'accent' | 'default' | 'warning' | 'danger'
> = {
  great: 'success',
  good: 'accent',
  okay: 'default',
  low: 'warning',
  rough: 'danger',
};

const REVIEW_STEPS = [
  { id: 1, label: 'Wins & Focus' },
  { id: 2, label: 'Priority Triage' },
  { id: 3, label: 'Mood, Habits & Goals' },
  { id: 4, label: 'Publish Review' },
] as const;

export const AnalyticsReviewView: React.FC = () => {
  const { navParams, navigate, toast, refreshKey, triggerRefresh } = useApp();

  const initialTab =
    navParams.tab === 'review' ? 'review' : 'overview';
  const [activeTab, setActiveTab] = useState<'overview' | 'review'>(initialTab);

  // Analytics Overview state
  const [rangeDays, setRangeDays] = useState<14 | 30 | 90>(30);
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);

  // Weekly Review state
  const [reviewData, setReviewData] = useState<WeeklyReviewData | null>(null);
  const [loadingReview, setLoadingReview] = useState(false);
  const [wizardStep, setWizardStep] = useState<number>(1);
  const [winsText, setWinsText] = useState('');
  const [reflectionsText, setReflectionsText] = useState('');
  const [nextFocusText, setNextFocusText] = useState('');
  const [publishDate, setPublishDate] = useState(todayStr());
  const [publishing, setPublishing] = useState(false);
  const [publishedEntry, setPublishedEntry] = useState<DiaryEntry | null>(null);
  const [triagingTaskId, setTriagingTaskId] = useState<string | null>(null);

  useEffect(() => {
    if (navParams.tab === 'review' || navParams.tab === 'overview') {
      setActiveTab(navParams.tab);
    }
  }, [navParams]);

  const loadOverview = useCallback(
    async (days: number) => {
      setLoadingOverview(true);
      try {
        const data = await api.get<AnalyticsOverview>('/api/analytics/overview', {
          days,
        });
        setOverview(data);
      } catch (err) {
        toast(
          err instanceof Error ? err.message : 'Failed to load analytics overview',
          'error',
        );
      } finally {
        setLoadingOverview(false);
      }
    },
    [toast],
  );

  const loadWeeklyReview = useCallback(async () => {
    setLoadingReview(true);
    try {
      const data = await api.get<WeeklyReviewData>('/api/analytics/weekly-review');
      setReviewData(data);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to load weekly review',
        'error',
      );
    } finally {
      setLoadingReview(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadOverview(rangeDays);
  }, [loadOverview, rangeDays, refreshKey]);

  useEffect(() => {
    if (activeTab === 'review') {
      void loadWeeklyReview();
    }
  }, [activeTab, loadWeeklyReview, refreshKey]);

  const handleMarkTaskDone = async (task: Task) => {
    setTriagingTaskId(task.id);
    try {
      const updated = await api.patch<Task>(`/api/tasks/${task.id}`, {
        status: 'done',
      });
      setReviewData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          openHighPriorityTasks: prev.openHighPriorityTasks.filter(
            (t) => t.id !== task.id,
          ),
          completedTasks: [updated, ...prev.completedTasks],
        };
      });
      triggerRefresh();
      toast(`Completed "${task.title}"`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to update task', 'error');
    } finally {
      setTriagingTaskId(null);
    }
  };

  const handleDeferTask = async (task: Task, daysToAdd: number) => {
    setTriagingTaskId(task.id);
    const today = todayStr();
    const base = task.dueDate && task.dueDate >= today ? task.dueDate : today;
    const nextDate = addDays(base, daysToAdd);
    try {
      const updated = await api.patch<Task>(`/api/tasks/${task.id}`, {
        dueDate: nextDate,
      });
      setReviewData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          openHighPriorityTasks: prev.openHighPriorityTasks.map((t) =>
            t.id === task.id ? { ...t, ...updated } : t,
          ),
        };
      });
      triggerRefresh();
      toast(`Deferred to ${formatShortDate(nextDate)}`, 'default');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to defer task', 'error');
    } finally {
      setTriagingTaskId(null);
    }
  };

  const handlePublishReview = async () => {
    setPublishing(true);
    try {
      const entry = await api.post<DiaryEntry>(
        '/api/analytics/weekly-review/publish',
        {
          date: publishDate || todayStr(),
          wins: winsText.trim(),
          reflections: reflectionsText.trim(),
          nextFocus: nextFocusText.trim(),
        },
      );
      setPublishedEntry(entry);
      triggerRefresh();
      toast('Weekly Review published to Diary', 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to publish weekly review',
        'error',
      );
    } finally {
      setPublishing(false);
    }
  };

  const autofillWins = () => {
    if (!reviewData) return;
    const lines = reviewData.completedTasks
      .slice(0, 8)
      .map((t) => `- ${t.title}`);
    if (lines.length === 0) {
      toast('No completed tasks recorded in this 7-day window yet', 'default');
      return;
    }
    setWinsText((prev) => (prev.trim() ? `${prev.trim()}\n${lines.join('\n')}` : lines.join('\n')));
  };

  const totalSessionsInRange = useMemo(() => {
    if (!overview) return 0;
    return overview.focusByDay.reduce((sum, d) => sum + d.sessions, 0);
  }, [overview]);

  const taskCompletionPct = useMemo(() => {
    if (!overview || overview.tasksTotal === 0) return 0;
    return Math.min(
      100,
      Math.round((overview.tasksCompleted / overview.tasksTotal) * 100),
    );
  }, [overview]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink tracking-tight">
            Analytics & Review
          </h1>
          <p className="text-xs text-muted mt-0.5">
            Calm execution metrics and guided weekly reflection rituals.
          </p>
        </div>

        {activeTab === 'overview' && (
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-sidebar border border-hairline">
            {([14, 30, 90] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setRangeDays(days)}
                className={cn(
                  'px-2.5 py-1 rounded-md text-xs font-medium tabular-nums transition-colors',
                  rangeDays === days
                    ? 'bg-surface text-ink shadow-subtle'
                    : 'text-muted hover:text-ink',
                )}
              >
                {days}d
              </button>
            ))}
          </div>
        )}
      </div>

      <Tabs
        variant="underline"
        value={activeTab}
        onChange={(id) => setActiveTab(id as 'overview' | 'review')}
        items={[
          {
            id: 'overview',
            label: 'Analytics Overview',
            icon: <BarChart3 className="w-4 h-4" />,
          },
          {
            id: 'review',
            label: 'Weekly Review',
            icon: <ClipboardCheck className="w-4 h-4" />,
          },
        ]}
      />

      {activeTab === 'overview' ? (
        loadingOverview && !overview ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Skeleton className="h-24 rounded-xl" />
              <Skeleton className="h-24 rounded-xl" />
              <Skeleton className="h-24 rounded-xl" />
              <Skeleton className="h-24 rounded-xl" />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <SkeletonCard rows={5} />
              <SkeletonCard rows={5} />
              <SkeletonCard rows={5} />
              <SkeletonCard rows={5} />
            </div>
          </div>
        ) : !overview ? (
          <EmptyState
            icon={<BarChart3 className="w-5 h-5" />}
            title="Unable to load analytics"
            description="Check your connection to the local server and try again."
            action={
              <Button size="sm" onClick={() => void loadOverview(rangeDays)}>
                Retry
              </Button>
            }
          />
        ) : (
          <div className="space-y-4">
            {/* 4 KPI Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <KpiCard
                icon={<CheckCircle2 className="w-4 h-4 text-accent" />}
                label="Tasks Completed"
                value={String(overview.tasksCompleted)}
                sublabel={`of ${overview.tasksTotal} total (${taskCompletionPct}%) · ${overview.rangeDays}d`}
              />
              <KpiCard
                icon={<Clock className="w-4 h-4 text-accent" />}
                label="Focus Time"
                value={formatMinutes(overview.focusMinutesTotal)}
                sublabel={`${totalSessionsInRange} focus session${totalSessionsInRange === 1 ? '' : 's'}`}
              />
              <KpiCard
                icon={<Flame className="w-4 h-4 text-accent" />}
                label="Habit Consistency"
                value={`${overview.habitCompletionRate}%`}
                sublabel={`Across last ${overview.rangeDays} days`}
              />
              <KpiCard
                icon={<HeartPulse className="w-4 h-4 text-accent" />}
                label="Mood & Energy"
                value={
                  overview.averageMood !== null
                    ? `${overview.averageMood.toFixed(1)} / 5`
                    : '—'
                }
                sublabel={
                  overview.averageEnergy !== null
                    ? `Energy ${overview.averageEnergy.toFixed(1)}/5 · ${overview.diaryEntriesCount} entries`
                    : `${overview.diaryEntriesCount} diary entries`
                }
              />
            </div>

            {/* 4 Responsive Theme-Aware SVG Charts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* 1. Tasks Completed vs Created */}
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Tasks Completed vs Created</CardTitle>
                    <CardDescription>
                      Daily output vs incoming task load ({overview.rangeDays}d)
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-accent inline-block" />
                      Completed
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-muted/35 inline-block" />
                      Created
                    </span>
                  </div>
                </CardHeader>
                <CardContent>
                  <TasksTrendChart data={overview.taskCompletionByDay} />
                </CardContent>
              </Card>

              {/* 2. Focus Hours by Project */}
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Focus Time by Project</CardTitle>
                    <CardDescription>
                      Minutes logged and task completion across active projects
                    </CardDescription>
                  </div>
                  <Badge variant="muted" className="tabular-nums">
                    {formatMinutes(overview.focusMinutesTotal)} total
                  </Badge>
                </CardHeader>
                <CardContent>
                  <ProjectFocusBreakdown projects={overview.projectBreakdown} />
                </CardContent>
              </Card>

              {/* 3. Mood & Energy Trend */}
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Mood & Energy Trend</CardTitle>
                    <CardDescription>
                      Diary check-ins mapped from 1 (rough) to 5 (great)
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-0.5 bg-accent inline-block" />
                      Mood
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 border-t-2 border-dashed border-ink/60 inline-block" />
                      Energy
                    </span>
                  </div>
                </CardHeader>
                <CardContent>
                  <MoodEnergyChart data={overview.moodTrend} />
                </CardContent>
              </Card>

              {/* 4. Habit Consistency */}
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Habit Consistency</CardTitle>
                    <CardDescription>
                      Daily completion ratio across scheduled habits
                    </CardDescription>
                  </div>
                  <Badge variant="accent" className="tabular-nums">
                    {overview.habitCompletionRate}% rate
                  </Badge>
                </CardHeader>
                <CardContent>
                  <HabitConsistencyChart data={overview.habitConsistencyByDay} />
                </CardContent>
              </Card>
            </div>
          </div>
        )
      ) : (
        /* Weekly Review Wizard */
        <div className="space-y-4">
          {loadingReview && !reviewData ? (
            <SkeletonCard rows={6} />
          ) : !reviewData ? (
            <EmptyState
              icon={<ClipboardCheck className="w-5 h-5" />}
              title="Weekly Review unavailable"
              description="Unable to load review data right now."
              action={
                <Button size="sm" onClick={() => void loadWeeklyReview()}>
                  Retry
                </Button>
              }
            />
          ) : (
            <>
              {/* Stepper Header */}
              <Card padding="sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {REVIEW_STEPS.map((step) => {
                      const active = wizardStep === step.id;
                      const done = wizardStep > step.id;
                      return (
                        <button
                          key={step.id}
                          type="button"
                          onClick={() => setWizardStep(step.id)}
                          className={cn(
                            'inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border',
                            active
                              ? 'bg-accent text-accent-fg border-transparent shadow-subtle'
                              : done
                                ? 'bg-accent-soft/70 text-ink border-accent/20'
                                : 'bg-transparent text-muted border-transparent hover:bg-sidebar hover:text-ink',
                          )}
                        >
                          <span
                            className={cn(
                              'w-4 h-4 rounded-full text-[10px] font-semibold inline-flex items-center justify-center tabular-nums',
                              active
                                ? 'bg-accent-fg/20 text-accent-fg'
                                : done
                                  ? 'bg-accent text-accent-fg'
                                  : 'bg-hairline text-muted',
                            )}
                          >
                            {done ? <Check className="w-2.5 h-2.5" /> : step.id}
                          </span>
                          <span>{step.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <span className="text-xs text-muted tabular-nums px-2">
                    {formatShortDate(reviewData.weekStart)} –{' '}
                    {formatShortDate(reviewData.weekEnd)}
                  </span>
                </div>
              </Card>

              {/* Step 1: Wins & Completed Tasks + Focus Summary */}
              {wizardStep === 1 && (
                <Card className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold text-ink">
                        Step 1 · Wins & Completed Work
                      </h2>
                      <p className="text-xs text-muted mt-0.5">
                        Review what shipped over the last 7 days before looking ahead.
                      </p>
                    </div>
                    {reviewData.inboxPendingCount > 0 && (
                      <Button
                        size="sm"
                        variant="outline"
                        leftIcon={<Inbox className="w-3.5 h-3.5" />}
                        onClick={() => navigate('inbox')}
                      >
                        {reviewData.inboxPendingCount} Inbox Pending
                      </Button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-lg border border-hairline bg-sidebar/40 p-3">
                      <div className="text-[11px] text-muted">Tasks Completed</div>
                      <div className="text-lg font-semibold text-ink tabular-nums mt-0.5">
                        {reviewData.completedTasks.length}
                      </div>
                    </div>
                    <div className="rounded-lg border border-hairline bg-sidebar/40 p-3">
                      <div className="text-[11px] text-muted">Deep Focus</div>
                      <div className="text-lg font-semibold text-ink tabular-nums mt-0.5">
                        {formatMinutes(reviewData.focusMinutes)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-hairline bg-sidebar/40 p-3">
                      <div className="text-[11px] text-muted">Focus Sessions</div>
                      <div className="text-lg font-semibold text-ink tabular-nums mt-0.5">
                        {reviewData.focusSessionsCount}
                      </div>
                    </div>
                    <div className="rounded-lg border border-hairline bg-sidebar/40 p-3">
                      <div className="text-[11px] text-muted">Notes Touched</div>
                      <div className="text-lg font-semibold text-ink tabular-nums mt-0.5">
                        {reviewData.notesCreatedOrUpdated.length}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
                        Completed Tasks ({reviewData.completedTasks.length})
                      </h3>
                      {reviewData.completedTasks.length === 0 ? (
                        <p className="text-xs text-muted rounded-lg border border-dashed border-hairline p-4">
                          No tasks marked done in this 7-day window.
                        </p>
                      ) : (
                        <div className="rounded-lg border border-hairline divide-y divide-hairline max-h-60 overflow-y-auto">
                          {reviewData.completedTasks.map((t) => (
                            <div
                              key={t.id}
                              className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                <span className="truncate text-ink">{t.title}</span>
                              </span>
                              {t.projectTitle && (
                                <Badge variant="outline" dotColor={t.projectColor}>
                                  {t.projectTitle}
                                </Badge>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="review-wins-textarea"
                          className="text-xs font-semibold uppercase tracking-wider text-muted"
                        >
                          Capture Your Key Wins
                        </label>
                        <Button
                          size="sm"
                          variant="ghost"
                          leftIcon={<Sparkles className="w-3 h-3" />}
                          onClick={autofillWins}
                        >
                          Pull from Tasks
                        </Button>
                      </div>
                      <Textarea
                        id="review-wins-textarea"
                        rows={8}
                        value={winsText}
                        onChange={(e) => setWinsText(e.target.value)}
                        placeholder="- Shipped key milestone&#10;- Protected morning deep work blocks..."
                      />
                    </div>
                  </div>
                </Card>
              )}

              {/* Step 2: Open High-Priority Tasks Triage */}
              {wizardStep === 2 && (
                <Card className="space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-ink">
                      Step 2 · High-Priority Tasks Triage
                    </h2>
                    <p className="text-xs text-muted mt-0.5">
                      Close out finished items or defer them intentionally so nothing lingers unnoticed.
                    </p>
                  </div>

                  {reviewData.openHighPriorityTasks.length === 0 ? (
                    <EmptyState
                      compact
                      icon={<CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />}
                      title="All high-priority tasks cleared"
                      description="You have no open urgent or high-priority tasks pending triage."
                    />
                  ) : (
                    <div className="rounded-xl border border-hairline divide-y divide-hairline">
                      {reviewData.openHighPriorityTasks.map((task) => {
                        const isOverdue =
                          task.dueDate !== null && task.dueDate < todayStr();
                        const busy = triagingTaskId === task.id;
                        return (
                          <div
                            key={task.id}
                            className="p-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-sidebar/30 transition-colors"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <Badge
                                  variant={
                                    task.priority === 'urgent'
                                      ? 'danger'
                                      : 'warning'
                                  }
                                >
                                  {task.priority}
                                </Badge>
                                <span className="text-sm font-medium text-ink">
                                  {task.title}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 text-[11px] text-muted">
                                {task.projectTitle && (
                                  <Badge
                                    variant="outline"
                                    dotColor={task.projectColor}
                                  >
                                    {task.projectTitle}
                                  </Badge>
                                )}
                                <span
                                  className={cn(
                                    'tabular-nums',
                                    isOverdue &&
                                      'text-red-600 dark:text-red-400 font-medium',
                                  )}
                                >
                                  {task.dueDate
                                    ? `Due ${formatShortDate(task.dueDate)}${isOverdue ? ' (overdue)' : ''}`
                                    : 'No due date'}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={busy}
                                leftIcon={<Check className="w-3.5 h-3.5" />}
                                onClick={() => void handleMarkTaskDone(task)}
                              >
                                Mark Done
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                leftIcon={<CalendarClock className="w-3.5 h-3.5" />}
                                onClick={() => void handleDeferTask(task, 1)}
                              >
                                +1d
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => void handleDeferTask(task, 7)}
                              >
                                Next Week
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              )}

              {/* Step 3: Mood, Habits & Goals Reflection */}
              {wizardStep === 3 && (
                <Card className="space-y-5">
                  <div>
                    <h2 className="text-base font-semibold text-ink">
                      Step 3 · Mood, Habits & Goals Reflection
                    </h2>
                    <p className="text-xs text-muted mt-0.5">
                      Check alignment between your energy, daily habits, and long-term goals.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {/* Habits */}
                    <div className="rounded-xl border border-hairline bg-sidebar/30 p-3.5 space-y-3">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted flex items-center gap-1.5">
                        <Flame className="w-3.5 h-3.5" />
                        Habits This Week
                      </h3>
                      {reviewData.habitSummary.length === 0 ? (
                        <p className="text-xs text-muted">No active habits.</p>
                      ) : (
                        <div className="space-y-2.5">
                          {reviewData.habitSummary.map((h) => {
                            const pct = Math.min(
                              100,
                              Math.round(
                                (h.completedDays / Math.max(1, h.targetDays)) *
                                  100,
                              ),
                            );
                            return (
                              <div key={h.id} className="space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="font-medium text-ink truncate">
                                    {h.title}
                                  </span>
                                  <span className="text-muted tabular-nums">
                                    {h.completedDays}/{h.targetDays}d
                                  </span>
                                </div>
                                <div className="h-1.5 rounded-full bg-hairline overflow-hidden">
                                  <div
                                    className="h-full rounded-full transition-all"
                                    style={{
                                      width: `${pct}%`,
                                      backgroundColor:
                                        h.color || 'rgb(var(--accent-rgb))',
                                    }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Goals */}
                    <div className="rounded-xl border border-hairline bg-sidebar/30 p-3.5 space-y-3">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted flex items-center gap-1.5">
                        <Target className="w-3.5 h-3.5" />
                        Goals Progress
                      </h3>
                      {reviewData.goalsProgress.length === 0 ? (
                        <p className="text-xs text-muted">No active goals.</p>
                      ) : (
                        <div className="space-y-2.5">
                          {reviewData.goalsProgress.map((g) => (
                            <div key={g.id} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-medium text-ink truncate">
                                  {g.title}
                                </span>
                                <span className="text-muted tabular-nums">
                                  {g.progress}%
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-hairline overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-accent transition-all"
                                  style={{ width: `${g.progress}%` }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Diary Entries */}
                    <div className="rounded-xl border border-hairline bg-sidebar/30 p-3.5 space-y-3">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5" />
                        Journal Check-ins ({reviewData.diaryEntries.length})
                      </h3>
                      {reviewData.diaryEntries.length === 0 ? (
                        <p className="text-xs text-muted">
                          No diary entries written this week.
                        </p>
                      ) : (
                        <div className="space-y-2 max-h-48 overflow-y-auto">
                          {reviewData.diaryEntries.map((d) => (
                            <div
                              key={d.id}
                              className="rounded-lg bg-surface border border-hairline px-2.5 py-2 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-ink truncate">
                                  {d.title || formatShortDate(d.entryDate)}
                                </span>
                                <Badge variant={MOOD_BADGE_VARIANT[d.mood]}>
                                  {d.mood}
                                </Badge>
                              </div>
                              <div className="text-[11px] text-muted tabular-nums mt-0.5">
                                {formatShortDate(d.entryDate)} · Energy {d.energy}/5
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <Textarea
                    label="Reflections & Lessons Learned"
                    rows={4}
                    value={reflectionsText}
                    onChange={(e) => setReflectionsText(e.target.value)}
                    placeholder="What gave you energy? What felt heavy or noisy? What will you adjust?"
                  />
                </Card>
              )}

              {/* Step 4: Next Week Focus & Publish to Diary */}
              {wizardStep === 4 && (
                <Card className="space-y-5">
                  <div>
                    <h2 className="text-base font-semibold text-ink">
                      Step 4 · Next Week Focus & Publish to Diary
                    </h2>
                    <p className="text-xs text-muted mt-0.5">
                      Set your top 1–3 priorities for next week and archive this review in your Diary.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="md:col-span-2">
                      <Textarea
                        label="Next Week Focus & Priorities"
                        rows={5}
                        value={nextFocusText}
                        onChange={(e) => setNextFocusText(e.target.value)}
                        placeholder="1. Complete ...&#10;2. Protect two morning deep work blocks&#10;3. ..."
                      />
                    </div>
                    <div className="space-y-3">
                      <Input
                        label="Publish to Diary Date"
                        type="date"
                        value={publishDate}
                        onChange={(e) => setPublishDate(e.target.value)}
                      />
                      <div className="rounded-lg border border-hairline bg-sidebar/40 p-3 text-xs text-muted leading-relaxed">
                        If an entry already exists for{' '}
                        <span className="font-medium text-ink tabular-nums">
                          {publishDate}
                        </span>
                        , your Weekly Review will be cleanly appended beneath a divider.
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-hairline">
                    <Button
                      variant="primary"
                      loading={publishing}
                      leftIcon={<BookOpen className="w-4 h-4" />}
                      onClick={() => void handlePublishReview()}
                    >
                      Publish Weekly Review to Diary
                    </Button>

                    {publishedEntry && (
                      <div className="flex items-center gap-3 rounded-lg border border-emerald-500/35 bg-emerald-50/50 dark:bg-emerald-950/30 px-3.5 py-2">
                        <span className="text-xs text-ink">
                          Published to{' '}
                          <strong className="tabular-nums">
                            {formatDate(publishedEntry.entryDate)}
                          </strong>
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          rightIcon={<ExternalLink className="w-3.5 h-3.5" />}
                          onClick={() =>
                            navigate('diary', {
                              diaryDate: publishedEntry.entryDate,
                            })
                          }
                        >
                          Open in Diary
                        </Button>
                      </div>
                    )}
                  </div>
                </Card>
              )}

              {/* Wizard Footer Navigation */}
              <div className="flex items-center justify-between">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={wizardStep <= 1}
                  leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                  onClick={() => setWizardStep((s) => Math.max(1, s - 1))}
                >
                  Previous
                </Button>
                <span className="text-xs text-muted tabular-nums">
                  Step {wizardStep} of {REVIEW_STEPS.length}
                </span>
                <Button
                  size="sm"
                  variant={wizardStep < 4 ? 'primary' : 'outline'}
                  disabled={wizardStep >= 4}
                  rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                  onClick={() => setWizardStep((s) => Math.min(4, s + 1))}
                >
                  Next
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Helper Components & Theme-Aware Responsive SVG Charts                      */
/* -------------------------------------------------------------------------- */

const KpiCard: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: string;
  sublabel: string;
}> = ({ icon, label, value, sublabel }) => (
  <Card padding="md" className="space-y-1.5">
    <div className="flex items-center justify-between">
      <span className="text-xs font-medium text-muted">{label}</span>
      <span className="w-7 h-7 rounded-lg bg-accent-soft flex items-center justify-center">
        {icon}
      </span>
    </div>
    <div className="text-2xl font-semibold text-ink tracking-tight tabular-nums">
      {value}
    </div>
    <div className="text-[11px] text-muted tabular-nums">{sublabel}</div>
  </Card>
);

const TasksTrendChart: React.FC<{
  data: AnalyticsOverview['taskCompletionByDay'];
}> = ({ data }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center text-xs text-muted">
        No task activity in this range.
      </div>
    );
  }

  const W = 520;
  const H = 190;
  const padL = 28;
  const padR = 12;
  const padT = 14;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxVal = Math.max(
    2,
    ...data.map((d) => Math.max(d.completed, d.created)),
  );
  const slotW = plotW / data.length;
  const barW = Math.max(2, Math.min(10, slotW * 0.36));

  const hovered = hoverIdx !== null ? data[hoverIdx] : null;
  const labelEvery = data.length <= 14 ? 2 : data.length <= 30 ? 5 : 15;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-48 overflow-visible">
        {[0, 0.5, 1].map((frac) => {
          const y = padT + plotH * (1 - frac);
          const val = Math.round(maxVal * frac);
          return (
            <g key={frac}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke="rgb(var(--hairline-rgb))"
                strokeDasharray={frac === 0 ? undefined : '3 3'}
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                fontSize={9.5}
                fill="rgb(var(--muted-rgb))"
                className="tabular-nums"
              >
                {val}
              </text>
            </g>
          );
        })}

        {data.map((d, idx) => {
          const cx = padL + idx * slotW + slotW / 2;
          const compH = (d.completed / maxVal) * plotH;
          const creH = (d.created / maxVal) * plotH;
          const isHovered = hoverIdx === idx;
          return (
            <g
              key={d.date}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="cursor-pointer"
            >
              <rect
                x={padL + idx * slotW}
                y={padT}
                width={slotW}
                height={plotH}
                fill={
                  isHovered
                    ? 'rgb(var(--accent-soft-rgb) / 0.5)'
                    : 'transparent'
                }
                rx={3}
              />
              <rect
                x={cx - barW - 0.5}
                y={padT + plotH - creH}
                width={barW}
                height={Math.max(0, creH)}
                rx={2}
                fill="rgb(var(--muted-rgb))"
                fillOpacity={0.35}
              />
              <rect
                x={cx + 0.5}
                y={padT + plotH - compH}
                width={barW}
                height={Math.max(0, compH)}
                rx={2}
                fill="rgb(var(--accent-rgb))"
              />
              {(idx % labelEvery === 0 || idx === data.length - 1) && (
                <text
                  x={cx}
                  y={H - 6}
                  textAnchor="middle"
                  fontSize={9}
                  fill="rgb(var(--muted-rgb))"
                >
                  {d.date.slice(5)}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {hovered && (
        <div className="absolute top-1 right-2 rounded-lg border border-hairline bg-surface/95 shadow-popover px-2.5 py-1.5 text-[11px] pointer-events-none">
          <div className="font-medium text-ink tabular-nums">
            {formatShortDate(hovered.date)}
          </div>
          <div className="text-muted tabular-nums">
            Completed: <strong className="text-ink">{hovered.completed}</strong> ·
            Created: <strong className="text-ink">{hovered.created}</strong>
          </div>
        </div>
      )}
    </div>
  );
};

const ProjectFocusBreakdown: React.FC<{
  projects: AnalyticsOverview['projectBreakdown'];
}> = ({ projects }) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  if (projects.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center text-xs text-muted">
        Create a project and log focus sessions to see breakdowns here.
      </div>
    );
  }

  const sorted = [...projects].sort((a, b) => {
    if (b.focusMinutes !== a.focusMinutes) return b.focusMinutes - a.focusMinutes;
    return b.completedTasks - a.completedTasks;
  });
  const maxFocus = Math.max(1, ...sorted.map((p) => p.focusMinutes));

  return (
    <div className="space-y-3 min-h-[12rem] flex flex-col justify-center">
      {sorted.slice(0, 6).map((p) => {
        const pct = Math.round((p.focusMinutes / maxFocus) * 100);
        const taskPct =
          p.totalTasks > 0
            ? Math.round((p.completedTasks / p.totalTasks) * 100)
            : 0;
        const isHovered = hoveredId === p.id;
        return (
          <div
            key={p.id}
            onMouseEnter={() => setHoveredId(p.id)}
            onMouseLeave={() => setHoveredId(null)}
            className={cn(
              'rounded-lg px-2.5 py-1.5 transition-colors',
              isHovered && 'bg-sidebar/70',
            )}
          >
            <div className="flex items-center justify-between gap-2 text-xs mb-1">
              <span className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: p.color || 'rgb(var(--accent-rgb))' }}
                />
                <span className="font-medium text-ink truncate">{p.title}</span>
              </span>
              <span className="text-[11px] text-muted tabular-nums shrink-0">
                {formatMinutes(p.focusMinutes)} · {p.completedTasks}/{p.totalTasks} tasks ({taskPct}%)
              </span>
            </div>
            <svg viewBox="0 0 400 8" className="w-full h-2">
              <rect
                x={0}
                y={0}
                width={400}
                height={8}
                rx={4}
                fill="rgb(var(--hairline-rgb) / 0.65)"
              />
              <rect
                x={0}
                y={0}
                width={Math.max(p.focusMinutes > 0 ? 6 : 0, (pct / 100) * 400)}
                height={8}
                rx={4}
                fill={p.color || 'rgb(var(--accent-rgb))'}
                fillOpacity={isHovered ? 1 : 0.85}
              />
            </svg>
          </div>
        );
      })}
    </div>
  );
};

const MoodEnergyChart: React.FC<{
  data: AnalyticsOverview['moodTrend'];
}> = ({ data }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center text-xs text-muted">
        Log diary entries with mood & energy to visualize your trend.
      </div>
    );
  }

  const W = 520;
  const H = 190;
  const padL = 46;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const getX = (idx: number) =>
    data.length === 1
      ? padL + plotW / 2
      : padL + (idx / (data.length - 1)) * plotW;
  const getY = (score: number) =>
    padT + ((5 - Math.max(1, Math.min(5, score))) / 4) * plotH;

  const moodPoints = data
    .map((d, idx) => `${getX(idx)},${getY(MOOD_TO_SCORE[d.mood] ?? 3)}`)
    .join(' ');
  const energyPoints = data
    .map((d, idx) => `${getX(idx)},${getY(d.energy)}`)
    .join(' ');

  const hovered = hoverIdx !== null ? data[hoverIdx] : null;
  const labelEvery = data.length <= 7 ? 1 : Math.ceil(data.length / 6);

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-48 overflow-visible">
        {[1, 2, 3, 4, 5].map((score) => {
          const y = getY(score);
          return (
            <g key={score}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke="rgb(var(--hairline-rgb))"
                strokeDasharray={score === 1 ? undefined : '3 3'}
              />
              <text
                x={padL - 8}
                y={y + 3}
                textAnchor="end"
                fontSize={9.5}
                fill="rgb(var(--muted-rgb))"
              >
                {SCORE_LABELS[score]}
              </text>
            </g>
          );
        })}

        {data.length > 1 && (
          <>
            <polyline
              fill="none"
              stroke="rgb(var(--ink-rgb) / 0.55)"
              strokeWidth={1.75}
              strokeDasharray="4 3"
              points={energyPoints}
            />
            <polyline
              fill="none"
              stroke="rgb(var(--accent-rgb))"
              strokeWidth={2.25}
              points={moodPoints}
            />
          </>
        )}

        {data.map((d, idx) => {
          const x = getX(idx);
          const yMood = getY(MOOD_TO_SCORE[d.mood] ?? 3);
          const yEnergy = getY(d.energy);
          const isHovered = hoverIdx === idx;
          return (
            <g
              key={d.date}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="cursor-pointer"
            >
              <line
                x1={x}
                y1={padT}
                x2={x}
                y2={padT + plotH}
                stroke={
                  isHovered ? 'rgb(var(--accent-rgb) / 0.35)' : 'transparent'
                }
              />
              <circle
                cx={x}
                cy={yEnergy}
                r={isHovered ? 4.5 : 3.2}
                fill="rgb(var(--surface-rgb))"
                stroke="rgb(var(--ink-rgb) / 0.65)"
                strokeWidth={1.75}
              />
              <circle
                cx={x}
                cy={yMood}
                r={isHovered ? 5 : 3.6}
                fill="rgb(var(--accent-rgb))"
                stroke="rgb(var(--surface-rgb))"
                strokeWidth={1.5}
              />
              <rect
                x={x - 10}
                y={padT}
                width={20}
                height={plotH}
                fill="transparent"
              />
              {(idx % labelEvery === 0 || idx === data.length - 1) && (
                <text
                  x={x}
                  y={H - 6}
                  textAnchor="middle"
                  fontSize={9}
                  fill="rgb(var(--muted-rgb))"
                >
                  {d.date.slice(5)}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {hovered && (
        <div className="absolute top-1 right-2 rounded-lg border border-hairline bg-surface/95 shadow-popover px-2.5 py-1.5 text-[11px] pointer-events-none">
          <div className="font-medium text-ink tabular-nums">
            {formatShortDate(hovered.date)}
          </div>
          <div className="text-muted capitalize tabular-nums">
            Mood: <strong className="text-ink">{hovered.mood}</strong> · Energy:{' '}
            <strong className="text-ink">{hovered.energy}/5</strong>
          </div>
        </div>
      )}
    </div>
  );
};

const HabitConsistencyChart: React.FC<{
  data: AnalyticsOverview['habitConsistencyByDay'];
}> = ({ data }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center text-xs text-muted">
        No habit check-ins recorded in this window.
      </div>
    );
  }

  const W = 520;
  const H = 190;
  const padL = 32;
  const padR = 12;
  const padT = 14;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const slotW = plotW / data.length;
  const barW = Math.max(3, Math.min(16, slotW * 0.65));

  const hovered = hoverIdx !== null ? data[hoverIdx] : null;
  const labelEvery = data.length <= 14 ? 2 : data.length <= 30 ? 5 : 15;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-48 overflow-visible">
        {[0, 0.5, 1].map((frac) => {
          const y = padT + plotH * (1 - frac);
          return (
            <g key={frac}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke="rgb(var(--hairline-rgb))"
                strokeDasharray={frac === 0 ? undefined : '3 3'}
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                fontSize={9}
                fill="rgb(var(--muted-rgb))"
                className="tabular-nums"
              >
                {Math.round(frac * 100)}%
              </text>
            </g>
          );
        })}

        {data.map((d, idx) => {
          const ratio = d.total > 0 ? Math.min(1, d.completed / d.total) : 0;
          const cx = padL + idx * slotW + slotW / 2;
          const barH = ratio * plotH;
          const isHovered = hoverIdx === idx;

          return (
            <g
              key={d.date}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="cursor-pointer"
            >
              <rect
                x={cx - barW / 2}
                y={padT}
                width={barW}
                height={plotH}
                rx={2.5}
                fill="rgb(var(--hairline-rgb))"
                fillOpacity={isHovered ? 0.55 : 0.25}
              />
              {barH > 0 && (
                <rect
                  x={cx - barW / 2}
                  y={padT + plotH - barH}
                  width={barW}
                  height={barH}
                  rx={2.5}
                  fill="rgb(var(--accent-rgb))"
                  fillOpacity={isHovered ? 1 : 0.85}
                />
              )}
              {(idx % labelEvery === 0 || idx === data.length - 1) && (
                <text
                  x={cx}
                  y={H - 6}
                  textAnchor="middle"
                  fontSize={9}
                  fill="rgb(var(--muted-rgb))"
                >
                  {d.date.slice(5)}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {hovered && (
        <div className="absolute top-1 right-2 rounded-lg border border-hairline bg-surface/95 shadow-popover px-2.5 py-1.5 text-[11px] pointer-events-none">
          <div className="font-medium text-ink tabular-nums">
            {formatShortDate(hovered.date)}
          </div>
          <div className="text-muted tabular-nums">
            {hovered.total > 0 ? (
              <>
                <strong className="text-ink">
                  {hovered.completed}/{hovered.total}
                </strong>{' '}
                habits (
                {Math.min(
                  100,
                  Math.round((hovered.completed / hovered.total) * 100),
                )}
                %)
              </>
            ) : (
              'No scheduled habits'
            )}
          </div>
        </div>
      )}
    </div>
  );
};
