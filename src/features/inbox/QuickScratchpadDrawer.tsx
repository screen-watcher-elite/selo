import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ArrowRight,
  BookOpen,
  Bookmark as BookmarkIcon,
  CheckCircle2,
  FileText,
  Inbox as InboxIcon,
  Plus,
  Trash2,
} from 'lucide-react';
import type { InboxItem } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api, ApiError } from '../../lib/api';
import { formatShortDate } from '../../lib/utils';
import { Button, Drawer, EmptyState, IconButton, Skeleton } from '../../components/ui';
import {
  PROCESSED_TYPE_META,
  type PromoteTarget,
  archiveInboxItem,
  extractUrlFromText,
  normalizeInboxResponse,
  promoteInboxItem,
} from './inboxHelpers';

export const QuickScratchpadDrawer: React.FC = () => {
  const {
    scratchpadOpen,
    setScratchpadOpen,
    navigate,
    toast,
    refreshKey,
    triggerRefresh,
    setInboxCount,
  } = useApp();

  const [items, setItems] = useState<InboxItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [captureText, setCaptureText] = useState<string>('');
  const [capturing, setCapturing] = useState<boolean>(false);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());

  // Inline URL prompt inside scratchpad drawer when promoting to bookmark without URL
  const [urlPromptId, setUrlPromptId] = useState<string | null>(null);
  const [urlDraft, setUrlDraft] = useState<string>('https://');

  const loadPending = useCallback(async () => {
    setLoading(true);
    try {
      const raw = await api.get<InboxItem[] | { items?: InboxItem[] }>(
        '/api/inbox',
        { processed: false },
      );
      const list = normalizeInboxResponse(raw).filter((i) => !i.processed);
      setItems(list);
      setInboxCount(list.length);
    } catch {
      // Keep quiet on drawer open failure unless action fails
    } finally {
      setLoading(false);
    }
  }, [setInboxCount]);

  useEffect(() => {
    if (scratchpadOpen) {
      void loadPending();
    } else {
      setUrlPromptId(null);
    }
  }, [loadPending, refreshKey, scratchpadOpen]);

  const setBusy = (id: string, busy: boolean) => {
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
      const created = await api.post<InboxItem>('/api/inbox', {
        content,
        source: 'scratchpad',
      });
      setCaptureText('');
      setItems((prev) => {
        const next = [created, ...prev];
        setInboxCount(next.length);
        return next;
      });
      toast('Saved to Scratchpad', 'success');
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not save thought',
        'error',
      );
    } finally {
      setCapturing(false);
    }
  };

  const handlePromote = async (
    item: InboxItem,
    target: PromoteTarget,
    explicitUrl?: string,
  ) => {
    let url = explicitUrl;
    if (target === 'bookmark' && !url) {
      const detected = extractUrlFromText(item.content);
      if (!detected) {
        setUrlPromptId(item.id);
        setUrlDraft('https://');
        return;
      }
      url = detected;
    }

    setBusy(item.id, true);
    try {
      await promoteInboxItem(item.id, {
        target,
        ...(url ? { url } : {}),
      });
      setUrlPromptId(null);
      setItems((prev) => {
        const next = prev.filter((i) => i.id !== item.id);
        setInboxCount(next.length);
        return next;
      });
      toast(
        target === 'diary'
          ? "Appended to Today's Diary"
          : `Promoted to ${PROCESSED_TYPE_META[target].label}`,
        'success',
      );
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Promotion failed',
        'error',
      );
    } finally {
      setBusy(item.id, false);
    }
  };

  const handleArchive = async (item: InboxItem) => {
    setBusy(item.id, true);
    try {
      await archiveInboxItem(item.id);
      setItems((prev) => {
        const next = prev.filter((i) => i.id !== item.id);
        setInboxCount(next.length);
        return next;
      });
      toast('Archived', 'default');
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not archive item',
        'error',
      );
    } finally {
      setBusy(item.id, false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(id, true);
    try {
      await api.delete(`/api/inbox/${id}`);
      setItems((prev) => {
        const next = prev.filter((i) => i.id !== id);
        setInboxCount(next.length);
        return next;
      });
      toast('Deleted', 'default');
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Could not delete item',
        'error',
      );
    } finally {
      setBusy(id, false);
    }
  };

  return (
    <Drawer
      open={scratchpadOpen}
      onClose={() => setScratchpadOpen(false)}
      title="Quick Scratchpad"
      description="Capture thoughts from anywhere without breaking flow."
      widthClass="max-w-md w-full"
      footer={
        <div className="flex items-center justify-between w-full gap-2">
          <Button
            size="sm"
            variant="ghost"
            rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
            onClick={() => {
              setScratchpadOpen(false);
              navigate('inbox');
            }}
          >
            Open Full Inbox
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setScratchpadOpen(false)}
          >
            Close
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <form onSubmit={(e) => void handleCapture(e)} className="space-y-2">
          <textarea
            autoFocus
            rows={2}
            value={captureText}
            onChange={(e) => setCaptureText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void handleCapture(e);
              }
            }}
            placeholder="Jot down a thought, task, or URL… (Ctrl/Cmd+Enter to save)"
            className="w-full rounded-lg bg-canvas border border-hairline px-3 py-2 text-sm text-ink placeholder:text-muted/70 focus:outline-none focus:border-accent resize-none"
          />
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-muted tabular-nums">
              {items.length} pending
            </span>
            <Button
              type="submit"
              size="sm"
              loading={capturing}
              disabled={!captureText.trim()}
              leftIcon={<Plus className="w-3.5 h-3.5" />}
            >
              Capture
            </Button>
          </div>
        </form>

        <div className="border-t border-hairline pt-3">
          {loading && items.length === 0 ? (
            <div className="space-y-2">
              <Skeleton lines={2} />
              <Skeleton lines={2} />
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              compact
              icon={<InboxIcon className="w-4 h-4" />}
              title="Scratchpad is clear"
              description="Pending inbox items appear here for instant triage."
            />
          ) : (
            <div className="space-y-2.5">
              {items.map((item) => {
                const busy = busyIds.has(item.id);
                const showingUrlPrompt = urlPromptId === item.id;

                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-hairline bg-canvas/50 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs text-ink leading-relaxed whitespace-pre-wrap break-words flex-1">
                        {item.content}
                      </p>
                      <IconButton
                        label="Delete thought"
                        size="sm"
                        disabled={busy}
                        onClick={() => void handleDelete(item.id)}
                        className="text-muted hover:text-red-600 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </IconButton>
                    </div>

                    {showingUrlPrompt && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const cleanUrl = urlDraft.trim();
                          if (!cleanUrl || cleanUrl === 'https://') {
                            toast('Enter a valid URL', 'warning');
                            return;
                          }
                          void handlePromote(item, 'bookmark', cleanUrl);
                        }}
                        className="flex items-center gap-1.5 pt-1"
                      >
                        <input
                          type="url"
                          autoFocus
                          value={urlDraft}
                          onChange={(e) => setUrlDraft(e.target.value)}
                          placeholder="https://…"
                          className="flex-1 h-7 rounded-md border border-accent bg-surface px-2 text-xs text-ink focus:outline-none"
                        />
                        <Button type="submit" size="sm" loading={busy}>
                          Save
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setUrlPromptId(null)}
                        >
                          Cancel
                        </Button>
                      </form>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-hairline/70">
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePromote(item, 'task')}
                          title="Promote to Task"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-hairline bg-surface text-[11px] font-medium text-ink hover:bg-sidebar transition-colors"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          Task
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePromote(item, 'note')}
                          title="Promote to Note"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-hairline bg-surface text-[11px] font-medium text-ink hover:bg-sidebar transition-colors"
                        >
                          <FileText className="w-3 h-3" />
                          Note
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePromote(item, 'bookmark')}
                          title="Promote to Bookmark"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-hairline bg-surface text-[11px] font-medium text-ink hover:bg-sidebar transition-colors"
                        >
                          <BookmarkIcon className="w-3 h-3" />
                          Link
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePromote(item, 'diary')}
                          title="Append to Today's Diary"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-hairline bg-surface text-[11px] font-medium text-ink hover:bg-sidebar transition-colors"
                        >
                          <BookOpen className="w-3 h-3" />
                          Diary
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <span className="text-[10px] text-muted">
                          {formatShortDate(item.createdAt)}
                        </span>
                        <IconButton
                          label="Archive"
                          size="sm"
                          disabled={busy}
                          onClick={() => void handleArchive(item)}
                        >
                          <Archive className="w-3 h-3" />
                        </IconButton>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Drawer>
  );
};
