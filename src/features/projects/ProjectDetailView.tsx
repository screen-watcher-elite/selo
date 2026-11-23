import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bookmark as BookmarkIcon,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  File as FileIcon,
  FileText,
  PenLine,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Target,
  Trash2,
} from 'lucide-react';
import type {
  Milestone,
  Note,
  Project,
  ProjectDetail,
  ProjectStatus,
  Task,
  TaskStatus,
} from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api, ApiError } from '../../lib/api';
import {
  cn,
  formatBytes,
  formatMinutes,
  formatShortDate,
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
  MarkdownEditor,
  MarkdownRenderer,
  Select,
  SkeletonCard,
} from '../../components/ui';
import {
  PROJECT_STATUS_META,
  ProjectFormModal,
  renderProjectIcon,
} from './ProjectFormModal';

export interface ProjectDetailViewProps {
  projectId: string;
  onBack: () => void;
}

const TASK_STATUS_OPTIONS: Array<{ value: TaskStatus; label: string }> = [
  { value: 'backlog', label: 'Backlog' },
  { value: 'todo', label: 'To Do' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'review', label: 'Review' },
  { value: 'done', label: 'Done' },
];

export const ProjectDetailView: React.FC<ProjectDetailViewProps> = ({
  projectId,
  onBack,
}) => {
  const { navigate, timer, toast, refreshKey, triggerRefresh } = useApp();

  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Inline edits
  const [editingTitle, setEditingTitle] = useState<boolean>(false);
  const [titleDraft, setTitleDraft] = useState<string>('');
  const [editingOverview, setEditingOverview] = useState<boolean>(false);
  const [overviewDraft, setOverviewDraft] = useState<string>('');
  const [savingOverview, setSavingOverview] = useState<boolean>(false);

  // Full Edit Modal & Delete Confirm
  const [editModalOpen, setEditModalOpen] = useState<boolean>(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState<boolean>(false);
  const [deletingProject, setDeletingProject] = useState<boolean>(false);

  // New Milestone
  const [newMilestoneTitle, setNewMilestoneTitle] = useState<string>('');
  const [newMilestoneDue, setNewMilestoneDue] = useState<string>('');
  const [addingMilestone, setAddingMilestone] = useState<boolean>(false);

  // Inline New Task
  const [newTaskTitle, setNewTaskTitle] = useState<string>('');
  const [addingTask, setAddingTask] = useState<boolean>(false);

  const loadDetail = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await api.get<ProjectDetail>(`/api/projects/${projectId}`);
        setDetail(res);
        setTitleDraft(res.project.title);
        if (!editingOverview) {
          setOverviewDraft(res.project.description || '');
        }
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.message : 'Failed to load project details';
        setError(msg);
        if (!silent) toast(msg, 'error');
      } finally {
        setLoading(false);
      }
    },
    [editingOverview, projectId, toast],
  );

  useEffect(() => {
    void loadDetail(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, refreshKey]);

  const patchProject = async (patch: Partial<Project>, successMsg?: string) => {
    if (!detail) return;
    try {
      const updated = await api.patch<Project>(
        `/api/projects/${projectId}`,
        patch,
      );
      setDetail((prev) => (prev ? { ...prev, project: updated } : prev));
      if (successMsg) toast(successMsg, 'success');
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Failed to update project',
        'error',
      );
    }
  };

  const handleSaveTitle = async () => {
    const clean = titleDraft.trim();
    if (!clean || clean === detail?.project.title) {
      setTitleDraft(detail?.project.title || '');
      setEditingTitle(false);
      return;
    }
    await patchProject({ title: clean }, 'Project renamed');
    setEditingTitle(false);
  };

  const handleSaveOverview = async () => {
    setSavingOverview(true);
    try {
      await patchProject({ description: overviewDraft }, 'Overview saved');
      setEditingOverview(false);
    } finally {
      setSavingOverview(false);
    }
  };

  const handleDeleteProject = async () => {
    setDeletingProject(true);
    try {
      await api.delete(`/api/projects/${projectId}`);
      toast('Project deleted', 'success');
      triggerRefresh();
      onBack();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not delete project',
        'error',
      );
    } finally {
      setDeletingProject(false);
      setDeleteConfirmOpen(false);
    }
  };

  const handleAddMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newMilestoneTitle.trim();
    if (!title || addingMilestone) return;
    setAddingMilestone(true);
    try {
      await api.post<Milestone>(`/api/projects/${projectId}/milestones`, {
        title,
        dueDate: newMilestoneDue || null,
      });
      setNewMilestoneTitle('');
      setNewMilestoneDue('');
      toast('Milestone added', 'success');
      await loadDetail(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not add milestone',
        'error',
      );
    } finally {
      setAddingMilestone(false);
    }
  };

  const handleToggleMilestone = async (milestone: Milestone) => {
    try {
      await api.patch<Milestone>(
        `/api/projects/${projectId}/milestones/${milestone.id}`,
        { completed: !milestone.completed },
      );
      await loadDetail(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not update milestone',
        'error',
      );
    }
  };

  const handleDeleteMilestone = async (milestoneId: string) => {
    try {
      await api.delete(`/api/projects/${projectId}/milestones/${milestoneId}`);
      toast('Milestone removed', 'default');
      await loadDetail(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not delete milestone',
        'error',
      );
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTaskTitle.trim();
    if (!title || addingTask) return;
    setAddingTask(true);
    try {
      await api.post<Task>('/api/tasks', {
        title,
        projectId,
        status: 'todo',
        priority: 'medium',
        quadrant: 'schedule',
      });
      setNewTaskTitle('');
      toast('Task added to project', 'success');
      await loadDetail(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not create task',
        'error',
      );
    } finally {
      setAddingTask(false);
    }
  };

  const handleUpdateTaskStatus = async (task: Task, nextStatus: TaskStatus) => {
    try {
      await api.patch<Task>(`/api/tasks/${task.id}`, { status: nextStatus });
      await loadDetail(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not update task',
        'error',
      );
    }
  };

  if (loading && !detail) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        <SkeletonCard rows={2} />
        <SkeletonCard rows={4} />
        <SkeletonCard rows={4} />
      </div>
    );
  }

  if (error && !detail) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        <EmptyState
          title="Unable to open project"
          description={error}
          action={
            <div className="flex items-center gap-2">
              <Button size="sm" variant="ghost" onClick={onBack}>
                Back to Projects
              </Button>
              <Button
                size="sm"
                leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                onClick={() => void loadDetail(false)}
              >
                Retry
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  if (!detail) return null;

  const { project, milestones, tasks, notes, bookmarks, files, stats } = detail;
  const statusMeta = PROJECT_STATUS_META[project.status];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
          onClick={onBack}
        >
          All Projects
        </Button>

        <div className="flex items-center gap-2">
          <IconButton
            label={project.isPinned ? 'Unpin project' : 'Pin project'}
            active={project.isPinned}
            variant="outline"
            size="sm"
            onClick={() =>
              void patchProject(
                { isPinned: !project.isPinned },
                project.isPinned ? 'Unpinned' : 'Pinned',
              )
            }
          >
            <Pin className="w-3.5 h-3.5" />
          </IconButton>

          <Button
            size="sm"
            variant="outline"
            leftIcon={<PenLine className="w-3.5 h-3.5" />}
            onClick={() => setEditModalOpen(true)}
          >
            Edit Details
          </Button>

          <Button
            size="sm"
            variant="ghost"
            className="text-red-600 hover:text-red-700 dark:text-red-400"
            leftIcon={<Trash2 className="w-3.5 h-3.5" />}
            onClick={() => setDeleteConfirmOpen(true)}
          >
            Delete
          </Button>
        </div>
      </div>

      {/* Project Header Card */}
      <Card>
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0 flex-1">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 mt-0.5"
              style={{ backgroundColor: project.color || '#3B6E52' }}
            >
              {renderProjectIcon(project.icon, 'w-5 h-5')}
            </div>

            <div className="min-w-0 flex-1">
              {editingTitle ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSaveTitle();
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    autoFocus
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onBlur={() => void handleSaveTitle()}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setTitleDraft(project.title);
                        setEditingTitle(false);
                      }
                    }}
                    className="flex-1 h-9 rounded-lg border border-accent bg-canvas px-2.5 text-lg font-semibold text-ink focus:outline-none"
                  />
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingTitle(true)}
                  className="text-left group flex items-center gap-2 max-w-full"
                >
                  <h1 className="text-xl sm:text-2xl font-semibold text-ink tracking-tight truncate">
                    {project.title}
                  </h1>
                  <PenLine className="w-3.5 h-3.5 text-muted opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                </button>
              )}

              <div className="flex flex-wrap items-center gap-2 mt-2">
                <Badge variant={statusMeta.variant} dot>
                  {statusMeta.label}
                </Badge>
                <Badge variant="outline">{project.area || 'Personal'}</Badge>
                {project.targetDate && (
                  <span className="inline-flex items-center gap-1 text-xs text-muted tabular-nums">
                    <Calendar className="w-3.5 h-3.5" />
                    Target {formatShortDate(project.targetDate)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Quick Inline Status & Target Date Controls */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Select
              aria-label="Project status"
              selectSize="sm"
              value={project.status}
              onChange={(e) =>
                void patchProject({ status: e.target.value as ProjectStatus })
              }
              options={[
                { value: 'active', label: 'Active' },
                { value: 'on_hold', label: 'On Hold' },
                { value: 'completed', label: 'Completed' },
                { value: 'archived', label: 'Archived' },
              ]}
            />
            <input
              type="date"
              aria-label="Target date"
              value={project.targetDate || ''}
              onChange={(e) =>
                void patchProject({ targetDate: e.target.value || null })
              }
              className="h-8 rounded-lg bg-surface text-ink border border-hairline px-2.5 text-xs focus:outline-none focus:border-accent"
            />
          </div>
        </div>

        {/* Stats + Thin Progress Bar */}
        <div className="mt-5 pt-4 border-t border-hairline space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4 text-muted tabular-nums">
              <span>
                <strong className="text-ink font-semibold">
                  {stats.completedTasks}/{stats.totalTasks}
                </strong>{' '}
                tasks completed
              </span>
              <span>
                <strong className="text-ink font-semibold">
                  {stats.completedMilestones}/{stats.totalMilestones}
                </strong>{' '}
                milestones
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                <strong className="text-ink font-semibold">
                  {formatMinutes(stats.focusMinutes)}
                </strong>{' '}
                focused
              </span>
            </div>
            <span className="text-xs font-semibold text-ink tabular-nums">
              {project.progress}% complete
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-hairline overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${Math.min(100, Math.max(0, project.progress))}%`,
                backgroundColor: project.color || '#3B6E52',
              }}
            />
          </div>
        </div>
      </Card>

      {/* Overview Markdown Section */}
      <Card>
        <CardHeader className="mb-3">
          <div>
            <CardTitle>Overview</CardTitle>
          </div>
          {editingOverview ? (
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setOverviewDraft(project.description || '');
                  setEditingOverview(false);
                }}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                loading={savingOverview}
                onClick={() => void handleSaveOverview()}
              >
                Save Overview
              </Button>
            </div>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<PenLine className="w-3.5 h-3.5" />}
              onClick={() => setEditingOverview(true)}
            >
              Edit
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {editingOverview ? (
            <MarkdownEditor
              value={overviewDraft}
              onChange={setOverviewDraft}
              minHeight={180}
              placeholder="Write project brief, architecture decisions, or links…"
            />
          ) : project.description?.trim() ? (
            <MarkdownRenderer
              content={project.description}
              onWikiLinkClick={(title) => {
                const lower = title.trim().toLowerCase();
                const localMatch = notes.find(
                  (n) => n.title.trim().toLowerCase() === lower,
                );
                if (localMatch) {
                  navigate('knowledge', { noteId: localMatch.id });
                  return;
                }
                void api
                  .get<Note[]>('/api/notes', { search: title })
                  .then((found) => {
                    const exact = found.find(
                      (n) => n.title.trim().toLowerCase() === lower,
                    );
                    const target = exact || found[0];
                    if (target) {
                      navigate('knowledge', { noteId: target.id });
                    } else {
                      navigate('knowledge');
                    }
                  })
                  .catch(() => navigate('knowledge'));
              }}
            />
          ) : (
            <p className="text-xs text-muted italic">
              No overview written yet. Click Edit to document goals and context.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Milestones & Scoped Tasks Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Interactive Milestones Checklist */}
        <Card className="lg:col-span-5">
          <CardHeader className="mb-3">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-muted" />
              <CardTitle>Milestones</CardTitle>
              <Badge variant="muted" className="tabular-nums">
                {stats.completedMilestones}/{stats.totalMilestones}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {milestones.length === 0 ? (
              <p className="text-xs text-muted py-2">
                No milestones yet. Break the project into clear checkpoints below.
              </p>
            ) : (
              <div className="space-y-2">
                {milestones.map((ms) => (
                  <div
                    key={ms.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-hairline bg-canvas/50 px-3 py-2 group"
                  >
                    <button
                      type="button"
                      onClick={() => void handleToggleMilestone(ms)}
                      className="flex items-start gap-2.5 text-left min-w-0 flex-1"
                    >
                      <span
                        className={cn(
                          'mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors',
                          ms.completed
                            ? 'bg-accent border-accent text-accent-fg'
                            : 'border-muted/50 bg-surface',
                        )}
                      >
                        {ms.completed && <Check className="w-3 h-3 stroke-[2.5]" />}
                      </span>
                      <div className="min-w-0">
                        <div
                          className={cn(
                            'text-sm font-medium leading-snug',
                            ms.completed ? 'line-through text-muted' : 'text-ink',
                          )}
                        >
                          {ms.title}
                        </div>
                        {ms.dueDate && (
                          <div className="text-[11px] text-muted tabular-nums mt-0.5">
                            Target {formatShortDate(ms.dueDate)}
                          </div>
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteMilestone(ms.id)}
                      aria-label={`Delete milestone ${ms.title}`}
                      className="text-muted hover:text-red-600 p-1 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => void handleAddMilestone(e)}
              className="pt-2 border-t border-hairline space-y-2"
            >
              <Input
                inputSize="sm"
                value={newMilestoneTitle}
                onChange={(e) => setNewMilestoneTitle(e.target.value)}
                placeholder="New milestone title…"
              />
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={newMilestoneDue}
                  onChange={(e) => setNewMilestoneDue(e.target.value)}
                  className="flex-1 h-8 rounded-lg bg-surface text-ink border border-hairline px-2 text-xs focus:outline-none focus:border-accent"
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="secondary"
                  loading={addingMilestone}
                  disabled={!newMilestoneTitle.trim()}
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                >
                  Add
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Scoped Project Tasks */}
        <Card className="lg:col-span-7">
          <CardHeader className="mb-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-muted" />
              <CardTitle>Project Tasks</CardTitle>
              <Badge variant="muted" className="tabular-nums">
                {tasks.length}
              </Badge>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => navigate('tasks', { projectId })}
            >
              Open in Tasks
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            <form
              onSubmit={(e) => void handleAddTask(e)}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="Add a task to this project…"
                className="flex-1 h-8 rounded-lg bg-canvas border border-hairline px-3 text-xs text-ink placeholder:text-muted/70 focus:outline-none focus:border-accent"
              />
              <Button
                type="submit"
                size="sm"
                loading={addingTask}
                disabled={!newTaskTitle.trim()}
                leftIcon={<Plus className="w-3.5 h-3.5" />}
              >
                Add Task
              </Button>
            </form>

            {tasks.length === 0 ? (
              <EmptyState
                compact
                title="No tasks linked yet"
                description="Add your first project task above."
              />
            ) : (
              <div className="divide-y divide-hairline">
                {tasks.map((task) => {
                  const isDone = task.status === 'done';
                  return (
                    <div
                      key={task.id}
                      className="py-2.5 flex items-center justify-between gap-3 group"
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() =>
                            void handleUpdateTaskStatus(
                              task,
                              isDone ? 'todo' : 'done',
                            )
                          }
                          className={cn(
                            'mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors',
                            isDone
                              ? 'bg-accent border-accent text-accent-fg'
                              : 'border-muted/50 bg-surface hover:border-accent',
                          )}
                        >
                          {isDone && <Check className="w-3 h-3 stroke-[2.5]" />}
                        </button>
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() =>
                              navigate('tasks', { projectId, taskId: task.id })
                            }
                            className={cn(
                              'text-left text-sm font-medium truncate block w-full hover:text-accent transition-colors',
                              isDone ? 'line-through text-muted' : 'text-ink',
                            )}
                          >
                            {task.title}
                          </button>
                          <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] text-muted tabular-nums">
                            <span className="capitalize">{task.priority}</span>
                            {task.dueDate && (
                              <span>Due {formatShortDate(task.dueDate)}</span>
                            )}
                            {task.subtasks && task.subtasks.length > 0 && (
                              <span>
                                {
                                  task.subtasks.filter((s) => s.status === 'done')
                                    .length
                                }
                                /{task.subtasks.length} subtasks
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <select
                          aria-label={`Status for ${task.title}`}
                          value={task.status}
                          onChange={(e) =>
                            void handleUpdateTaskStatus(
                              task,
                              e.target.value as TaskStatus,
                            )
                          }
                          className="h-7 rounded-md border border-hairline bg-surface px-2 text-[11px] text-ink focus:outline-none focus:border-accent"
                        >
                          {TASK_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        {!isDone && (
                          <IconButton
                            label={`Start focus on ${task.title}`}
                            size="sm"
                            variant="outline"
                            onClick={() => timer.startTaskFocus(task)}
                          >
                            <Play className="w-3 h-3 fill-current" />
                          </IconButton>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Linked Knowledge Notes, Bookmarks & Files */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Linked Notes */}
        <Card>
          <CardHeader className="mb-2.5">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-muted" />
              <CardTitle>Notes</CardTitle>
            </div>
            <Badge variant="muted" className="tabular-nums">
              {notes.length}
            </Badge>
          </CardHeader>
          <CardContent>
            {notes.length === 0 ? (
              <p className="text-xs text-muted">No notes linked to this project.</p>
            ) : (
              <div className="space-y-1.5">
                {notes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => navigate('knowledge', { noteId: n.id })}
                    className="w-full text-left rounded-lg border border-hairline bg-canvas/50 hover:bg-sidebar px-3 py-2 transition-colors"
                  >
                    <div className="text-xs font-medium text-ink truncate">
                      {n.title}
                    </div>
                    <div className="text-[11px] text-muted mt-0.5 truncate">
                      {n.folder}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Linked Bookmarks */}
        <Card>
          <CardHeader className="mb-2.5">
            <div className="flex items-center gap-2">
              <BookmarkIcon className="w-4 h-4 text-muted" />
              <CardTitle>Bookmarks</CardTitle>
            </div>
            <Badge variant="muted" className="tabular-nums">
              {bookmarks.length}
            </Badge>
          </CardHeader>
          <CardContent>
            {bookmarks.length === 0 ? (
              <p className="text-xs text-muted">No bookmarks linked yet.</p>
            ) : (
              <div className="space-y-1.5">
                {bookmarks.map((bm) => (
                  <div
                    key={bm.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-hairline bg-canvas/50 hover:bg-sidebar px-3 py-2 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        navigate('vault', { tab: 'bookmarks', bookmarkId: bm.id })
                      }
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="text-xs font-medium text-ink truncate">
                        {bm.title}
                      </div>
                      <div className="text-[11px] text-muted truncate">
                        {bm.category}
                      </div>
                    </button>
                    <a
                      href={bm.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open URL"
                      className="text-muted hover:text-ink p-1 shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Linked Files */}
        <Card>
          <CardHeader className="mb-2.5">
            <div className="flex items-center gap-2">
              <FileIcon className="w-4 h-4 text-muted" />
              <CardTitle>Vault Files</CardTitle>
            </div>
            <Badge variant="muted" className="tabular-nums">
              {files.length}
            </Badge>
          </CardHeader>
          <CardContent>
            {files.length === 0 ? (
              <p className="text-xs text-muted">No files attached yet.</p>
            ) : (
              <div className="space-y-1.5">
                {files.map((file) => (
                  <button
                    key={file.id}
                    type="button"
                    onClick={() =>
                      navigate('vault', { tab: 'files', fileId: file.id })
                    }
                    className="w-full text-left rounded-lg border border-hairline bg-canvas/50 hover:bg-sidebar px-3 py-2 transition-colors"
                  >
                    <div className="text-xs font-medium text-ink truncate">
                      {file.originalName}
                    </div>
                    <div className="text-[11px] text-muted tabular-nums mt-0.5">
                      {formatBytes(file.sizeBytes)} · {file.category}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Edit Modal & Delete Confirm */}
      <ProjectFormModal
        open={editModalOpen}
        project={project}
        onClose={() => setEditModalOpen(false)}
        onSaved={() => void loadDetail(true)}
      />

      <ConfirmDialog
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        onConfirm={handleDeleteProject}
        title="Delete Project?"
        description={`"${project.title}" and its milestones will be deleted permanently. Linked tasks and notes will remain unlinked.`}
        confirmLabel="Delete Project"
        loading={deletingProject}
      />
    </div>
  );
};
