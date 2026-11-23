import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  BookOpen,
  Bookmark as BookmarkIcon,
  CheckCircle2,
  ExternalLink,
  FileText,
  Inbox as InboxIcon,
  PenLine,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { InboxItem, Project } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api, ApiError } from '../../lib/api';
import { formatShortDate, todayStr } from '../../lib/utils';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  Input,
  Modal,
  Select,
  SkeletonCard,
  Tabs,
} from '../../components/ui';
import {
  PROCESSED_TYPE_META,
  type PromoteTarget,
  archiveInboxItem,
  extractUrlFromText,
  normalizeInboxResponse,
  promoteInboxItem,
} from './inboxHelpers';

type InboxFilterTab = 'pending' | 'processed';

export const InboxView: React.FC = () => {
  const { navigate, toast, refreshKey, triggerRefresh, setInboxCount } =
    useApp();

  const [tab, setTab] = useState<InboxFilterTab>('pending');
  const [allItems, setAllItems] = useState<InboxItem[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Frictionless capture input
  const [captureText, setCaptureText] = useState<string>('');
  const [capturing, setCapturing] = useState<boolean>(false);

  // Inline content editing
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<string>('');

  // Optional Task Promote Options row
  const [taskOptionsItemId, setTaskOptionsItemId] = useState<string | null>(
    null,
  );
  const [taskProjectId, setTaskProjectId] = useState<string>('');
  const [taskDueDate, setTaskDueDate] = useState<string>('');

  // Bookmark URL Prompt Modal (when no URL detected in item content)
  const [bookmarkPromptItem, setBookmarkPromptItem] =
    useState<InboxItem | null>(null);
  const [bookmarkTitle, setBookmarkTitle] = useState<string>('');
  const [bookmarkUrl, setBookmarkUrl] = useState<string>('');

  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());

  const loadInbox = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const [rawInbox, projList] = await Promise.all([
          api.get<InboxItem[] | { items?: InboxItem[] }>('/api/inbox'),
          api.get<Project[]>('/api/projects').catch(() => [] as Project[]),
        ]);
        const items = normalizeInboxResponse(rawInbox);
        setAllItems(items);
        setProjects(projList);
        const pendingCount = items.filter((i) => !i.processed).length;
        setInboxCount(pendingCount);
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.message : 'Could not load inbox';
        setError(msg);
        if (!silent) toast(msg, 'error');
      } finally {
        setLoading(false);
      }
    },
    [setInboxCount, toast],
  );

  useEffect(() => {
    void loadInbox(allItems.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const pendingItems = useMemo(
    () => allItems.filter((i) => !i.processed),
    [allItems],
  );
  const processedItems = useMemo(
    () => allItems.filter((i) => i.processed),
    [allItems],
  );
  const visibleItems = tab === 'pending' ? pendingItems : processedItems;

  const setItemBusy = (id: string, busy: boolean) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const handleCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = captureText.trim();
    if (!content || capturing) return;
    setCapturing(true);
    try {
      await api.post<InboxItem>('/api/inbox', {
        content,
        source: 'inbox',
      });
      setCaptureText('');
      toast('Captured to Inbox', 'success');
      await loadInbox(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Failed to capture thought',
        'error',
      );
    } finally {
      setCapturing(false);
    }
  };

  const handleSaveEdit = async (item: InboxItem) => {
    const clean = editDraft.trim();
    if (!clean || clean === item.content) {
      setEditingId(null);
      return;
    }
    setItemBusy(item.id, true);
    try {
      await api.patch<InboxItem>(`/api/inbox/${item.id}`, { content: clean });
      setEditingId(null);
      await loadInbox(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not update item',
        'error',
      );
    } finally {
      setItemBusy(item.id, false);
    }
  };

  const handlePromote = async (
    item: InboxItem,
    target: PromoteTarget,
    extra?: { url?: string; title?: string; projectId?: string | null; dueDate?: string | null },
  ) => {
    if (target === 'bookmark' && !extra?.url) {
      const detectedUrl = extractUrlFromText(item.content);
      if (!detectedUrl) {
        setBookmarkPromptItem(item);
        setBookmarkTitle(item.content.slice(0, 120));
        setBookmarkUrl('https://');
        return;
      }
      extra = { ...extra, url: detectedUrl };
    }

    setItemBusy(item.id, true);
    try {
      await promoteInboxItem(item.id, {
        target,
        ...extra,
      });
      const targetLabel =
        target === 'diary'
          ? "Appended to Today's Diary"
          : `Promoted to ${PROCESSED_TYPE_META[target].label}`;
      toast(targetLabel, 'success');
      setTaskOptionsItemId(null);
      setBookmarkPromptItem(null);
      await loadInbox(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Promotion failed',
        'error',
      );
    } finally {
      setItemBusy(item.id, false);
    }
  };

  const handleArchive = async (item: InboxItem) => {
    setItemBusy(item.id, true);
    try {
      await archiveInboxItem(item.id);
      toast('Item archived', 'default');
      await loadInbox(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not archive item',
        'error',
      );
    } finally {
      setItemBusy(item.id, false);
    }
  };

  const handleRestore = async (item: InboxItem) => {
    setItemBusy(item.id, true);
    try {
      await api.patch<InboxItem>(`/api/inbox/${item.id}`, {
        processed: false,
        processedType: null,
        processedId: null,
      });
      toast('Moved back to Pending', 'default');
      await loadInbox(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not restore item',
        'error',
      );
    } finally {
      setItemBusy(item.id, false);
    }
  };

  const handleDelete = async (id: string) => {
    setItemBusy(id, true);
    try {
      await api.delete(`/api/inbox/${id}`);
      toast('Item deleted', 'default');
      await loadInbox(true);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not delete item',
        'error',
      );
    } finally {
      setItemBusy(id, false);
    }
  };

  const openPromotedDestination = (item: InboxItem) => {
    if (!item.processedType) return;
    if (item.processedType === 'task') {
      navigate('tasks', item.processedId ? { taskId: item.processedId } : {});
    } else if (item.processedType === 'note') {
      navigate('knowledge', item.processedId ? { noteId: item.processedId } : {});
    } else if (item.processedType === 'bookmark') {
      navigate('vault', { tab: 'bookmarks', bookmarkId: item.processedId });
    } else if (item.processedType === 'diary') {
      navigate('diary', { diaryDate: todayStr() });
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink tracking-tight">
            Inbox & Triage
          </h1>
          <p className="text-xs text-muted mt-0.5">
            Capture fleeting thoughts first, then promote cleanly into tasks, notes, bookmarks, or your diary.
          </p>
        </div>

        <Tabs
          variant="pill"
          size="sm"
          value={tab}
          onChange={(v) => setTab(v as InboxFilterTab)}
          items={[
            { id: 'pending', label: 'Pending', badge: pendingItems.length },
            {
              id: 'processed',
              label: 'Processed',
              badge: processedItems.length,
            },
          ]}
        />
      </div>

      {/* Frictionless Quick Capture Input */}
      <Card padding="sm">
        <form
          onSubmit={(e) => void handleCapture(e)}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
        >
          <input
            type="text"
            autoFocus
            value={captureText}
            onChange={(e) => setCaptureText(e.target.value)}
            placeholder="Capture anything on your mind — URL, task idea, quote, reminder…"
            className="flex-1 h-10 rounded-lg bg-canvas/70 border border-hairline px-3.5 text-sm text-ink placeholder:text-muted/70 focus:outline-none focus:border-accent"
          />
          <Button
            type="submit"
            loading={capturing}
            disabled={!captureText.trim()}
            leftIcon={<Plus className="w-4 h-4" />}
          >
            Capture
          </Button>
        </form>
      </Card>

      {/* Items List */}
      {loading && allItems.length === 0 ? (
        <div className="space-y-3">
          <SkeletonCard rows={2} />
          <SkeletonCard rows={2} />
        </div>
      ) : error && allItems.length === 0 ? (
        <EmptyState
          title="Could not load inbox"
          description={error}
          action={
            <Button
              size="sm"
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void loadInbox(false)}
            >
              Retry
            </Button>
          }
        />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          icon={<InboxIcon className="w-5 h-5" />}
          title={
            tab === 'pending' ? 'Inbox zero achieved' : 'No processed items yet'
          }
          description={
            tab === 'pending'
              ? 'All captured thoughts have been triaged. Use the input above whenever a new idea strikes.'
              : 'Items you promote to tasks, notes, bookmarks, or diary appear here.'
          }
        />
      ) : (
        <div className="space-y-3">
          {visibleItems.map((item) => {
            const busy = busyIds.has(item.id);
            const isEditing = editingId === item.id;
            const showTaskOptions = taskOptionsItemId === item.id;
            const detectedUrl = extractUrlFromText(item.content);
            const processedMeta = item.processedType
              ? PROCESSED_TYPE_META[item.processedType]
              : null;

            return (
              <Card key={item.id} padding="md" className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleSaveEdit(item);
                        }}
                        className="flex flex-col sm:flex-row gap-2"
                      >
                        <input
                          type="text"
                          autoFocus
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="flex-1 h-8 rounded-lg border border-accent bg-canvas px-2.5 text-sm text-ink focus:outline-none"
                        />
                        <div className="flex items-center gap-1.5">
                          <Button type="submit" size="sm" loading={busy}>
                            Save
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditingId(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <p className="text-sm text-ink leading-relaxed whitespace-pre-wrap break-words">
                        {item.content}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] text-muted">
                      <span>{formatShortDate(item.createdAt)}</span>
                      <span>·</span>
                      <span className="capitalize">
                        {item.source.replace(/_/g, ' ')}
                      </span>
                      {detectedUrl && (
                        <a
                          href={detectedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-accent hover:underline"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span className="truncate max-w-[200px]">
                            {detectedUrl}
                          </span>
                        </a>
                      )}
                      {processedMeta && (
                        <Badge variant={processedMeta.variant} size="sm">
                          {processedMeta.label}
                        </Badge>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {!item.processed && !isEditing && (
                      <IconButton
                        label="Edit thought"
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          setEditingId(item.id);
                          setEditDraft(item.content);
                        }}
                      >
                        <PenLine className="w-3.5 h-3.5" />
                      </IconButton>
                    )}
                    <IconButton
                      label="Delete item"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleDelete(item.id)}
                      className="text-muted hover:text-red-600 dark:hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </IconButton>
                  </div>
                </div>

                {/* Action Row */}
                {!item.processed ? (
                  <div className="pt-2.5 border-t border-hairline flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="inline-flex items-center">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
                          onClick={() => void handlePromote(item, 'task')}
                          className="rounded-r-none"
                        >
                          Task
                        </Button>
                        <button
                          type="button"
                          title="Set project & due date for Task"
                          aria-label="Task promotion options"
                          onClick={() => {
                            if (showTaskOptions) {
                              setTaskOptionsItemId(null);
                            } else {
                              setTaskOptionsItemId(item.id);
                              setTaskProjectId('');
                              setTaskDueDate('');
                            }
                          }}
                          className="h-7 px-1.5 rounded-r-md border border-l-0 border-hairline bg-sidebar text-muted hover:text-ink transition-colors flex items-center"
                        >
                          <SlidersHorizontal className="w-3 h-3" />
                        </button>
                      </div>

                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        leftIcon={<FileText className="w-3.5 h-3.5" />}
                        onClick={() => void handlePromote(item, 'note')}
                      >
                        Note
                      </Button>

                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        leftIcon={<BookmarkIcon className="w-3.5 h-3.5" />}
                        onClick={() => void handlePromote(item, 'bookmark')}
                      >
                        Bookmark
                      </Button>

                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        leftIcon={<BookOpen className="w-3.5 h-3.5" />}
                        onClick={() => void handlePromote(item, 'diary')}
                      >
                        Today’s Diary
                      </Button>
                    </div>

                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      leftIcon={<Archive className="w-3.5 h-3.5" />}
                      onClick={() => void handleArchive(item)}
                    >
                      Archive
                    </Button>
                  </div>
                ) : (
                  <div className="pt-2.5 border-t border-hairline flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {processedMeta?.navView && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openPromotedDestination(item)}
                        >
                          Open in {processedMeta.label}
                        </Button>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                      onClick={() => void handleRestore(item)}
                    >
                      Move to Pending
                    </Button>
                  </div>
                )}

                {/* Optional Project / Due Date Row for Task Promotion */}
                {showTaskOptions && !item.processed && (
                  <div className="rounded-lg border border-hairline bg-sidebar/50 p-3 flex flex-col sm:flex-row sm:items-end gap-2.5">
                    <Select
                      label="Project (optional)"
                      selectSize="sm"
                      value={taskProjectId}
                      onChange={(e) => setTaskProjectId(e.target.value)}
                      wrapperClassName="flex-1"
                    >
                      <option value="">No project</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </Select>

                    <Input
                      label="Due Date (optional)"
                      type="date"
                      inputSize="sm"
                      value={taskDueDate}
                      onChange={(e) => setTaskDueDate(e.target.value)}
                      wrapperClassName="w-full sm:w-44"
                    />

                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        loading={busy}
                        onClick={() =>
                          void handlePromote(item, 'task', {
                            projectId: taskProjectId || null,
                            dueDate: taskDueDate || null,
                          })
                        }
                      >
                        Create Task
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setTaskOptionsItemId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Bookmark URL Prompt Modal */}
      <Modal
        open={Boolean(bookmarkPromptItem)}
        onClose={() => setBookmarkPromptItem(null)}
        title="Save as Bookmark"
        description="No URL was detected in this note. Enter the destination link."
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setBookmarkPromptItem(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="inbox-bookmark-form"
              size="sm"
              loading={
                bookmarkPromptItem ? busyIds.has(bookmarkPromptItem.id) : false
              }
            >
              Save Bookmark
            </Button>
          </>
        }
      >
        <form
          id="inbox-bookmark-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!bookmarkPromptItem) return;
            const url = bookmarkUrl.trim();
            if (!url || url === 'https://') {
              toast('Please enter a valid URL', 'warning');
              return;
            }
            void handlePromote(bookmarkPromptItem, 'bookmark', {
              title: bookmarkTitle.trim() || bookmarkPromptItem.content,
              url,
            });
          }}
          className="space-y-3"
        >
          <Input
            label="Title"
            value={bookmarkTitle}
            onChange={(e) => setBookmarkTitle(e.target.value)}
            required
          />
          <Input
            label="URL"
            type="url"
            value={bookmarkUrl}
            onChange={(e) => setBookmarkUrl(e.target.value)}
            placeholder="https://example.com"
            autoFocus
            required
          />
        </form>
      </Modal>
    </div>
  );
};
