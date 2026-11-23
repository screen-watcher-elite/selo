import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  FolderKanban,
  Minus,
  Plus,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Goal,
  GoalStatus,
  KeyResult,
  Project,
} from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { cn } from '../../lib/utils';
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

interface GoalFormState {
  title: string;
  description: string;
  timeframe: string;
  status: GoalStatus;
  projectId: string;
  progress: number;
  keyResults: KeyResult[];
}

function makeKrId(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `kr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function computeProgressFromKRs(krs: KeyResult[]): number {
  if (!krs || krs.length === 0) return 0;
  const sum = krs.reduce((acc, kr) => {
    const target = Math.max(1, Number(kr.target) || 1);
    const ratio = Math.min(1, Math.max(0, (Number(kr.current) || 0) / target));
    return acc + ratio;
  }, 0);
  return Math.round((sum / krs.length) * 100);
}

const DEFAULT_GOAL_FORM: GoalFormState = {
  title: '',
  description: '',
  timeframe: 'Q4 2026',
  status: 'active',
  projectId: '',
  progress: 0,
  keyResults: [],
};

const CircularProgressRing: React.FC<{
  progress: number;
  completed?: boolean;
}> = ({ progress, completed }) => {
  const safe = Math.min(100, Math.max(0, Math.round(progress || 0)));
  const size = 58;
  const stroke = 4.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (safe / 100) * circumference;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0">
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgb(var(--hairline-rgb))"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={
            completed || safe >= 100
              ? '#10B981'
              : 'rgb(var(--accent-rgb))'
          }
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-300"
        />
      </svg>
      <span className="absolute text-xs font-semibold tabular-nums text-ink">
        {safe}%
      </span>
    </div>
  );
};

export const GoalsTab: React.FC = () => {
  const { navigate, toast, refreshKey, triggerRefresh } = useApp();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<GoalStatus | 'all'>('active');
  const [timeframeFilter, setTimeframeFilter] = useState<string>('all');
  const [updatingGoalId, setUpdatingGoalId] = useState<string | null>(null);
  const [draftKrInputs, setDraftKrInputs] = useState<Record<string, string>>({});

  // Modal state
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [form, setForm] = useState<GoalFormState>(DEFAULT_GOAL_FORM);
  const [savingForm, setSavingForm] = useState<boolean>(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<Goal | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  const skipNextRefreshRef = React.useRef<boolean>(false);
  const hasLoadedRef = React.useRef<boolean>(false);

  const fetchData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [goalsRes, projectsRes] = await Promise.all([
          api.get<Goal[]>('/api/goals'),
          api.get<Project[]>('/api/projects').catch(() => [] as Project[]),
        ]);
        setGoals(Array.isArray(goalsRes) ? goalsRes : []);
        setProjects(Array.isArray(projectsRes) ? projectsRes : []);
        hasLoadedRef.current = true;
      } catch (err) {
        toast(
          err instanceof Error ? err.message : 'Failed to load goals',
          'error',
        );
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    if (skipNextRefreshRef.current) {
      skipNextRefreshRef.current = false;
      return;
    }
    void fetchData(hasLoadedRef.current);
  }, [fetchData, refreshKey]);

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const timeframes = useMemo(() => {
    const set = new Set<string>();
    for (const g of goals) {
      if (g.timeframe?.trim()) set.add(g.timeframe.trim());
    }
    return Array.from(set).sort();
  }, [goals]);

  const filteredGoals = useMemo(() => {
    return goals.filter((g) => {
      if (statusFilter !== 'all' && g.status !== statusFilter) return false;
      if (timeframeFilter !== 'all' && g.timeframe !== timeframeFilter) {
        return false;
      }
      return true;
    });
  }, [goals, statusFilter, timeframeFilter]);

  const updateKeyResultValue = async (
    goal: Goal,
    krId: string,
    nextCurrent: number,
  ) => {
    const updatedKRs = goal.keyResults.map((kr) => {
      if (kr.id !== krId) return kr;
      return {
        ...kr,
        current: Math.max(0, Number.isFinite(nextCurrent) ? nextCurrent : 0),
      };
    });

    const optimisticProgress = computeProgressFromKRs(updatedKRs);
    setGoals((prev) =>
      prev.map((g) =>
        g.id === goal.id
          ? { ...g, keyResults: updatedKRs, progress: optimisticProgress }
          : g,
      ),
    );
    setUpdatingGoalId(goal.id);

    try {
      // Omit `progress` so the backend automatically recalculates it from `keyResults`
      const saved = await api.patch<Goal>(`/api/goals/${goal.id}`, {
        keyResults: updatedKRs,
      });
      setGoals((prev) => prev.map((g) => (g.id === goal.id ? saved : g)));
      skipNextRefreshRef.current = true;
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to update key result',
        'error',
      );
      void fetchData(true);
    } finally {
      setUpdatingGoalId(null);
    }
  };

  const handleStatusChange = async (goal: Goal, status: GoalStatus) => {
    try {
      const saved = await api.patch<Goal>(`/api/goals/${goal.id}`, { status });
      setGoals((prev) => prev.map((g) => (g.id === goal.id ? saved : g)));
      triggerRefresh();
      toast(`Goal marked ${status}`, 'default');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Could not update goal status',
        'error',
      );
    }
  };

  const openCreateModal = () => {
    setEditingGoal(null);
    setForm({
      ...DEFAULT_GOAL_FORM,
      keyResults: [
        { id: makeKrId(), title: '', current: 0, target: 10, unit: 'items' },
      ],
    });
    setModalOpen(true);
  };

  const openEditModal = (goal: Goal) => {
    setEditingGoal(goal);
    setForm({
      title: goal.title,
      description: goal.description || '',
      timeframe: goal.timeframe || '',
      status: goal.status,
      projectId: goal.projectId || '',
      progress: goal.progress || 0,
      keyResults: goal.keyResults.map((kr) => ({ ...kr })),
    });
    setModalOpen(true);
  };

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      toast('Please enter a goal title', 'warning');
      return;
    }

    const cleanKRs: KeyResult[] = form.keyResults
      .filter((kr) => kr.title.trim().length > 0)
      .map((kr) => ({
        id: kr.id || makeKrId(),
        title: kr.title.trim(),
        current: Math.max(0, Number(kr.current) || 0),
        target: Math.max(1, Number(kr.target) || 1),
        unit: kr.unit.trim() || 'units',
      }));

    setSavingForm(true);
    try {
      const payload: Record<string, unknown> = {
        title: form.title.trim(),
        description: form.description.trim(),
        timeframe: form.timeframe.trim(),
        status: form.status,
        projectId: form.projectId || null,
        keyResults: cleanKRs,
      };
      if (cleanKRs.length === 0) {
        payload.progress = Math.min(
          100,
          Math.max(0, Number(form.progress) || 0),
        );
      }

      if (editingGoal) {
        await api.patch(`/api/goals/${editingGoal.id}`, payload);
        toast('Goal updated', 'success');
      } else {
        await api.post('/api/goals', payload);
        toast('Goal created', 'success');
      }
      setModalOpen(false);
      await fetchData();
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to save goal',
        'error',
      );
    } finally {
      setSavingForm(false);
    }
  };

  const handleDeleteGoal = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/goals/${deleteTarget.id}`);
      toast('Goal deleted', 'default');
      setDeleteTarget(null);
      await fetchData();
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to delete goal',
        'error',
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filter & Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-sidebar border border-hairline">
            {(['all', 'active', 'completed', 'archived'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={cn(
                  'px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors',
                  statusFilter === st
                    ? 'bg-surface text-ink shadow-subtle'
                    : 'text-muted hover:text-ink',
                )}
              >
                {st}
              </button>
            ))}
          </div>

          <Select
            selectSize="sm"
            value={timeframeFilter}
            onChange={(e) => setTimeframeFilter(e.target.value)}
            aria-label="Filter by timeframe"
            options={[
              { value: 'all', label: 'All Timeframes' },
              ...timeframes.map((tf) => ({ value: tf, label: tf })),
            ]}
          />
        </div>

        <Button
          size="sm"
          leftIcon={<Plus className="w-3.5 h-3.5" />}
          onClick={openCreateModal}
        >
          New Goal
        </Button>
      </div>

      {/* Goals Grid */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SkeletonCard rows={5} />
          <SkeletonCard rows={5} />
        </div>
      ) : filteredGoals.length === 0 ? (
        <EmptyState
          icon={<Target className="w-5 h-5" />}
          title="No goals match this filter"
          description="Set clear outcomes with measurable Key Results and link them to your active projects."
          action={
            <Button
              size="sm"
              leftIcon={<Plus className="w-3.5 h-3.5" />}
              onClick={openCreateModal}
            >
              Create Goal
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredGoals.map((goal) => {
            const linkedProject = goal.projectId
              ? projectMap.get(goal.projectId)
              : undefined;
            const busy = updatingGoalId === goal.id;

            return (
              <Card key={goal.id} padding="md" className="flex flex-col gap-4">
                {/* Header */}
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <CircularProgressRing
                      progress={goal.progress}
                      completed={goal.status === 'completed'}
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {goal.timeframe && (
                          <Badge variant="accent" size="sm">
                            {goal.timeframe}
                          </Badge>
                        )}
                        <Badge
                          variant={
                            goal.status === 'completed'
                              ? 'success'
                              : goal.status === 'archived'
                                ? 'muted'
                                : 'outline'
                          }
                          size="sm"
                          className="capitalize"
                        >
                          {goal.status}
                        </Badge>
                        {linkedProject && (
                          <button
                            type="button"
                            onClick={() =>
                              navigate('projects', {
                                projectId: linkedProject.id,
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-sidebar/70 hover:bg-sidebar px-2 py-0.5 text-[11px] font-medium text-ink transition-colors"
                          >
                            <FolderKanban className="w-3 h-3 text-muted" />
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: linkedProject.color }}
                            />
                            <span className="truncate max-w-[140px]">
                              {linkedProject.title}
                            </span>
                          </button>
                        )}
                      </div>

                      <h3 className="text-base font-semibold text-ink tracking-tight leading-snug">
                        {goal.title}
                      </h3>

                      {goal.description && (
                        <p className="text-xs text-muted leading-relaxed">
                          {goal.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {goal.status === 'active' && (
                      <IconButton
                        label="Mark goal completed"
                        size="sm"
                        onClick={() =>
                          void handleStatusChange(goal, 'completed')
                        }
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      </IconButton>
                    )}
                    <IconButton
                      label="Edit goal"
                      size="sm"
                      onClick={() => openEditModal(goal)}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </IconButton>
                    <IconButton
                      label="Delete goal"
                      size="sm"
                      className="hover:text-red-600 dark:hover:text-red-400"
                      onClick={() => setDeleteTarget(goal)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </IconButton>
                  </div>
                </div>

                {/* Key Results List */}
                <div className="pt-3 border-t border-hairline space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-muted">
                    <span>Key Results ({goal.keyResults.length})</span>
                    {busy && <span>Updating…</span>}
                  </div>

                  {goal.keyResults.length === 0 ? (
                    <p className="text-xs text-muted italic">
                      No key results attached. Edit goal to add measurable milestones.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {goal.keyResults.map((kr) => {
                        const target = Math.max(1, kr.target || 1);
                        const pct = Math.min(
                          100,
                          Math.round(((kr.current || 0) / target) * 100),
                        );
                        const step = target >= 100 ? Math.max(1, Math.round(target / 20)) : 1;

                        return (
                          <div
                            key={kr.id}
                            className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2 space-y-1.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-medium text-ink">
                                {kr.title}
                              </span>

                              <div className="inline-flex items-center gap-1">
                                <IconButton
                                  label={`Decrease ${kr.title}`}
                                  size="sm"
                                  disabled={kr.current <= 0}
                                  onClick={() =>
                                    void updateKeyResultValue(
                                      goal,
                                      kr.id,
                                      Math.max(0, kr.current - step),
                                    )
                                  }
                                >
                                  <Minus className="w-3 h-3" />
                                </IconButton>
                                <input
                                  type="number"
                                  min={0}
                                  aria-label={`${kr.title} current value`}
                                  value={
                                    draftKrInputs[kr.id] !== undefined
                                      ? draftKrInputs[kr.id]
                                      : String(kr.current)
                                  }
                                  onFocus={() =>
                                    setDraftKrInputs((prev) => ({
                                      ...prev,
                                      [kr.id]: String(kr.current),
                                    }))
                                  }
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    setDraftKrInputs((prev) => ({
                                      ...prev,
                                      [kr.id]: raw,
                                    }));
                                  }}
                                  onBlur={() => {
                                    const raw = draftKrInputs[kr.id];
                                    setDraftKrInputs((prev) => {
                                      const next = { ...prev };
                                      delete next[kr.id];
                                      return next;
                                    });
                                    if (raw !== undefined) {
                                      const val = Math.max(0, Number(raw) || 0);
                                      if (val !== kr.current) {
                                        void updateKeyResultValue(goal, kr.id, val);
                                      }
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.currentTarget.blur();
                                    }
                                  }}
                                  className="w-14 h-6 px-1.5 text-center rounded border border-hairline bg-surface text-xs font-medium tabular-nums text-ink focus:outline-none focus:border-accent"
                                />
                                <span className="text-[11px] text-muted tabular-nums whitespace-nowrap">
                                  / {kr.target} {kr.unit}
                                </span>
                                <IconButton
                                  label={`Increase ${kr.title}`}
                                  size="sm"
                                  onClick={() =>
                                    void updateKeyResultValue(
                                      goal,
                                      kr.id,
                                      kr.current + step,
                                    )
                                  }
                                >
                                  <Plus className="w-3 h-3" />
                                </IconButton>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-1.5 rounded-full bg-sidebar overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-accent transition-all duration-300"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span className="text-[10px] text-muted tabular-nums w-8 text-right">
                                {pct}%
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Goal Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingGoal ? 'Edit Goal & OKRs' : 'New Goal & OKRs'}
        description="Connect high-level outcomes to measurable Key Results."
        size="lg"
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
              form="goal-form"
              size="sm"
              loading={savingForm}
            >
              {editingGoal ? 'Save Changes' : 'Create Goal'}
            </Button>
          </>
        }
      >
        <form id="goal-form" onSubmit={handleSaveGoal} className="space-y-4">
          <Input
            label="Goal Objective"
            required
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            placeholder="e.g., Ship calm, zero-friction personal workspace v1"
          />

          <Textarea
            label="Description"
            rows={2}
            value={form.description}
            onChange={(e) =>
              setForm((f) => ({ ...f, description: e.target.value }))
            }
            placeholder="Why does this goal matter this quarter?"
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Timeframe"
              value={form.timeframe}
              onChange={(e) =>
                setForm((f) => ({ ...f, timeframe: e.target.value }))
              }
              placeholder="e.g., Q4 2026"
            />
            <Select
              label="Status"
              value={form.status}
              onChange={(e) =>
                setForm((f) => ({ ...f, status: e.target.value as GoalStatus }))
              }
              options={[
                { value: 'active', label: 'Active' },
                { value: 'completed', label: 'Completed' },
                { value: 'archived', label: 'Archived' },
              ]}
            />
            <Select
              label="Linked Project"
              value={form.projectId}
              onChange={(e) =>
                setForm((f) => ({ ...f, projectId: e.target.value }))
              }
              options={[
                { value: '', label: 'None' },
                ...projects.map((p) => ({ value: p.id, label: p.title })),
              ]}
            />
          </div>

          {/* Dynamic Key Results Builder */}
          <div className="pt-2 border-t border-hairline space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-ink">
                  Key Results
                </div>
                <p className="text-[11px] text-muted">
                  Goal progress automatically recalculates from Key Result ratios.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leftIcon={<Plus className="w-3.5 h-3.5" />}
                onClick={() =>
                  setForm((f) => ({
                    ...f,
                    keyResults: [
                      ...f.keyResults,
                      {
                        id: makeKrId(),
                        title: '',
                        current: 0,
                        target: 10,
                        unit: 'items',
                      },
                    ],
                  }))
                }
              >
                Add Key Result
              </Button>
            </div>

            {form.keyResults.length === 0 ? (
              <div className="rounded-lg border border-dashed border-hairline p-3 space-y-2">
                <p className="text-xs text-muted">
                  No Key Results added. Set manual progress or add a Key Result above.
                </p>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={form.progress}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        progress: Number(e.target.value),
                      }))
                    }
                    className="flex-1 accent-current"
                  />
                  <span className="text-xs font-medium tabular-nums w-10 text-right">
                    {form.progress}%
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {form.keyResults.map((kr, idx) => (
                  <div
                    key={kr.id}
                    className="grid grid-cols-12 gap-2 items-center rounded-lg border border-hairline bg-sidebar/40 p-2"
                  >
                    <div className="col-span-12 sm:col-span-5">
                      <Input
                        inputSize="sm"
                        value={kr.title}
                        onChange={(e) => {
                          const val = e.target.value;
                          setForm((f) => ({
                            ...f,
                            keyResults: f.keyResults.map((item, i) =>
                              i === idx ? { ...item, title: val } : item,
                            ),
                          }));
                        }}
                        placeholder="Key result metric…"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <Input
                        inputSize="sm"
                        type="number"
                        min={0}
                        value={kr.current}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          setForm((f) => ({
                            ...f,
                            keyResults: f.keyResults.map((item, i) =>
                              i === idx ? { ...item, current: val } : item,
                            ),
                          }));
                        }}
                        title="Current"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <Input
                        inputSize="sm"
                        type="number"
                        min={1}
                        value={kr.target}
                        onChange={(e) => {
                          const val = Math.max(1, Number(e.target.value) || 1);
                          setForm((f) => ({
                            ...f,
                            keyResults: f.keyResults.map((item, i) =>
                              i === idx ? { ...item, target: val } : item,
                            ),
                          }));
                        }}
                        title="Target"
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-2">
                      <Input
                        inputSize="sm"
                        value={kr.unit}
                        onChange={(e) => {
                          const val = e.target.value;
                          setForm((f) => ({
                            ...f,
                            keyResults: f.keyResults.map((item, i) =>
                              i === idx ? { ...item, unit: val } : item,
                            ),
                          }));
                        }}
                        placeholder="unit"
                      />
                    </div>
                    <div className="col-span-1 flex justify-end">
                      <IconButton
                        label="Remove key result"
                        size="sm"
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            keyResults: f.keyResults.filter(
                              (_, i) => i !== idx,
                            ),
                          }))
                        }
                      >
                        <X className="w-3.5 h-3.5" />
                      </IconButton>
                    </div>
                  </div>
                ))}
                <div className="text-right text-xs text-muted tabular-nums">
                  Computed Progress:{' '}
                  <span className="font-semibold text-ink">
                    {computeProgressFromKRs(
                      form.keyResults.filter((kr) => kr.title.trim()),
                    )}
                    %
                  </span>
                </div>
              </div>
            )}
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteGoal}
        loading={deleting}
        title="Delete goal?"
        description={
          deleteTarget
            ? `Permanently delete "${deleteTarget.title}" and its Key Results?`
            : undefined
        }
        confirmLabel="Delete Goal"
      />
    </div>
  );
};
