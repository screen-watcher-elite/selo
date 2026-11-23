import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Award,
  Check,
  Edit3,
  Flame,
  Minus,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { HabitFrequency, HabitWithStats } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { addDays, cn, formatDate, todayStr } from '../../lib/utils';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Input,
  Modal,
  Select,
  SkeletonCard,
  Textarea,
} from '../../components/ui';

const HABIT_COLORS = [
  { label: 'Sage', value: '#3B6E52' },
  { label: 'Cobalt', value: '#2D5DA8' },
  { label: 'Terracotta', value: '#B85A3A' },
  { label: 'Amber', value: '#A8711A' },
  { label: 'Plum', value: '#6D4C9D' },
  { label: 'Ink', value: '#4A4945' },
];

const FREQUENCY_OPTIONS: Array<{ value: HabitFrequency; label: string }> = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekdays', label: 'Weekdays (Mon–Fri)' },
  { value: 'weekly', label: 'Weekly' },
];

interface HabitFormState {
  title: string;
  description: string;
  frequency: HabitFrequency;
  targetPerDay: number;
  unit: string;
  color: string;
}

const DEFAULT_HABIT_FORM: HabitFormState = {
  title: '',
  description: '',
  frequency: 'daily',
  targetPerDay: 1,
  unit: 'times',
  color: '#3B6E52',
};

function getWeekdayShort(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString(undefined, { weekday: 'narrow' });
}

interface HeatmapCell {
  date: string;
  count: number;
  ratio: number;
  col: number;
  row: number;
}

function build90DayHeatmap(habit: HabitWithStats, today: string): HeatmapCell[] {
  const logMap = new Map<string, number>();
  for (const log of habit.logs || []) {
    logMap.set(log.logDate, log.count);
  }
  if (habit.todayCount > 0) {
    logMap.set(today, habit.todayCount);
  }

  // 13 weeks * 7 days = 91 cells ending at today (aligned so today sits at the last column)
  const totalDays = 91;
  const startOffset = -(totalDays - 1);
  const target = Math.max(1, habit.targetPerDay || 1);
  const cells: HeatmapCell[] = [];

  for (let i = 0; i < totalDays; i++) {
    const date = addDays(today, startOffset + i);
    const count = logMap.get(date) ?? 0;
    const ratio = count <= 0 ? 0 : Math.min(1, count / target);
    cells.push({
      date,
      count,
      ratio,
      col: Math.floor(i / 7),
      row: i % 7,
    });
  }
  return cells;
}

