import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Columns3,
  Grid2x2,
  List as ListIcon,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Search,
} from 'lucide-react';
import type {
  EisenhowerQuadrant,
  Project,
  Task,
  TaskPriority,
  TaskRecurrence,
  TaskStatus,
} from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api, ApiError } from '../../lib/api';
import {
  cn,
  formatShortDate,
  parseTags,
  todayStr,
} from '../../lib/utils';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  SkeletonCard,
  Tabs,
  Textarea,
} from '../../components/ui';
import { TaskDetailDrawer } from './TaskDetailDrawer';
import {
  EISENHOWER_QUADRANTS,
  RECURRENCE_OPTIONS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  getPriorityMeta,
  getStatusMeta,
} from './taskConstants';

type TaskViewMode = 'list' | 'kanban' | 'matrix';
type ListGroupBy = 'status' | 'priority';

export const TasksView: React.FC = () => {
  const { navParams, timer, toast, refreshKey, triggerRefresh } = useApp();

  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState<string>('');
  const [projectFilter, setProjectFilter] = useState<string>(() =>
    typeof navParams.projectId === 'string' ? navParams.projectId : 'all',
  );
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // View Mode
  const [viewMode, setViewMode] = useState<TaskViewMode>('list');
  const [listGroupBy, setListGroupBy] = useState<ListGroupBy>('status');
  const [expandedTaskIds, setExpandedTaskIds] = useState<Set<string>>(
    new Set(),
  );

  // Selected Task for Detail Drawer
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(() =>
    typeof navParams.taskId === 'string' ? navParams.taskId : null,
  );

  // Quick Add Task Modal
  const [addModalOpen, setAddModalOpen] = useState<boolean>(
    () => navParams.action === 'new',
  );
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newStatus, setNewStatus] = useState<TaskStatus>('todo');
  const [newPriority, setNewPriority] = useState<TaskPriority>('medium');
  const [newQuadrant, setNewQuadrant] = useState<EisenhowerQuadrant>('schedule');
  const [newProjectId, setNewProjectId] = useState('');
  const [newDueDate, setNewDueDate] = useState('');
  const [newEstMins, setNewEstMins] = useState('');
  const [newRecurrence, setNewRecurrence] = useState<TaskRecurrence>('none');
  const [newTags, setNewTags] = useState('');
  const [creatingTask, setCreatingTask] = useState(false);

  // Inline quick add text per group/column
  const [inlineDrafts, setInlineDrafts] = useState<Record<string, string>>({});

  // HTML5 Drag & Drop state
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);

  // Sync incoming navParams
  useEffect(() => {
    if (typeof navParams.projectId === 'string' && navParams.projectId) {
      setProjectFilter(navParams.projectId);
    }
    if (typeof navParams.taskId === 'string' && navParams.taskId) {
      setSelectedTaskId(navParams.taskId);
    }
    if (navParams.action === 'new') {
      setAddModalOpen(true);
    }
  }, [navParams]);

  const fetchData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const [taskList, projectList] = await Promise.all([
          api.get<Task[]>('/api/tasks'),
          api.get<Project[]>('/api/projects'),
        ]);
        setTasks(taskList);
        setProjects(projectList);
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.message : 'Failed to load tasks';
        setError(msg);
        if (!silent) toast(msg, 'error');
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    void fetchData(tasks.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (projectFilter === 'none' && t.projectId !== null) return false;
      if (
        projectFilter !== 'all' &&
        projectFilter !== 'none' &&
        t.projectId !== projectFilter
      ) {
        return false;
      }
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (statusFilter === 'active' && t.status === 'done') return false;
      if (
        statusFilter !== 'all' &&
        statusFilter !== 'active' &&
        t.status !== statusFilter
      ) {
        return false;
      }
      if (q) {
        const hay = `${t.title} ${t.description} ${t.tags.join(' ')} ${t.projectTitle || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [priorityFilter, projectFilter, search, statusFilter, tasks]);

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) || null,
    [selectedTaskId, tasks],
  );

  const today = todayStr();

  const handleToggleComplete = async (task: Task) => {
    const nextStatus: TaskStatus = task.status === 'done' ? 'todo' : 'done';
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, status: nextStatus } : t)),
    );
    try {
      await api.patch<Task>(`/api/tasks/${task.id}`, { status: nextStatus });
      toast(
        nextStatus === 'done'
          ? task.recurrence !== 'none'
            ? 'Task completed · next occurrence scheduled'
            : 'Task completed'
          : 'Task reopened',
        nextStatus === 'done' ? 'success' : 'default',
      );
      await fetchData(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Failed to update task',
        'error',
      );
      await fetchData(true);
    }
  };

  const handleInlineQuickAdd = async (
    key: string,
    defaults: {
      status?: TaskStatus;
      priority?: TaskPriority;
      quadrant?: EisenhowerQuadrant;
    },
  ) => {
    const title = (inlineDrafts[key] || '').trim();
    if (!title) return;

    setInlineDrafts((prev) => ({ ...prev, [key]: '' }));
    try {
      await api.post<Task>('/api/tasks', {
        title,
        status: defaults.status || 'todo',
        priority: defaults.priority || 'medium',
        quadrant: defaults.quadrant || 'schedule',
        projectId:
          projectFilter !== 'all' && projectFilter !== 'none'
            ? projectFilter
            : null,
      });
      toast('Task added', 'success');
      await fetchData(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not create task',
        'error',
      );
    }
  };

  const openQuickAddModal = (preset?: {
    status?: TaskStatus;
    quadrant?: EisenhowerQuadrant;
  }) => {
    setNewTitle('');
    setNewDesc('');
    setNewStatus(preset?.status || 'todo');
    setNewPriority('medium');
    setNewQuadrant(preset?.quadrant || 'schedule');
    setNewProjectId(
      projectFilter !== 'all' && projectFilter !== 'none' ? projectFilter : '',
    );
    setNewDueDate('');
    setNewEstMins('');
    setNewRecurrence('none');
    setNewTags('');
    setAddModalOpen(true);
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTitle.trim();
    if (!clean || creatingTask) return;
    setCreatingTask(true);
    try {
      await api.post<Task>('/api/tasks', {
        title: clean,
        description: newDesc.trim(),
        status: newStatus,
        priority: newPriority,
        quadrant: newQuadrant,
        projectId: newProjectId || null,
        dueDate: newDueDate || null,
        estimatedMinutes: newEstMins.trim()
          ? Math.max(1, parseInt(newEstMins, 10) || 0)
          : null,
        recurrence: newRecurrence,
        tags: parseTags(newTags),
      });
      toast('Task created', 'success');
      setAddModalOpen(false);
      await fetchData(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Failed to create task',
        'error',
      );
    } finally {
      setCreatingTask(false);
    }
  };

  const handleReorderMove = async (
    taskId: string,
    updates: { status?: TaskStatus; quadrant?: EisenhowerQuadrant },
    targetTaskId?: string,
  ) => {
    const moving = tasks.find((t) => t.id === taskId);
    if (!moving) return;

    const targetStatus = updates.status ?? moving.status;
    const targetQuadrant = updates.quadrant ?? moving.quadrant;

    const updatedTasks = tasks.map((t) =>
      t.id === taskId
        ? { ...t, status: targetStatus, quadrant: targetQuadrant }
        : t,
    );

    const groupPredicate = (t: Task) =>
      updates.status !== undefined
        ? t.status === targetStatus
        : t.quadrant === targetQuadrant;

    const groupItems = updatedTasks
      .filter((t) => groupPredicate(t) && t.id !== taskId)
      .sort((a, b) => a.position - b.position);

    let insertIndex = groupItems.length;
    if (targetTaskId && targetTaskId !== taskId) {
      const idx = groupItems.findIndex((t) => t.id === targetTaskId);
      if (idx >= 0) insertIndex = idx;
    }

    const movedObj = updatedTasks.find((t) => t.id === taskId)!;
    groupItems.splice(insertIndex, 0, movedObj);

    const reorderPayload = groupItems.map((item, idx) => ({
      id: item.id,
      ...(updates.status !== undefined ? { status: targetStatus } : {}),
      ...(updates.quadrant !== undefined ? { quadrant: targetQuadrant } : {}),
      position: idx,
    }));

    const posMap = new Map(reorderPayload.map((r) => [r.id, r.position]));
    setTasks(
      updatedTasks.map((t) =>
        posMap.has(t.id) ? { ...t, position: posMap.get(t.id)! } : t,
      ),
    );

    try {
      await api.post('/api/tasks/reorder', { items: reorderPayload });
      await fetchData(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not reorder tasks',
        'error',
      );
      await fetchData(true);
    }
  };

  const toggleSubtasksExpanded = (taskId: string) => {
    setExpandedTaskIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  };

  const handleToggleSubtask = async (sub: Task) => {
    const nextStatus: TaskStatus = sub.status === 'done' ? 'todo' : 'done';
    try {
      await api.patch(`/api/tasks/${sub.id}`, { status: nextStatus });
      await fetchData(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Failed to update subtask',
        'error',
      );
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-ink tracking-tight">
            Tasks
          </h1>
          <p className="text-xs text-muted mt-0.5">
            Plan by list, flow across Kanban stages, or prioritize with the Eisenhower Matrix.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Tabs
            variant="pill"
            size="sm"
            value={viewMode}
            onChange={(v) => setViewMode(v as TaskViewMode)}
            items={[
              {
                id: 'list',
                label: 'List',
                icon: <ListIcon className="w-3.5 h-3.5" />,
              },
              {
                id: 'kanban',
                label: 'Kanban',
                icon: <Columns3 className="w-3.5 h-3.5" />,
              },
              {
                id: 'matrix',
                label: 'Matrix',
                icon: <Grid2x2 className="w-3.5 h-3.5" />,
              },
            ]}
          />

          <Button
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => openQuickAddModal()}
          >
            Add Task
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <Card padding="sm" className="flex flex-wrap items-center gap-2.5">
        <Input
          inputSize="sm"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search tasks, tags…"
          leftIcon={<Search className="w-3.5 h-3.5" />}
          wrapperClassName="w-full sm:w-56"
        />

        <Select
          aria-label="Filter by project"
          selectSize="sm"
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          wrapperClassName="w-40"
        >
          <option value="all">All Projects</option>
          <option value="none">No Project</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </Select>

        <Select
          aria-label="Filter by priority"
          selectSize="sm"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          wrapperClassName="w-36"
        >
          <option value="all">All Priorities</option>
          {TASK_PRIORITIES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </Select>

        <Select
          aria-label="Filter by status"
          selectSize="sm"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          wrapperClassName="w-36"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active (Not Done)</option>
          {TASK_STATUSES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </Select>

        {viewMode === 'list' && (
          <div className="ml-auto flex items-center gap-1.5 text-xs">
            <span className="text-muted">Group:</span>
            <div className="inline-flex p-0.5 rounded-lg bg-sidebar border border-hairline">
              <button
                type="button"
                onClick={() => setListGroupBy('status')}
                className={cn(
                  'px-2 py-0.5 rounded-md text-xs font-medium transition-colors',
                  listGroupBy === 'status'
                    ? 'bg-surface text-ink shadow-subtle'
                    : 'text-muted hover:text-ink',
                )}
              >
                Status
              </button>
              <button
                type="button"
                onClick={() => setListGroupBy('priority')}
                className={cn(
                  'px-2 py-0.5 rounded-md text-xs font-medium transition-colors',
                  listGroupBy === 'priority'
                    ? 'bg-surface text-ink shadow-subtle'
                    : 'text-muted hover:text-ink',
                )}
              >
                Priority
              </button>
            </div>
          </div>
        )}
      </Card>

      {/* Main Content */}
      {loading && tasks.length === 0 ? (
        <div className="space-y-4">
          <SkeletonCard rows={4} />
          <SkeletonCard rows={3} />
        </div>
      ) : error && tasks.length === 0 ? (
        <EmptyState
          title="Could not load tasks"
          description={error}
          action={
            <Button
              size="sm"
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void fetchData(false)}
            >
              Retry
            </Button>
          }
        />
      ) : viewMode === 'list' ? (
        /* ---------------- 1. LIST VIEW ---------------- */
        <div className="space-y-4">
          {(listGroupBy === 'status'
            ? TASK_STATUSES.map((s) => ({
                key: s.id,
                label: s.label,
                dotClass: s.dotClass,
                items: filteredTasks
                  .filter((t) => t.status === s.id)
                  .sort((a, b) => a.position - b.position),
                defaults: { status: s.id },
              }))
            : TASK_PRIORITIES.map((p) => ({
                key: p.id,
                label: p.label,
                dotClass: p.dotClass,
                items: filteredTasks
                  .filter((t) => t.priority === p.id)
                  .sort((a, b) => a.position - b.position),
                defaults: { priority: p.id },
              }))
          )
            .filter(
              (group) =>
                statusFilter === 'all' ||
                listGroupBy !== 'status' ||
                statusFilter === group.key ||
                (statusFilter === 'active' && group.key !== 'done'),
            )
            .map((group) => (
              <Card key={group.key} padding="none" className="overflow-hidden">
                <div className="px-4 py-2.5 bg-sidebar/50 border-b border-hairline flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn('w-2 h-2 rounded-full', group.dotClass)}
                    />
                    <span className="text-xs font-semibold uppercase tracking-wider text-ink">
                      {group.label}
                    </span>
                    <Badge variant="muted" className="tabular-nums">
                      {group.items.length}
                    </Badge>
                  </div>
                </div>

                {group.items.length > 0 && (
                  <div className="divide-y divide-hairline">
                    {group.items.map((task) => {
                      const isDone = task.status === 'done';
                      const pMeta = getPriorityMeta(task.priority);
                      const hasSubs = (task.subtasks?.length || 0) > 0;
                      const expanded = expandedTaskIds.has(task.id);
                      const isOverdue =
                        !isDone && task.dueDate && task.dueDate < today;

                      return (
                        <div key={task.id}>
                          <div className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-sidebar/30 transition-colors group">
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              {hasSubs ? (
                                <button
                                  type="button"
                                  onClick={() => toggleSubtasksExpanded(task.id)}
                                  aria-label="Toggle subtasks"
                                  className="text-muted hover:text-ink p-0.5"
                                >
                                  {expanded ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              ) : (
                                <span className="w-4 shrink-0" />
                              )}

                              <button
                                type="button"
                                onClick={() => void handleToggleComplete(task)}
                                aria-label={`Toggle ${task.title}`}
                                className={cn(
                                  'w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors',
                                  isDone
                                    ? 'bg-accent border-accent text-accent-fg'
                                    : 'border-muted/50 bg-surface hover:border-accent',
                                )}
                              >
                                {isDone && (
                                  <Check className="w-3 h-3 stroke-[2.5]" />
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => setSelectedTaskId(task.id)}
                                className="text-left min-w-0 flex-1"
                              >
                                <span
                                  className={cn(
                                    'text-sm font-medium block truncate hover:text-accent transition-colors',
                                    isDone ? 'line-through text-muted' : 'text-ink',
                                  )}
                                >
                                  {task.title}
                                </span>
                              </button>
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0 text-xs">
                              {hasSubs && (
                                <span className="text-[11px] text-muted tabular-nums hidden sm:inline">
                                  {
                                    task.subtasks!.filter(
                                      (s) => s.status === 'done',
                                    ).length
                                  }
                                  /{task.subtasks!.length}
                                </span>
                              )}

                              {task.projectTitle && (
                                <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] text-muted bg-sidebar px-2 py-0.5 rounded-full border border-hairline">
                                  <span
                                    className="w-1.5 h-1.5 rounded-full"
                                    style={{
                                      backgroundColor:
                                        task.projectColor || '#3B6E52',
                                    }}
                                  />
                                  <span className="truncate max-w-[110px]">
                                    {task.projectTitle}
                                  </span>
                                </span>
                              )}

                              {task.recurrence !== 'none' && (
                                <Badge variant="accent" size="sm">
                                  <Repeat className="w-2.5 h-2.5" />
                                  <span className="capitalize">
                                    {task.recurrence}
                                  </span>
                                </Badge>
                              )}

                              {task.dueDate && (
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1 text-[11px] tabular-nums',
                                    isOverdue
                                      ? 'text-red-600 dark:text-red-400 font-medium'
                                      : 'text-muted',
                                  )}
                                >
                                  <Calendar className="w-3 h-3" />
                                  {formatShortDate(task.dueDate)}
                                </span>
                              )}

                              <Badge variant={pMeta.badgeVariant} size="sm" dot>
                                {pMeta.label}
                              </Badge>

                              {!isDone && (
                                <button
                                  type="button"
                                  onClick={() => timer.startTaskFocus(task)}
                                  title="Start Focus"
                                  aria-label={`Start focus on ${task.title}`}
                                  className="h-7 px-2 rounded-md border border-hairline bg-surface text-muted hover:text-ink hover:bg-sidebar inline-flex items-center gap-1 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity"
                                >
                                  <Play className="w-3 h-3 fill-current" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Expanded Subtasks */}
                          {hasSubs && expanded && (
                            <div className="bg-canvas/60 border-t border-hairline px-12 py-2 space-y-1.5">
                              {task.subtasks!.map((sub) => {
                                const subDone = sub.status === 'done';
                                return (
                                  <div
                                    key={sub.id}
                                    className="flex items-center gap-2 text-xs"
                                  >
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleToggleSubtask(sub)
                                      }
                                      className={cn(
                                        'w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0',
                                        subDone
                                          ? 'bg-accent border-accent text-accent-fg'
                                          : 'border-muted/50 bg-surface',
                                      )}
                                    >
                                      {subDone && (
                                        <Check className="w-2.5 h-2.5 stroke-[2.5]" />
                                      )}
                                    </button>
                                    <span
                                      className={cn(
                                        subDone
                                          ? 'line-through text-muted'
                                          : 'text-ink',
                                      )}
                                    >
                                      {sub.title}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Inline Quick Add */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleInlineQuickAdd(group.key, group.defaults);
                  }}
                  className="px-4 py-2 border-t border-hairline/70 flex items-center gap-2 bg-surface/50"
                >
                  <Plus className="w-3.5 h-3.5 text-muted shrink-0" />
                  <input
                    type="text"
                    value={inlineDrafts[group.key] || ''}
                    onChange={(e) =>
                      setInlineDrafts((prev) => ({
                        ...prev,
                        [group.key]: e.target.value,
                      }))
                    }
                    placeholder={`Quick add to ${group.label}…`}
                    className="flex-1 bg-transparent text-xs text-ink placeholder:text-muted/60 focus:outline-none py-1"
                  />
                  {(inlineDrafts[group.key] || '').trim() && (
                    <Button type="submit" size="sm" variant="ghost">
                      Add
                    </Button>
                  )}
                </form>
              </Card>
            ))}
        </div>
      ) : viewMode === 'kanban' ? (
        /* ---------------- 2. KANBAN BOARD (5 COLUMNS) ---------------- */
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-3.5 items-start overflow-x-auto pb-2">
          {TASK_STATUSES.map((col) => {
            const colTasks = filteredTasks
              .filter((t) => t.status === col.id)
              .sort((a, b) => a.position - b.position);
            const isOver = dragOverTarget === `col-${col.id}`;

            return (
              <div
                key={col.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDragOverTarget(`col-${col.id}`);
                }}
                onDragLeave={() => {
                  if (dragOverTarget === `col-${col.id}`) {
                    setDragOverTarget(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const id =
                    e.dataTransfer.getData('text/plain') || draggedTaskId;
                  setDragOverTarget(null);
                  setDraggedTaskId(null);
                  if (id) {
                    void handleReorderMove(id, { status: col.id });
                  }
                }}
                className={cn(
                  'rounded-xl border border-hairline bg-sidebar/40 p-2.5 flex flex-col gap-2.5 min-h-[340px] transition-colors',
                  isOver && 'border-accent bg-accent-soft/30',
                )}
              >
                <div className="flex items-center justify-between px-1 py-0.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn('w-2 h-2 rounded-full', col.dotClass)}
                    />
                    <span className="text-xs font-semibold text-ink">
                      {col.label}
                    </span>
                    <span className="text-[11px] text-muted tabular-nums">
                      {colTasks.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openQuickAddModal({ status: col.id })}
                    title={`Add task to ${col.label}`}
                    className="w-6 h-6 rounded-md text-muted hover:text-ink hover:bg-surface flex items-center justify-center"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-2 flex-1">
                  {colTasks.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-hairline px-3 py-6 text-center text-[11px] text-muted">
                      Drop tasks here
                    </div>
                  ) : (
                    colTasks.map((task) => {
                      const pMeta = getPriorityMeta(task.priority);
                      const isDone = task.status === 'done';
                      return (
                        <div
                          key={task.id}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData('text/plain', task.id);
                            e.dataTransfer.effectAllowed = 'move';
                            setDraggedTaskId(task.id);
                          }}
                          onDragEnd={() => {
                            setDraggedTaskId(null);
                            setDragOverTarget(null);
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const id =
                              e.dataTransfer.getData('text/plain') ||
                              draggedTaskId;
                            setDragOverTarget(null);
                            setDraggedTaskId(null);
                            if (id && id !== task.id) {
                              void handleReorderMove(
                                id,
                                { status: col.id },
                                task.id,
                              );
                            }
                          }}
                          className={cn(
                            'rounded-xl border border-hairline bg-surface p-3 shadow-subtle hover:border-muted/40 transition-all cursor-grab active:cursor-grabbing space-y-2 group',
                            draggedTaskId === task.id && 'opacity-50',
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedTaskId(task.id)}
                              className={cn(
                                'text-left text-xs font-medium leading-snug hover:text-accent transition-colors flex-1',
                                isDone ? 'line-through text-muted' : 'text-ink',
                              )}
                            >
                              {task.title}
                            </button>
                            {!isDone && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  timer.startTaskFocus(task);
                                }}
                                title="Start Focus"
                                className="text-muted hover:text-accent p-0.5 shrink-0"
                              >
                                <Play className="w-3 h-3 fill-current" />
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className="inline-flex items-center gap-1 text-muted">
                              <span
                                className={cn(
                                  'w-1.5 h-1.5 rounded-full',
                                  pMeta.dotClass,
                                )}
                              />
                              {pMeta.label}
                            </span>

                            {task.projectTitle && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sidebar text-muted truncate max-w-[110px]">
                                <span
                                  className="w-1.5 h-1.5 rounded-full shrink-0"
                                  style={{
                                    backgroundColor:
                                      task.projectColor || '#3B6E52',
                                  }}
                                />
                                <span className="truncate">
                                  {task.projectTitle}
                                </span>
                              </span>
                            )}

                            {task.dueDate && (
                              <span
                                className={cn(
                                  'tabular-nums ml-auto',
                                  !isDone && task.dueDate < today
                                    ? 'text-red-600 dark:text-red-400 font-medium'
                                    : 'text-muted',
                                )}
                              >
                                {formatShortDate(task.dueDate)}
                              </span>
                            )}
                          </div>

                          {/* Accessible quick-move status menu */}
                          <div className="pt-1.5 border-t border-hairline/70 flex items-center justify-between gap-2">
                            <select
                              aria-label={`Move ${task.title} to status`}
                              value={task.status}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                void handleReorderMove(task.id, {
                                  status: e.target.value as TaskStatus,
                                })
                              }
                              className="h-6 rounded border border-hairline bg-canvas px-1.5 text-[10px] text-muted hover:text-ink focus:outline-none focus:border-accent"
                            >
                              {TASK_STATUSES.map((s) => (
                                <option key={s.id} value={s.id}>
                                  Move: {s.label}
                                </option>
                              ))}
                            </select>

                            {task.subtasks && task.subtasks.length > 0 && (
                              <span className="text-[10px] text-muted tabular-nums">
                                {
                                  task.subtasks.filter(
                                    (s) => s.status === 'done',
                                  ).length
                                }
                                /{task.subtasks.length} sub
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* ---------------- 3. EISENHOWER MATRIX (2x2 GRID) ---------------- */
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {EISENHOWER_QUADRANTS.map((quad) => {
            const qTasks = filteredTasks
              .filter((t) => t.quadrant === quad.id)
              .sort((a, b) => a.position - b.position);
            const isOver = dragOverTarget === `quad-${quad.id}`;

            return (
              <Card
                key={quad.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDragOverTarget(`quad-${quad.id}`);
                }}
                onDragLeave={() => {
                  if (dragOverTarget === `quad-${quad.id}`) {
                    setDragOverTarget(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const id =
                    e.dataTransfer.getData('text/plain') || draggedTaskId;
                  setDragOverTarget(null);
                  setDraggedTaskId(null);
                  if (id) {
                    void handleReorderMove(id, { quadrant: quad.id });
                  }
                }}
                className={cn(
                  'border-l-4 min-h-[260px] flex flex-col justify-between transition-colors',
                  quad.accentClass,
                  isOver && 'bg-accent-soft/25 border-accent',
                )}
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-ink">
                          {quad.title}
                        </h3>
                        <Badge variant="muted" className="tabular-nums">
                          {qTasks.length}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted">{quad.subtitle}</p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      leftIcon={<Plus className="w-3.5 h-3.5" />}
                      onClick={() => openQuickAddModal({ quadrant: quad.id })}
                    >
                      Add
                    </Button>
                  </div>

                  {qTasks.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-hairline px-3 py-8 text-center text-xs text-muted">
                      Drag tasks here to assign to {quad.title}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {qTasks.map((task) => {
                        const isDone = task.status === 'done';
                        const sMeta = getStatusMeta(task.status);
                        return (
                          <div
                            key={task.id}
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData('text/plain', task.id);
                              e.dataTransfer.effectAllowed = 'move';
                              setDraggedTaskId(task.id);
                            }}
                            onDragEnd={() => {
                              setDraggedTaskId(null);
                              setDragOverTarget(null);
                            }}
                            className="rounded-lg border border-hairline bg-canvas/50 hover:bg-sidebar/60 px-3 py-2 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing group"
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => void handleToggleComplete(task)}
                                className={cn(
                                  'w-4 h-4 rounded border flex items-center justify-center shrink-0',
                                  isDone
                                    ? 'bg-accent border-accent text-accent-fg'
                                    : 'border-muted/50 bg-surface',
                                )}
                              >
                                {isDone && (
                                  <Check className="w-3 h-3 stroke-[2.5]" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setSelectedTaskId(task.id)}
                                className={cn(
                                  'text-left text-xs font-medium truncate hover:text-accent flex-1',
                                  isDone
                                    ? 'line-through text-muted'
                                    : 'text-ink',
                                )}
                              >
                                {task.title}
                              </button>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <Badge variant={sMeta.badgeVariant} size="sm">
                                {sMeta.label}
                              </Badge>
                              <select
                                aria-label={`Move ${task.title} quadrant`}
                                value={task.quadrant}
                                onChange={(e) =>
                                  void handleReorderMove(task.id, {
                                    quadrant: e.target
                                      .value as EisenhowerQuadrant,
                                  })
                                }
                                className="h-6 rounded border border-hairline bg-surface px-1 text-[10px] text-muted focus:outline-none"
                              >
                                {EISENHOWER_QUADRANTS.map((opt) => (
                                  <option key={opt.id} value={opt.id}>
                                    {opt.title}
                                  </option>
                                ))}
                              </select>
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

      {/* Quick Add Task Modal */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Add Task"
        description="Capture an actionable task with optional project, schedule, and priority."
        size="md"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAddModalOpen(false)}
              disabled={creatingTask}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="quick-add-task-form"
              size="sm"
              loading={creatingTask}
            >
              Create Task
            </Button>
          </>
        }
      >
        <form
          id="quick-add-task-form"
          onSubmit={(e) => void handleCreateTask(e)}
          className="space-y-4"
        >
          <Input
            label="Task Title"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="What needs to be done?"
            autoFocus
            required
          />

          <Textarea
            label="Description"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Optional context or notes…"
            rows={2}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select
              label="Status"
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as TaskStatus)}
              options={TASK_STATUSES.map((s) => ({
                value: s.id,
                label: s.label,
              }))}
            />
            <Select
              label="Priority"
              value={newPriority}
              onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
              options={TASK_PRIORITIES.map((p) => ({
                value: p.id,
                label: p.label,
              }))}
            />
            <Select
              label="Quadrant"
              value={newQuadrant}
              onChange={(e) =>
                setNewQuadrant(e.target.value as EisenhowerQuadrant)
              }
              options={EISENHOWER_QUADRANTS.map((q) => ({
                value: q.id,
                label: q.title,
              }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Project"
              value={newProjectId}
              onChange={(e) => setNewProjectId(e.target.value)}
            >
              <option value="">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </Select>

            <Input
              label="Due Date"
              type="date"
              value={newDueDate}
              onChange={(e) => setNewDueDate(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Est. Minutes"
              type="number"
              min={1}
              value={newEstMins}
              onChange={(e) => setNewEstMins(e.target.value)}
              placeholder="25"
            />
            <Select
              label="Recurrence"
              value={newRecurrence}
              onChange={(e) =>
                setNewRecurrence(e.target.value as TaskRecurrence)
              }
              options={RECURRENCE_OPTIONS}
            />
            <Input
              label="Tags"
              value={newTags}
              onChange={(e) => setNewTags(e.target.value)}
              placeholder="ux, design"
            />
          </div>
        </form>
      </Modal>

      {/* Task Detail Drawer */}
      <TaskDetailDrawer
        task={selectedTask}
        projects={projects}
        onClose={() => setSelectedTaskId(null)}
        onUpdated={() => fetchData(true)}
      />
    </div>
  );
};
