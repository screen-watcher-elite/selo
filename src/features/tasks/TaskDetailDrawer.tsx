import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Play,
  Plus,
  Repeat,
  Trash2,
} from 'lucide-react';
import type {
  EisenhowerQuadrant,
  Milestone,
  Project,
  ProjectDetail,
  Task,
  TaskPriority,
  TaskRecurrence,
  TaskStatus,
} from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api, ApiError } from '../../lib/api';
import { cn, formatDate, formatMinutes, parseTags } from '../../lib/utils';
import {
  Badge,
  Button,
  ConfirmDialog,
  Drawer,
  Input,
  MarkdownEditor,
  Select,
} from '../../components/ui';
import {
  EISENHOWER_QUADRANTS,
  RECURRENCE_OPTIONS,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from './taskConstants';

export interface TaskDetailDrawerProps {
  task: Task | null;
  projects: Project[];
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
}

export const TaskDetailDrawer: React.FC<TaskDetailDrawerProps> = ({
  task,
  projects,
  onClose,
  onUpdated,
}) => {
  const { timer, toast, triggerRefresh } = useApp();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<TaskStatus>('todo');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [quadrant, setQuadrant] = useState<EisenhowerQuadrant>('schedule');
  const [projectId, setProjectId] = useState<string>('');
  const [milestoneId, setMilestoneId] = useState<string>('');
  const [dueDate, setDueDate] = useState<string>('');
  const [scheduledStart, setScheduledStart] = useState<string>('');
  const [estimatedMinutes, setEstimatedMinutes] = useState<string>('');
  const [recurrence, setRecurrence] = useState<TaskRecurrence>('none');
  const [tagsInput, setTagsInput] = useState<string>('');

  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [subtasks, setSubtasks] = useState<Task[]>([]);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [addingSubtask, setAddingSubtask] = useState(false);

  const [saving, setSaving] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!task) return;
    setTitle(task.title);
    setDescription(task.description || '');
    setStatus(task.status);
    setPriority(task.priority);
    setQuadrant(task.quadrant);
    setProjectId(task.projectId || '');
    setMilestoneId(task.milestoneId || '');
    setDueDate(task.dueDate || '');
    setScheduledStart(task.scheduledStart ? task.scheduledStart.slice(0, 16) : '');
    setEstimatedMinutes(
      task.estimatedMinutes !== null && task.estimatedMinutes !== undefined
        ? String(task.estimatedMinutes)
        : '',
    );
    setRecurrence(task.recurrence || 'none');
    setTagsInput((task.tags || []).join(', '));
    setSubtasks(task.subtasks || []);
    setNewSubtaskTitle('');
  }, [task]);

  useEffect(() => {
    if (!projectId) {
      setMilestones([]);
      return;
    }
    let cancelled = false;
    api
      .get<ProjectDetail>(`/api/projects/${projectId}`)
      .then((detail) => {
        if (!cancelled) {
          setMilestones(detail.milestones || []);
        }
      })
      .catch(() => {
        if (!cancelled) setMilestones([]);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  if (!task) return null;

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      toast('Task title cannot be empty', 'warning');
      return;
    }
    setSaving(true);
    try {
      const est = estimatedMinutes.trim()
        ? Math.max(1, parseInt(estimatedMinutes, 10) || 0)
        : null;
      await api.patch<Task>(`/api/tasks/${task.id}`, {
        title: cleanTitle,
        description,
        status,
        priority,
        quadrant,
        projectId: projectId || null,
        milestoneId: projectId && milestoneId ? milestoneId : null,
        dueDate: dueDate || null,
        scheduledStart: scheduledStart || null,
        estimatedMinutes: est,
        recurrence,
        tags: parseTags(tagsInput),
      });
      toast('Task saved', 'success');
      triggerRefresh();
      await onUpdated();
      onClose();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Failed to save task',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await api.delete(`/api/tasks/${task.id}`);
      toast('Task deleted', 'success');
      triggerRefresh();
      await onUpdated();
      setConfirmDeleteOpen(false);
      onClose();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Failed to delete task',
        'error',
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleAddSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newSubtaskTitle.trim();
    if (!clean || addingSubtask) return;
    setAddingSubtask(true);
    try {
      const created = await api.post<Task>('/api/tasks', {
        title: clean,
        parentTaskId: task.id,
        projectId: projectId || null,
        milestoneId: projectId && milestoneId ? milestoneId : null,
        status: 'todo',
        priority: 'medium',
        quadrant,
      });
      setSubtasks((prev) => [...prev, created]);
      setNewSubtaskTitle('');
      triggerRefresh();
      await onUpdated();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Failed to add subtask',
        'error',
      );
    } finally {
      setAddingSubtask(false);
    }
  };

  const handleToggleSubtask = async (sub: Task) => {
    const nextStatus: TaskStatus = sub.status === 'done' ? 'todo' : 'done';
    setSubtasks((prev) =>
      prev.map((s) => (s.id === sub.id ? { ...s, status: nextStatus } : s)),
    );
    try {
      await api.patch<Task>(`/api/tasks/${sub.id}`, { status: nextStatus });
      triggerRefresh();
      await onUpdated();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not update subtask',
        'error',
      );
    }
  };

  const handleRenameSubtask = async (sub: Task, nextTitle: string) => {
    const clean = nextTitle.trim();
    if (!clean || clean === sub.title) return;
    try {
      const updated = await api.patch<Task>(`/api/tasks/${sub.id}`, {
        title: clean,
      });
      setSubtasks((prev) =>
        prev.map((s) => (s.id === sub.id ? { ...s, ...updated } : s)),
      );
      await onUpdated();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not rename subtask',
        'error',
      );
    }
  };

  const handleDeleteSubtask = async (subId: string) => {
    setSubtasks((prev) => prev.filter((s) => s.id !== subId));
    try {
      await api.delete(`/api/tasks/${subId}`);
      triggerRefresh();
      await onUpdated();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not delete subtask',
        'error',
      );
    }
  };

  return (
    <>
      <Drawer
        open={Boolean(task)}
        onClose={onClose}
        title="Task Details"
        description={
          task.actualMinutes > 0
            ? `${formatMinutes(task.actualMinutes)} logged in Focus`
            : 'Edit properties, subtasks, and focus schedule'
        }
        widthClass="max-w-xl w-full"
        footer={
          <div className="flex items-center justify-between w-full gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="text-red-600 hover:text-red-700 dark:text-red-400"
              leftIcon={<Trash2 className="w-3.5 h-3.5" />}
              onClick={() => setConfirmDeleteOpen(true)}
            >
              Delete
            </Button>

            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="task-detail-form"
                size="sm"
                loading={saving}
              >
                Save Changes
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-5">
          {/* Quick Action Strip: Start Focus + Actual Minutes */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-sidebar/40 px-3.5 py-2.5">
            <div className="flex items-center gap-3 text-xs text-muted tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                Logged:{' '}
                <strong className="text-ink font-semibold">
                  {formatMinutes(task.actualMinutes || 0)}
                </strong>
              </span>
              {task.recurrence !== 'none' && (
                <Badge variant="accent" size="sm">
                  <Repeat className="w-3 h-3" />
                  <span className="capitalize">{task.recurrence}</span>
                </Badge>
              )}
            </div>

            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Play className="w-3.5 h-3.5 fill-current" />}
              onClick={() =>
                timer.startTaskFocus({
                  id: task.id,
                  title: title || task.title,
                  projectId: projectId || null,
                  estimatedMinutes: estimatedMinutes
                    ? parseInt(estimatedMinutes, 10)
                    : task.estimatedMinutes,
                })
              }
            >
              Start Focus Session
            </Button>
          </div>

          <form
            id="task-detail-form"
            onSubmit={(e) => void handleSave(e)}
            className="space-y-4"
          >
            <Input
              label="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-ink/90 block">
                Description (Markdown)
              </span>
              <MarkdownEditor
                value={description}
                onChange={setDescription}
                minHeight={140}
                placeholder="Notes, links, acceptance criteria…"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Select
                label="Status"
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                options={TASK_STATUSES.map((s) => ({
                  value: s.id,
                  label: s.label,
                }))}
              />

              <Select
                label="Priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                options={TASK_PRIORITIES.map((p) => ({
                  value: p.id,
                  label: p.label,
                }))}
              />

              <Select
                label="Matrix Quadrant"
                value={quadrant}
                onChange={(e) =>
                  setQuadrant(e.target.value as EisenhowerQuadrant)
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
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  setMilestoneId('');
                }}
              >
                <option value="">No project</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </Select>

              <Select
                label="Milestone"
                value={milestoneId}
                disabled={!projectId || milestones.length === 0}
                onChange={(e) => setMilestoneId(e.target.value)}
              >
                <option value="">
                  {!projectId
                    ? 'Select a project first'
                    : milestones.length === 0
                      ? 'No milestones'
                      : 'No milestone'}
                </option>
                {milestones.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </Select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Due Date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />

              <Input
                label="Scheduled Start"
                type="datetime-local"
                value={scheduledStart}
                onChange={(e) => setScheduledStart(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Estimated Minutes"
                type="number"
                min={1}
                max={1440}
                value={estimatedMinutes}
                onChange={(e) => setEstimatedMinutes(e.target.value)}
                placeholder="e.g. 25"
              />

              <Select
                label="Recurrence"
                value={recurrence}
                onChange={(e) =>
                  setRecurrence(e.target.value as TaskRecurrence)
                }
                options={RECURRENCE_OPTIONS}
              />
            </div>

            <Input
              label="Tags (comma-separated)"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="ux, planning, deep-work"
            />
          </form>

          {/* Subtasks Checklist CRUD */}
          <div className="pt-4 border-t border-hairline space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
                Subtasks
              </h3>
              <span className="text-xs text-muted tabular-nums">
                {subtasks.filter((s) => s.status === 'done').length}/
                {subtasks.length} done
              </span>
            </div>

            {subtasks.length > 0 && (
              <div className="space-y-1.5">
                {subtasks.map((sub) => {
                  const subDone = sub.status === 'done';
                  return (
                    <div
                      key={sub.id}
                      className="flex items-center gap-2 rounded-lg border border-hairline bg-canvas/50 px-2.5 py-1.5 group"
                    >
                      <button
                        type="button"
                        onClick={() => void handleToggleSubtask(sub)}
                        aria-label={`Toggle subtask ${sub.title}`}
                        className={cn(
                          'w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors',
                          subDone
                            ? 'bg-accent border-accent text-accent-fg'
                            : 'border-muted/50 bg-surface',
                        )}
                      >
                        {subDone && <Check className="w-3 h-3 stroke-[2.5]" />}
                      </button>

                      <input
                        type="text"
                        defaultValue={sub.title}
                        onBlur={(e) =>
                          void handleRenameSubtask(sub, e.target.value)
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            (e.currentTarget as HTMLInputElement).blur();
                          }
                        }}
                        className={cn(
                          'flex-1 bg-transparent text-xs focus:outline-none',
                          subDone ? 'line-through text-muted' : 'text-ink',
                        )}
                      />

                      <button
                        type="button"
                        onClick={() => void handleDeleteSubtask(sub.id)}
                        aria-label={`Delete subtask ${sub.title}`}
                        className="text-muted hover:text-red-600 p-1 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <form
              onSubmit={(e) => void handleAddSubtask(e)}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={newSubtaskTitle}
                onChange={(e) => setNewSubtaskTitle(e.target.value)}
                placeholder="Add a subtask…"
                className="flex-1 h-8 rounded-lg bg-surface border border-hairline px-2.5 text-xs text-ink placeholder:text-muted/70 focus:outline-none focus:border-accent"
              />
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                loading={addingSubtask}
                disabled={!newSubtaskTitle.trim()}
                leftIcon={<Plus className="w-3.5 h-3.5" />}
              >
                Add
              </Button>
            </form>
          </div>

          <div className="pt-3 border-t border-hairline text-[11px] text-muted flex flex-wrap gap-x-4 gap-y-1">
            <span>Created {formatDate(task.createdAt)}</span>
            {task.completedAt && (
              <span>Completed {formatDate(task.completedAt)}</span>
            )}
          </div>
        </div>
      </Drawer>

      <ConfirmDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={handleDelete}
        title="Delete Task?"
        description={`"${task.title}" and any subtasks will be permanently deleted.`}
        confirmLabel="Delete Task"
        loading={deleting}
      />
    </>
  );
};