export const HabitsTab: React.FC = () => {
  const { toast, refreshKey, triggerRefresh } = useApp();
  const [habits, setHabits] = useState<HabitWithStats[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [showArchived, setShowArchived] = useState<boolean>(false);
  const [busyHabitId, setBusyHabitId] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingHabit, setEditingHabit] = useState<HabitWithStats | null>(null);
  const [form, setForm] = useState<HabitFormState>(DEFAULT_HABIT_FORM);
  const [savingForm, setSavingForm] = useState<boolean>(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<HabitWithStats | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  const today = todayStr();
  const last7Days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)),
    [today],
  );

  const skipNextRefreshRef = React.useRef<boolean>(false);
  const hasLoadedRef = React.useRef<boolean>(false);

  const fetchHabits = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const data = await api.get<HabitWithStats[]>('/api/habits', {
          includeArchived: showArchived ? 'true' : undefined,
        });
        setHabits(Array.isArray(data) ? data : []);
        hasLoadedRef.current = true;
      } catch (err) {
        toast(
          err instanceof Error ? err.message : 'Failed to load habits',
          'error',
        );
      } finally {
        setLoading(false);
      }
    },
    [showArchived, toast],
  );

  useEffect(() => {
    if (skipNextRefreshRef.current) {
      skipNextRefreshRef.current = false;
      return;
    }
    void fetchHabits(hasLoadedRef.current);
  }, [fetchHabits, refreshKey]);

  const summary = useMemo(() => {
    const active = habits.filter((h) => !h.isArchived);
    const completedToday = active.filter(
      (h) => h.todayCount >= Math.max(1, h.targetPerDay),
    ).length;
    const bestCurrentStreak = active.reduce(
      (max, h) => Math.max(max, h.currentStreak || 0),
      0,
    );
    const avgRate =
      active.length > 0
        ? Math.round(
            active.reduce((sum, h) => sum + (h.completionRate || 0), 0) /
              active.length,
          )
        : 0;
    return {
      activeCount: active.length,
      completedToday,
      bestCurrentStreak,
      avgRate,
    };
  }, [habits]);

  const handleLog = async (habit: HabitWithStats, date: string, nextCount: number) => {
    const safeCount = Math.max(0, nextCount);
    setBusyHabitId(habit.id);
    try {
      const updated = await api.post<HabitWithStats>(
        `/api/habits/${habit.id}/log`,
        {
          date,
          count: safeCount,
        },
      );
      setHabits((prev) =>
        prev.map((h) => (h.id === habit.id ? updated : h)),
      );
      skipNextRefreshRef.current = true;
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Could not log habit check-in',
        'error',
      );
    } finally {
      setBusyHabitId(null);
    }
  };

  const openCreateModal = () => {
    setEditingHabit(null);
    setForm(DEFAULT_HABIT_FORM);
    setModalOpen(true);
  };

  const openEditModal = (habit: HabitWithStats) => {
    setEditingHabit(habit);
    setForm({
      title: habit.title,
      description: habit.description || '',
      frequency: habit.frequency,
      targetPerDay: Math.max(1, habit.targetPerDay || 1),
      unit: habit.unit || 'times',
      color: habit.color || '#3B6E52',
    });
    setModalOpen(true);
  };

  const handleSaveHabit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      toast('Please enter a habit title', 'warning');
      return;
    }

    setSavingForm(true);
    try {
      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        frequency: form.frequency,
        targetPerDay: Math.max(1, Number(form.targetPerDay) || 1),
        unit: form.unit.trim() || 'times',
        color: form.color,
      };

      if (editingHabit) {
        await api.patch(`/api/habits/${editingHabit.id}`, payload);
        toast('Habit updated', 'success');
      } else {
        await api.post('/api/habits', payload);
        toast('Habit created', 'success');
      }
      setModalOpen(false);
      await fetchHabits();
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to save habit',
        'error',
      );
    } finally {
      setSavingForm(false);
    }
  };

  const handleToggleArchive = async (habit: HabitWithStats) => {
    try {
      await api.patch(`/api/habits/${habit.id}`, {
        isArchived: !habit.isArchived,
      });
      toast(
        habit.isArchived ? 'Habit restored' : 'Habit archived',
        'default',
      );
      await fetchHabits();
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Could not update habit',
        'error',
      );
    }
  };

  const handleDeleteHabit = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/habits/${deleteTarget.id}`);
      toast('Habit deleted', 'default');
      setDeleteTarget(null);
      await fetchHabits();
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to delete habit',
        'error',
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card padding="sm">
          <div className="text-[11px] text-muted">Active Habits</div>
          <div className="text-xl font-semibold text-ink tabular-nums mt-0.5">
            {summary.activeCount}
          </div>
        </Card>
        <Card padding="sm">
          <div className="text-[11px] text-muted">Completed Today</div>
          <div className="text-xl font-semibold text-ink tabular-nums mt-0.5">
            {summary.completedToday}
            <span className="text-sm font-normal text-muted">
              {' '}
              / {summary.activeCount}
            </span>
          </div>
        </Card>
        <Card padding="sm">
          <div className="text-[11px] text-muted">Best Current Streak</div>
          <div className="text-xl font-semibold text-ink tabular-nums mt-0.5 flex items-center gap-1.5">
            <Flame className="w-4 h-4 text-amber-500" />
            <span>{summary.bestCurrentStreak}d</span>
          </div>
        </Card>
        <Card padding="sm">
          <div className="text-[11px] text-muted">30-Day Consistency</div>
          <div className="text-xl font-semibold text-ink tabular-nums mt-0.5">
            {summary.avgRate}%
          </div>
        </Card>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="inline-flex items-center gap-2 text-xs text-muted cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
            className="rounded border-hairline text-accent focus:ring-accent"
          />
          <span>Show archived habits</span>
        </label>

        <Button
          size="sm"
          leftIcon={<Plus className="w-3.5 h-3.5" />}
          onClick={openCreateModal}
        >
          New Habit
        </Button>
      </div>

      {/* Habits Grid */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SkeletonCard rows={5} />
          <SkeletonCard rows={5} />
          <SkeletonCard rows={5} />
          <SkeletonCard rows={5} />
        </div>
      ) : habits.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="w-5 h-5" />}
          title="No habits yet"
          description="Build calm, repeatable daily rituals and track your consistency over 90 days."
          action={
            <Button
              size="sm"
              leftIcon={<Plus className="w-3.5 h-3.5" />}
              onClick={openCreateModal}
            >
              Create First Habit
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {habits.map((habit) => {
            const target = Math.max(1, habit.targetPerDay || 1);
            const isBoolean = target === 1;
            const todayDone = habit.todayCount >= target;
            const pct = Math.min(100, Math.round((habit.todayCount / target) * 100));
            const logByDate = new Map<string, number>();
            for (const l of habit.logs || []) {
              logByDate.set(l.logDate, l.count);
            }
            if (habit.todayCount > 0) {
              logByDate.set(today, habit.todayCount);
            }
            const heatmapCells = build90DayHeatmap(habit, today);
            const busy = busyHabitId === habit.id;

            return (
              <Card
                key={habit.id}
                padding="md"
                className={cn(
                  'flex flex-col justify-between gap-4',
                  habit.isArchived && 'opacity-70 bg-sidebar/40',
                )}
              >
                {/* Header & Check-In Control */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: habit.color }}
                      />
                      <h3 className="text-sm font-semibold text-ink truncate">
                        {habit.title}
                      </h3>
                      <Badge variant="outline" size="sm" className="capitalize">
                        {habit.frequency}
                      </Badge>
                      {habit.isArchived && (
                        <Badge variant="muted" size="sm">
                          Archived
                        </Badge>
                      )}
                    </div>
                    {habit.description && (
                      <p className="text-xs text-muted mt-1 line-clamp-2 leading-relaxed">
                        {habit.description}
                      </p>
                    )}
                  </div>

                  {/* Boolean vs Numeric Check-in */}
                  <div className="shrink-0">
                    {isBoolean ? (
                      <button
                        type="button"
                        disabled={busy || habit.isArchived}
                        onClick={() =>
                          void handleLog(habit, today, todayDone ? 0 : 1)
                        }
                        className={cn(
                          'h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-all disabled:opacity-50',
                          todayDone
                            ? 'text-white border-transparent shadow-subtle'
                            : 'bg-canvas text-ink border-hairline hover:bg-sidebar',
                        )}
                        style={
                          todayDone
                            ? { backgroundColor: habit.color }
                            : undefined
                        }
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{todayDone ? 'Done' : 'Check in'}</span>
                      </button>
                    ) : (
                      <div className="inline-flex items-center rounded-lg border border-hairline bg-canvas p-0.5">
                        <IconButton
                          label={`Decrease ${habit.title}`}
                          size="sm"
                          disabled={busy || habit.isArchived || habit.todayCount <= 0}
                          onClick={() =>
                            void handleLog(
                              habit,
                              today,
                              Math.max(0, habit.todayCount - 1),
                            )
                          }
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </IconButton>
                        <span className="px-2 text-xs font-medium tabular-nums text-ink whitespace-nowrap">
                          {habit.todayCount} / {target} {habit.unit}
                        </span>
                        <IconButton
                          label={`Increase ${habit.title}`}
                          size="sm"
                          disabled={busy || habit.isArchived}
                          onClick={() =>
                            void handleLog(habit, today, habit.todayCount + 1)
                          }
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </IconButton>
                      </div>
                    )}
                  </div>
                </div>

                {/* Numeric progress bar */}
                {!isBoolean && (
                  <div className="space-y-1">
                    <div className="h-1.5 w-full rounded-full bg-sidebar overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: habit.color,
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Streak Badges */}
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={habit.currentStreak > 0 ? 'accent' : 'muted'}
                    size="sm"
                    className="tabular-nums"
                  >
                    <Flame className="w-3 h-3" />
                    {habit.currentStreak}d streak
                  </Badge>
                  <Badge variant="default" size="sm" className="tabular-nums">
                    <Award className="w-3 h-3 text-muted" />
                    Best {habit.longestStreak}d
                  </Badge>
                  <Badge variant="outline" size="sm" className="tabular-nums">
                    30d rate: {habit.completionRate}%
                  </Badge>
                </div>

                {/* Interactive 7-day Strip */}
                <div className="pt-2 border-t border-hairline">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-medium text-muted">
                      Last 7 days
                    </span>
                    <span className="text-[10px] text-muted">
                      Click any day to toggle
                    </span>
                  </div>
                  <div className="grid grid-cols-7 gap-1.5">
                    {last7Days.map((dateStr) => {
                      const cnt = logByDate.get(dateStr) ?? 0;
                      const met = cnt >= target;
                      const partial = cnt > 0 && cnt < target;
                      const isToday = dateStr === today;
                      const dayNum = Number(dateStr.slice(8, 10));

                      return (
                        <button
                          key={dateStr}
                          type="button"
                          disabled={busy || habit.isArchived}
                          title={`${formatDate(dateStr)}: ${cnt} / ${target} ${habit.unit}`}
                          onClick={() =>
                            void handleLog(habit, dateStr, cnt > 0 ? 0 : target)
                          }
                          className={cn(
                            'flex flex-col items-center justify-center py-1.5 rounded-lg border text-[11px] transition-all disabled:opacity-50',
                            met
                              ? 'text-white border-transparent'
                              : partial
                                ? 'bg-accent-soft text-ink border-accent/30'
                                : 'bg-canvas text-muted border-hairline hover:text-ink hover:border-muted/50',
                            isToday && 'ring-1 ring-accent ring-offset-1 ring-offset-surface',
                          )}
                          style={
                            met ? { backgroundColor: habit.color } : undefined
                          }
                        >
                          <span className="text-[9px] uppercase opacity-80 leading-none">
                            {getWeekdayShort(dateStr)}
                          </span>
                          <span className="font-medium tabular-nums mt-0.5 leading-none">
                            {dayNum}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 90-Day GitHub-style SVG Consistency Heatmap */}
                <div className="pt-2 border-t border-hairline flex items-end justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-medium text-muted mb-1.5">
                      90-day consistency
                    </div>
                    <svg
                      viewBox="0 0 180 96"
                      className="w-full max-w-[230px] h-auto block"
                      role="img"
                      aria-label={`90-day consistency heatmap for ${habit.title}`}
                    >
                      {heatmapCells.map((cell) => {
                        const x = cell.col * 14;
                        const y = cell.row * 14;
                        const opacity =
                          cell.ratio === 0
                            ? 1
                            : cell.ratio < 0.5
                              ? 0.35
                              : cell.ratio < 1
                                ? 0.65
                                : 1;
                        return (
                          <rect
                            key={cell.date}
                            x={x}
                            y={y}
                            width={11}
                            height={11}
                            rx={2.5}
                            fill={
                              cell.ratio > 0
                                ? habit.color
                                : 'rgb(var(--sidebar-rgb))'
                            }
                            fillOpacity={opacity}
                            stroke={
                              cell.date === today
                                ? 'rgb(var(--ink-rgb))'
                                : 'rgb(var(--hairline-rgb))'
                            }
                            strokeWidth={cell.date === today ? 1.1 : 0.7}
                          >
                            <title>
                              {`${cell.date}: ${cell.count} / ${target} ${habit.unit}`}
                            </title>
                          </rect>
                        );
                      })}
                    </svg>
                  </div>

                  {/* Card Actions */}
                  <div className="flex items-center gap-1 shrink-0">
                    <IconButton
                      label="Edit habit"
                      size="sm"
                      onClick={() => openEditModal(habit)}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </IconButton>
                    <IconButton
                      label={habit.isArchived ? 'Restore habit' : 'Archive habit'}
                      size="sm"
                      onClick={() => void handleToggleArchive(habit)}
                    >
                      {habit.isArchived ? (
                        <ArchiveRestore className="w-3.5 h-3.5" />
                      ) : (
                        <Archive className="w-3.5 h-3.5" />
                      )}
                    </IconButton>
                    <IconButton
                      label="Delete habit"
                      size="sm"
                      className="hover:text-red-600 dark:hover:text-red-400"
                      onClick={() => setDeleteTarget(habit)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </IconButton>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Habit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingHabit ? 'Edit Habit' : 'New Habit'}
        description="Define a sustainable daily or weekly practice."
        size="md"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setModalOpen(false)}
              disabled={savingForm}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="habit-form"
              size="sm"
              loading={savingForm}
            >
              {editingHabit ? 'Save Changes' : 'Create Habit'}
            </Button>
          </>
        }
      >
        <form id="habit-form" onSubmit={handleSaveHabit} className="space-y-4">
          <Input
            label="Habit Title"
            required
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            placeholder="e.g., Morning Deep Reading"
          />

          <Textarea
            label="Description"
            rows={2}
            value={form.description}
            onChange={(e) =>
              setForm((f) => ({ ...f, description: e.target.value }))
            }
            placeholder="What does completing this look like?"
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select
              label="Frequency"
              value={form.frequency}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  frequency: e.target.value as HabitFrequency,
                }))
              }
              options={FREQUENCY_OPTIONS}
            />
            <Input
              label="Daily Target"
              type="number"
              min={1}
              max={999}
              value={form.targetPerDay}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  targetPerDay: Math.max(1, Number(e.target.value) || 1),
                }))
              }
            />
            <Input
              label="Unit"
              value={form.unit}
              onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
              placeholder="times, min, pages"
            />
          </div>

          <div>
            <div className="text-xs font-medium text-ink/90 mb-2">
              Accent Color
            </div>
            <div className="flex flex-wrap gap-2">
              {HABIT_COLORS.map((c) => {
                const selected = form.color === c.value;
                return (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, color: c.value }))}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs border transition-colors',
                      selected
                        ? 'border-ink bg-sidebar text-ink font-medium'
                        : 'border-hairline bg-surface text-muted hover:text-ink',
                    )}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: c.value }}
                    />
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteHabit}
        loading={deleting}
        title="Delete habit?"
        description={
          deleteTarget
            ? `Permanently delete "${deleteTarget.title}" and all its check-in history?`
            : undefined
        }
        confirmLabel="Delete Habit"
      />
    </div>
  );
};
