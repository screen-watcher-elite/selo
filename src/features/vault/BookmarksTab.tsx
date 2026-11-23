import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bookmark as BookmarkIcon,
  CheckCircle2,
  Circle,
  ExternalLink,
  Pencil,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Bookmark, Project } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { cn, formatShortDate, parseTags } from '../../lib/utils';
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

function formatDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export const BookmarksTab: React.FC = () => {
  const { toast, refreshKey, triggerRefresh, navigate } = useApp();

  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('__all__');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [pinnedOnly, setPinnedOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Bookmark | null>(null);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [category, setCategory] = useState('General');
  const [description, setDescription] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [projectId, setProjectId] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [isRead, setIsRead] = useState(false);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Bookmark | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [bmRes, projRes] = await Promise.all([
        api.get<Bookmark[]>('/api/bookmarks'),
        api.get<Project[]>('/api/projects').catch(() => [] as Project[]),
      ]);
      setBookmarks(bmRes);
      setProjects(projRes);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to load bookmarks',
        'error',
      );
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const b of bookmarks) {
      if (b.category) set.add(b.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [bookmarks]);

  const filteredBookmarks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookmarks.filter((b) => {
      if (categoryFilter !== '__all__' && b.category !== categoryFilter) {
        return false;
      }
      if (unreadOnly && b.isRead) return false;
      if (pinnedOnly && !b.isPinned) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.url.toLowerCase().includes(q) ||
        b.description.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q) ||
        b.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [bookmarks, categoryFilter, pinnedOnly, searchQuery, unreadOnly]);

  const openCreateModal = () => {
    setEditing(null);
    setTitle('');
    setUrl('https://');
    setCategory(categoryFilter !== '__all__' ? categoryFilter : 'General');
    setDescription('');
    setTagsText('');
    setProjectId('');
    setIsPinned(false);
    setIsRead(false);
    setModalOpen(true);
  };

  const openEditModal = (bm: Bookmark) => {
    setEditing(bm);
    setTitle(bm.title);
    setUrl(bm.url);
    setCategory(bm.category || 'General');
    setDescription(bm.description || '');
    setTagsText((bm.tags || []).join(', '));
    setProjectId(bm.projectId || '');
    setIsPinned(Boolean(bm.isPinned));
    setIsRead(Boolean(bm.isRead));
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanUrl = url.trim();
    if (!cleanTitle || !cleanUrl) {
      toast('Title and URL are required', 'warning');
      return;
    }
    const normalizedUrl = /^https?:\/\//i.test(cleanUrl)
      ? cleanUrl
      : `https://${cleanUrl}`;

    const payload = {
      title: cleanTitle,
      url: normalizedUrl,
      category: category.trim() || 'General',
      description: description.trim(),
      tags: parseTags(tagsText),
      projectId: projectId || null,
      isPinned,
      isRead,
    };

    setSaving(true);
    try {
      if (editing) {
        const updated = await api.patch<Bookmark>(
          `/api/bookmarks/${editing.id}`,
          payload,
        );
        setBookmarks((prev) =>
          prev.map((b) => (b.id === updated.id ? updated : b)),
        );
        toast('Bookmark updated', 'success');
      } else {
        const created = await api.post<Bookmark>('/api/bookmarks', payload);
        setBookmarks((prev) => [created, ...prev]);
        toast('Bookmark saved', 'success');
      }
      setModalOpen(false);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to save bookmark',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleFlag = async (
    bm: Bookmark,
    field: 'isRead' | 'isPinned',
  ) => {
    const nextVal = !bm[field];
    setBookmarks((prev) =>
      prev.map((b) => (b.id === bm.id ? { ...b, [field]: nextVal } : b)),
    );
    try {
      const updated = await api.patch<Bookmark>(`/api/bookmarks/${bm.id}`, {
        [field]: nextVal,
      });
      setBookmarks((prev) =>
        prev.map((b) => (b.id === updated.id ? updated : b)),
      );
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to update bookmark',
        'error',
      );
      void loadData();
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/bookmarks/${deleteTarget.id}`);
      setBookmarks((prev) => prev.filter((b) => b.id !== deleteTarget.id));
      setDeleteTarget(null);
      triggerRefresh();
      toast('Bookmark deleted', 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to delete bookmark',
        'error',
      );
    } finally {
      setDeleting(false);
    }
  };

  const unreadCount = useMemo(
    () => bookmarks.filter((b) => !b.isRead).length,
    [bookmarks],
  );

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface p-3 shadow-subtle">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="w-60">
            <Input
              inputSize="sm"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search bookmarks…"
              leftIcon={<Search className="w-3.5 h-3.5" />}
              rightElement={
                searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="text-muted hover:text-ink"
                    aria-label="Clear search"
                  >
                    <X className="w-3 h-3" />
                  </button>
                ) : undefined
              }
            />
          </div>

          <div className="w-40">
            <Select
              selectSize="sm"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              options={[
                { value: '__all__', label: 'All categories' },
                ...categories.map((c) => ({ value: c, label: c })),
              ]}
            />
          </div>

          <button
            type="button"
            onClick={() => setUnreadOnly((v) => !v)}
            className={cn(
              'h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors',
              unreadOnly
                ? 'bg-accent-soft border-accent/30 text-accent'
                : 'bg-surface border-hairline text-muted hover:text-ink',
            )}
          >
            <Circle className="w-3 h-3" />
            <span>Unread</span>
            <span className="tabular-nums opacity-75">({unreadCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setPinnedOnly((v) => !v)}
            className={cn(
              'h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors',
              pinnedOnly
                ? 'bg-accent-soft border-accent/30 text-accent'
                : 'bg-surface border-hairline text-muted hover:text-ink',
            )}
          >
            <Pin className="w-3 h-3" />
            <span>Pinned</span>
          </button>
        </div>

        <Button
          size="sm"
          leftIcon={<Plus className="w-3.5 h-3.5" />}
          onClick={openCreateModal}
        >
          Add Bookmark
        </Button>
      </div>

      {/* Bookmarks Grid */}
      {loading && bookmarks.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <SkeletonCard rows={2} />
          <SkeletonCard rows={2} />
          <SkeletonCard rows={2} />
          <SkeletonCard rows={2} />
        </div>
      ) : filteredBookmarks.length === 0 ? (
        <EmptyState
          icon={<BookmarkIcon className="w-5 h-5" />}
          title={
            bookmarks.length === 0
              ? 'No bookmarks saved yet'
              : 'No matching bookmarks'
          }
          description={
            bookmarks.length === 0
              ? 'Collect articles, docs, and tools to read later or link to projects.'
              : 'Try adjusting your search or filter pills.'
          }
          action={
            bookmarks.length === 0 ? (
              <Button
                size="sm"
                leftIcon={<Plus className="w-3.5 h-3.5" />}
                onClick={openCreateModal}
              >
                Add Bookmark
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredBookmarks.map((bm) => {
            const proj = bm.projectId ? projectMap.get(bm.projectId) : undefined;
            return (
              <Card
                key={bm.id}
                padding="md"
                hover
                className="flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <a
                        href={bm.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group inline-flex items-center gap-1.5 text-sm font-semibold text-ink hover:text-accent transition-colors"
                      >
                        <span className="truncate">{bm.title}</span>
                        <ExternalLink className="w-3.5 h-3.5 text-muted group-hover:text-accent shrink-0" />
                      </a>
                      <div className="text-[11px] font-mono text-muted truncate mt-0.5">
                        {formatDomain(bm.url)}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <IconButton
                        label={bm.isRead ? 'Mark as unread' : 'Mark as read'}
                        size="sm"
                        variant="ghost"
                        active={bm.isRead}
                        onClick={() => void toggleFlag(bm, 'isRead')}
                      >
                        {bm.isRead ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Circle className="w-3.5 h-3.5" />
                        )}
                      </IconButton>
                      <IconButton
                        label={bm.isPinned ? 'Unpin bookmark' : 'Pin bookmark'}
                        size="sm"
                        variant="ghost"
                        active={bm.isPinned}
                        onClick={() => void toggleFlag(bm, 'isPinned')}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </IconButton>
                      <IconButton
                        label="Edit bookmark"
                        size="sm"
                        variant="ghost"
                        onClick={() => openEditModal(bm)}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </IconButton>
                      <IconButton
                        label="Delete bookmark"
                        size="sm"
                        variant="ghost"
                        className="text-muted hover:text-red-600 dark:hover:text-red-400"
                        onClick={() => setDeleteTarget(bm)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </IconButton>
                    </div>
                  </div>

                  {bm.description && (
                    <p className="text-xs text-muted leading-relaxed line-clamp-2">
                      {bm.description}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-hairline/70">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="default">{bm.category || 'General'}</Badge>
                    {!bm.isRead && <Badge variant="accent">Unread</Badge>}
                    {proj && (
                      <button
                        type="button"
                        onClick={() =>
                          navigate('projects', { projectId: proj.id })
                        }
                        className="hover:opacity-80 transition-opacity"
                      >
                        <Badge variant="outline" dotColor={proj.color}>
                          {proj.title}
                        </Badge>
                      </button>
                    )}
                    {bm.tags.map((t) => (
                      <span
                        key={t}
                        className="text-[11px] text-muted bg-sidebar px-1.5 py-0.5 rounded border border-hairline"
                      >
                        #{t}
                      </span>
                    ))}
                  </div>
                  <span className="text-[11px] text-muted tabular-nums">
                    {formatShortDate(bm.createdAt)}
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add/Edit Bookmark Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Bookmark' : 'Add Bookmark'}
        size="md"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={saving}
              type="submit"
              form="bookmark-form"
            >
              {editing ? 'Save Changes' : 'Save Bookmark'}
            </Button>
          </>
        }
      >
        <form
          id="bookmark-form"
          onSubmit={(e) => void handleSave(e)}
          className="space-y-3"
        >
          <Input
            label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Local-First Software Essay"
            required
          />
          <Input
            label="URL"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com"
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Category"
              list="bookmark-category-suggestions"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Engineering, Design, Reading…"
            />
            <datalist id="bookmark-category-suggestions">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>

            <Select
              label="Linked Project"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              options={[
                { value: '', label: 'None' },
                ...projects.map((p) => ({ value: p.id, label: p.title })),
              ]}
            />
          </div>
          <Textarea
            label="Description"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Why is this link worth keeping?"
          />
          <Input
            label="Tags (comma-separated)"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="local-first, architecture"
          />
          <div className="flex items-center gap-5 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={isRead}
                onChange={(e) => setIsRead(e.target.checked)}
                className="rounded border-hairline accent-current"
              />
              Mark as read
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
                className="rounded border-hairline accent-current"
              />
              Pin to top
            </label>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete bookmark?"
        description={`"${deleteTarget?.title ?? ''}" will be permanently deleted.`}
        confirmLabel="Delete"
      />
    </div>
  );
};
