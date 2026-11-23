import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  FolderKanban,
  LayoutGrid,
  List as ListIcon,
  PenLine,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Target,
} from 'lucide-react';
import type { Project, ProjectStatus } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api, ApiError } from '../../lib/api';
import { cn, formatShortDate } from '../../lib/utils';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  Input,
  SkeletonCard,
  Tabs,
} from '../../components/ui';
import { ProjectDetailView } from './ProjectDetailView';
import {
  PROJECT_STATUS_META,
  ProjectFormModal,
  renderProjectIcon,
} from './ProjectFormModal';

type StatusFilter = 'all' | ProjectStatus;

export const ProjectsView: React.FC = () => {
  const { navParams, navigate, toast, refreshKey, triggerRefresh } = useApp();

  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState<string>('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(() =>
    typeof navParams.projectId === 'string' && navParams.projectId
      ? navParams.projectId
      : null,
  );

  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);

  // Sync with navParams.projectId when navigated from Dashboard, Search, etc.
  useEffect(() => {
    if (typeof navParams.projectId === 'string' && navParams.projectId) {
      setSelectedProjectId(navParams.projectId);
    } else if (navParams.projectId === undefined || navParams.projectId === null) {
      // Only clear if explicit navigation reset happened without projectId
      if (Object.keys(navParams).length === 0) {
        setSelectedProjectId(null);
      }
    }
  }, [navParams]);

  const loadProjects = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const list = await api.get<Project[]>('/api/projects');
        setProjects(list);
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.message : 'Could not load projects';
        setError(msg);
        if (!silent) toast(msg, 'error');
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    void loadProjects(projects.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      all: projects.length,
      active: 0,
      on_hold: 0,
      completed: 0,
      archived: 0,
    };
    for (const p of projects) {
      counts[p.status] = (counts[p.status] || 0) + 1;
    }
    return counts;
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (q) {
        const hay = `${p.title} ${p.description} ${p.area}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [projects, search, statusFilter]);

  const pinnedProjects = useMemo(
    () => filteredProjects.filter((p) => p.isPinned),
    [filteredProjects],
  );
  const regularProjects = useMemo(
    () => filteredProjects.filter((p) => !p.isPinned),
    [filteredProjects],
  );

  const openProject = (id: string) => {
    setSelectedProjectId(id);
    navigate('projects', { projectId: id });
  };

  const handleBack = () => {
    setSelectedProjectId(null);
    navigate('projects', {});
  };

  const handleTogglePin = async (
    e: React.MouseEvent,
    project: Project,
  ) => {
    e.stopPropagation();
    const nextPinned = !project.isPinned;
    setProjects((prev) =>
      prev.map((p) =>
        p.id === project.id ? { ...p, isPinned: nextPinned } : p,
      ),
    );
    try {
      await api.patch<Project>(`/api/projects/${project.id}`, {
        isPinned: nextPinned,
      });
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Failed to update pin',
        'error',
      );
      void loadProjects(true);
    }
  };

  if (selectedProjectId) {
    return (
      <ProjectDetailView projectId={selectedProjectId} onBack={handleBack} />
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-ink tracking-tight">
            Projects
          </h1>
          <p className="text-xs text-muted mt-0.5">
            Multi-step initiatives with milestones, scoped tasks, and knowledge.
          </p>
        </div>

        <Button
          leftIcon={<Plus className="w-4 h-4" />}
          onClick={() => {
            setEditingProject(null);
            setModalOpen(true);
          }}
        >
          New Project
        </Button>
      </div>

      {/* Filter Tabs + Search + View Switcher */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <Tabs
          variant="underline"
          value={statusFilter}
          onChange={(v) => setStatusFilter(v as StatusFilter)}
          items={[
            { id: 'all', label: 'All', badge: statusCounts.all },
            { id: 'active', label: 'Active', badge: statusCounts.active },
            { id: 'on_hold', label: 'On Hold', badge: statusCounts.on_hold },
            { id: 'completed', label: 'Completed', badge: statusCounts.completed },
            { id: 'archived', label: 'Archived', badge: statusCounts.archived },
          ]}
        />

        <div className="flex items-center gap-2">
          <Input
            inputSize="sm"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects…"
            leftIcon={<Search className="w-3.5 h-3.5" />}
            wrapperClassName="w-full sm:w-56"
          />

          <div className="flex items-center p-0.5 rounded-lg bg-sidebar border border-hairline shrink-0">
            <IconButton
              label="Grid view"
              size="sm"
              active={viewMode === 'grid'}
              onClick={() => setViewMode('grid')}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </IconButton>
            <IconButton
              label="List view"
              size="sm"
              active={viewMode === 'list'}
              onClick={() => setViewMode('list')}
            >
              <ListIcon className="w-3.5 h-3.5" />
            </IconButton>
          </div>
        </div>
      </div>

      {/* Content */}
      {loading && projects.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <SkeletonCard rows={3} />
          <SkeletonCard rows={3} />
          <SkeletonCard rows={3} />
        </div>
      ) : error && projects.length === 0 ? (
        <EmptyState
          title="Could not load projects"
          description={error}
          action={
            <Button
              size="sm"
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void loadProjects(false)}
            >
              Retry
            </Button>
          }
        />
      ) : filteredProjects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="w-5 h-5" />}
          title={
            search || statusFilter !== 'all'
              ? 'No matching projects'
              : 'No projects yet'
          }
          description={
            search || statusFilter !== 'all'
              ? 'Try clearing your search or switching status filters.'
              : 'Create your first project to track milestones, tasks, and notes together.'
          }
          action={
            search || statusFilter !== 'all' ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('all');
                }}
              >
                Reset Filters
              </Button>
            ) : (
              <Button
                size="sm"
                leftIcon={<Plus className="w-3.5 h-3.5" />}
                onClick={() => {
                  setEditingProject(null);
                  setModalOpen(true);
                }}
              >
                New Project
              </Button>
            )
          }
        />
      ) : (
        <div className="space-y-6">
          {pinnedProjects.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                <Pin className="w-3.5 h-3.5" />
                <span>Pinned</span>
              </div>
              <ProjectCollection
                items={pinnedProjects}
                viewMode={viewMode}
                onOpen={openProject}
                onTogglePin={handleTogglePin}
                onEdit={(e, p) => {
                  e.stopPropagation();
                  setEditingProject(p);
                  setModalOpen(true);
                }}
              />
            </section>
          )}

          {regularProjects.length > 0 && (
            <section className="space-y-3">
              {pinnedProjects.length > 0 && (
                <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                  All Projects
                </div>
              )}
              <ProjectCollection
                items={regularProjects}
                viewMode={viewMode}
                onOpen={openProject}
                onTogglePin={handleTogglePin}
                onEdit={(e, p) => {
                  e.stopPropagation();
                  setEditingProject(p);
                  setModalOpen(true);
                }}
              />
            </section>
          )}
        </div>
      )}

      <ProjectFormModal
        open={modalOpen}
        project={editingProject}
        onClose={() => setModalOpen(false)}
        onSaved={() => void loadProjects(true)}
      />
    </div>
  );
};

interface ProjectCollectionProps {
  items: Project[];
  viewMode: 'grid' | 'list';
  onOpen: (id: string) => void;
  onTogglePin: (e: React.MouseEvent, project: Project) => void;
  onEdit: (e: React.MouseEvent, project: Project) => void;
}

const ProjectCollection: React.FC<ProjectCollectionProps> = ({
  items,
  viewMode,
  onOpen,
  onTogglePin,
  onEdit,
}) => {
  if (viewMode === 'list') {
    return (
      <Card padding="none" className="divide-y divide-hairline overflow-hidden">
        {items.map((p) => {
          const statusMeta = PROJECT_STATUS_META[p.status];
          return (
            <div
              key={p.id}
              onClick={() => onOpen(p.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpen(p.id);
                }
              }}
              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-sidebar/50 cursor-pointer transition-colors group"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0"
                  style={{ backgroundColor: p.color || '#3B6E52' }}
                >
                  {renderProjectIcon(p.icon, 'w-4 h-4')}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-ink truncate group-hover:text-accent transition-colors">
                      {p.title}
                    </span>
                    <Badge variant={statusMeta.variant} size="sm">
                      {statusMeta.label}
                    </Badge>
                    <span className="text-[11px] text-muted hidden md:inline">
                      {p.area}
                    </span>
                  </div>
                  {p.description && (
                    <p className="text-xs text-muted truncate mt-0.5">
                      {p.description}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-4 shrink-0">
                <div className="w-28 hidden sm:block">
                  <div className="flex items-center justify-between text-[11px] text-muted tabular-nums mb-1">
                    <span>
                      {p.completedTaskCount ?? 0}/{p.taskCount ?? 0} tasks
                    </span>
                    <span>{p.progress}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-hairline overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, Math.max(0, p.progress))}%`,
                        backgroundColor: p.color || '#3B6E52',
                      }}
                    />
                  </div>
                </div>

                {p.targetDate && (
                  <span className="text-xs text-muted tabular-nums hidden lg:inline">
                    {formatShortDate(p.targetDate)}
                  </span>
                )}

                <div className="flex items-center gap-1">
                  <IconButton
                    label={p.isPinned ? 'Unpin' : 'Pin'}
                    size="sm"
                    active={p.isPinned}
                    onClick={(e) => onTogglePin(e, p)}
                  >
                    <Pin className="w-3.5 h-3.5" />
                  </IconButton>
                  <IconButton
                    label="Edit project"
                    size="sm"
                    onClick={(e) => onEdit(e, p)}
                  >
                    <PenLine className="w-3.5 h-3.5" />
                  </IconButton>
                </div>
              </div>
            </div>
          );
        })}
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {items.map((p) => {
        const statusMeta = PROJECT_STATUS_META[p.status];
        return (
          <Card
            key={p.id}
            interactive
            onClick={() => onOpen(p.id)}
            className={cn(
              'flex flex-col justify-between group',
              p.isPinned && 'border-accent/35',
            )}
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0"
                    style={{ backgroundColor: p.color || '#3B6E52' }}
                  >
                    {renderProjectIcon(p.icon, 'w-4 h-4')}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-muted truncate">
                      {p.area || 'Personal'}
                    </div>
                    <h3 className="text-sm font-semibold text-ink truncate group-hover:text-accent transition-colors">
                      {p.title}
                    </h3>
                  </div>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <IconButton
                    label={p.isPinned ? 'Unpin' : 'Pin'}
                    size="sm"
                    active={p.isPinned}
                    onClick={(e) => onTogglePin(e, p)}
                    className={cn(
                      !p.isPinned &&
                        'opacity-0 group-hover:opacity-100 focus:opacity-100',
                    )}
                  >
                    <Pin className="w-3.5 h-3.5" />
                  </IconButton>
                  <IconButton
                    label="Edit project"
                    size="sm"
                    onClick={(e) => onEdit(e, p)}
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100"
                  >
                    <PenLine className="w-3.5 h-3.5" />
                  </IconButton>
                </div>
              </div>

              {p.description && (
                <p className="text-xs text-muted line-clamp-2 mt-3 leading-relaxed">
                  {p.description}
                </p>
              )}
            </div>

            <div className="mt-4 pt-3 border-t border-hairline space-y-2.5">
              <div>
                <div className="flex items-center justify-between text-[11px] text-muted mb-1">
                  <Badge variant={statusMeta.variant} size="sm" dot>
                    {statusMeta.label}
                  </Badge>
                  <span className="font-medium text-ink tabular-nums">
                    {p.progress}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-hairline overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.max(0, p.progress))}%`,
                      backgroundColor: p.color || '#3B6E52',
                    }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-muted tabular-nums">
                <div className="flex items-center gap-3">
                  <span>
                    {p.completedTaskCount ?? 0}/{p.taskCount ?? 0} tasks
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Target className="w-3 h-3" />
                    {p.completedMilestoneCount ?? 0}/{p.milestoneCount ?? 0}
                  </span>
                </div>
                {p.targetDate && (
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    {formatShortDate(p.targetDate)}
                  </span>
                )}
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
};
