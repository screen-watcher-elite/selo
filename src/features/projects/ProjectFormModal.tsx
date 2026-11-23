import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  Code,
  Compass,
  FolderKanban,
  Heart,
  Layers,
  Pin,
  Sparkles,
} from 'lucide-react';
import type { Project, ProjectStatus } from '../../../shared/types';
import { api, ApiError } from '../../lib/api';
import { cn } from '../../lib/utils';
import { Button, Input, Modal, Select, Textarea } from '../../components/ui';
import { useApp } from '../../context/AppContext';

export const PROJECT_COLORS = [
  { value: '#3B6E52', label: 'Sage' },
  { value: '#2D5DA8', label: 'Cobalt' },
  { value: '#B85A3A', label: 'Terracotta' },
  { value: '#A8711A', label: 'Amber' },
  { value: '#191918', label: 'Ink' },
  { value: '#6D4C9E', label: 'Plum' },
];

export const PROJECT_STATUS_META: Record<
  ProjectStatus,
  { label: string; variant: 'success' | 'warning' | 'accent' | 'muted' }
> = {
  active: { label: 'Active', variant: 'success' },
  on_hold: { label: 'On Hold', variant: 'warning' },
  completed: { label: 'Completed', variant: 'accent' },
  archived: { label: 'Archived', variant: 'muted' },
};

export const PROJECT_ICONS: Array<{
  id: string;
  label: string;
  render: (className?: string) => React.ReactNode;
}> = [
  { id: 'folder', label: 'Folder', render: (c) => <FolderKanban className={c} /> },
  { id: 'layers', label: 'Layers', render: (c) => <Layers className={c} /> },
  { id: 'book-open', label: 'Book', render: (c) => <BookOpen className={c} /> },
  { id: 'compass', label: 'Compass', render: (c) => <Compass className={c} /> },
  { id: 'code', label: 'Code', render: (c) => <Code className={c} /> },
  { id: 'briefcase', label: 'Work', render: (c) => <Briefcase className={c} /> },
  { id: 'sparkles', label: 'Ideas', render: (c) => <Sparkles className={c} /> },
  { id: 'heart', label: 'Life', render: (c) => <Heart className={c} /> },
];

export function renderProjectIcon(iconId: string, className = 'w-4 h-4'): React.ReactNode {
  const found = PROJECT_ICONS.find((i) => i.id === iconId);
  return found ? found.render(className) : <FolderKanban className={className} />;
}

export interface ProjectFormModalProps {
  open: boolean;
  project?: Project | null;
  onClose: () => void;
  onSaved: (project: Project) => void;
}

export const ProjectFormModal: React.FC<ProjectFormModalProps> = ({
  open,
  project,
  onClose,
  onSaved,
}) => {
  const { toast, triggerRefresh } = useApp();
  const isEditing = Boolean(project);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('active');
  const [area, setArea] = useState('Personal');
  const [color, setColor] = useState('#3B6E52');
  const [icon, setIcon] = useState('folder');
  const [targetDate, setTargetDate] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (project) {
      setTitle(project.title);
      setDescription(project.description || '');
      setStatus(project.status);
      setArea(project.area || 'Personal');
      setColor(project.color || '#3B6E52');
      setIcon(project.icon || 'folder');
      setTargetDate(project.targetDate || '');
      setIsPinned(project.isPinned);
    } else {
      setTitle('');
      setDescription('');
      setStatus('active');
      setArea('Personal');
      setColor('#3B6E52');
      setIcon('folder');
      setTargetDate('');
      setIsPinned(false);
    }
  }, [open, project]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      toast('Project title is required', 'warning');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: cleanTitle,
        description: description.trim(),
        status,
        area: area.trim() || 'Personal',
        color,
        icon,
        targetDate: targetDate || null,
        isPinned,
      };
      const saved = isEditing && project
        ? await api.patch<Project>(`/api/projects/${project.id}`, payload)
        : await api.post<Project>('/api/projects', payload);

      toast(isEditing ? 'Project updated' : 'Project created', 'success');
      triggerRefresh();
      onSaved(saved);
      onClose();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Failed to save project',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEditing ? 'Edit Project' : 'New Project'}
      description="Organize milestones, tasks, notes, and files in one focused space."
      size="md"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="project-form"
            size="sm"
            loading={saving}
          >
            {isEditing ? 'Save Changes' : 'Create Project'}
          </Button>
        </>
      }
    >
      <form id="project-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <Input
          label="Project Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Personal OS v1 Launch"
          autoFocus
          required
        />

        <Textarea
          label="Overview (Markdown supported)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Purpose, scope, and definition of done…"
          rows={3}
        />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Select
            label="Status"
            value={status}
            onChange={(e) => setStatus(e.target.value as ProjectStatus)}
            options={[
              { value: 'active', label: 'Active' },
              { value: 'on_hold', label: 'On Hold' },
              { value: 'completed', label: 'Completed' },
              { value: 'archived', label: 'Archived' },
            ]}
          />

          <Input
            label="Area"
            value={area}
            onChange={(e) => setArea(e.target.value)}
            placeholder="Engineering, Learning…"
          />

          <Input
            label="Target Date"
            type="date"
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-ink/90 block">Color</span>
            <div className="flex items-center gap-2 pt-1">
              {PROJECT_COLORS.map((swatch) => (
                <button
                  key={swatch.value}
                  type="button"
                  title={swatch.label}
                  aria-label={swatch.label}
                  onClick={() => setColor(swatch.value)}
                  className={cn(
                    'w-6 h-6 rounded-full border-2 transition-transform',
                    color === swatch.value
                      ? 'border-ink scale-110'
                      : 'border-transparent hover:scale-105',
                  )}
                  style={{ backgroundColor: swatch.value }}
                />
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-ink/90 block">Icon</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {PROJECT_ICONS.map((ic) => (
                <button
                  key={ic.id}
                  type="button"
                  title={ic.label}
                  aria-label={ic.label}
                  onClick={() => setIcon(ic.id)}
                  className={cn(
                    'w-8 h-8 rounded-lg border flex items-center justify-center transition-colors',
                    icon === ic.id
                      ? 'bg-accent-soft border-accent text-accent'
                      : 'bg-surface border-hairline text-muted hover:text-ink',
                  )}
                >
                  {ic.render('w-4 h-4')}
                </button>
              ))}
            </div>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer select-none pt-1">
          <input
            type="checkbox"
            checked={isPinned}
            onChange={(e) => setIsPinned(e.target.checked)}
            className="rounded border-hairline text-accent focus:ring-accent"
          />
          <Pin className="w-3.5 h-3.5 text-muted" />
          <span>Pin project to top</span>
        </label>
      </form>
    </Modal>
  );
};
