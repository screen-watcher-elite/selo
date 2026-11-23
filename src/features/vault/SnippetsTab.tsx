import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Pencil,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Snippet } from '../../../shared/types';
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

const LANGUAGE_PRESETS = [
  'typescript',
  'javascript',
  'sql',
  'python',
  'bash',
  'json',
  'css',
  'html',
  'markdown',
  'go',
  'rust',
];

export const SnippetsTab: React.FC = () => {
  const { toast, refreshKey, triggerRefresh } = useApp();

  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [languageFilter, setLanguageFilter] = useState('__all__');
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Snippet | null>(null);
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState('typescript');
  const [description, setDescription] = useState('');
  const [code, setCode] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Snippet | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadSnippets = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.get<Snippet[]>('/api/snippets');
      setSnippets(list);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to load snippets',
        'error',
      );
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadSnippets();
  }, [loadSnippets, refreshKey]);

  const availableLanguages = useMemo(() => {
    const set = new Set<string>();
    for (const s of snippets) {
      if (s.language) set.add(s.language.toLowerCase());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [snippets]);

  const filteredSnippets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return snippets.filter((s) => {
      if (
        languageFilter !== '__all__' &&
        s.language.toLowerCase() !== languageFilter.toLowerCase()
      ) {
        return false;
      }
      if (pinnedOnly && !s.isPinned) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.language.toLowerCase().includes(q) ||
        s.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [languageFilter, pinnedOnly, searchQuery, snippets]);

  const openCreateModal = () => {
    setEditing(null);
    setTitle('');
    setLanguage(languageFilter !== '__all__' ? languageFilter : 'typescript');
    setDescription('');
    setCode('');
    setTagsText('');
    setIsPinned(false);
    setModalOpen(true);
  };

  const openEditModal = (snippet: Snippet) => {
    setEditing(snippet);
    setTitle(snippet.title);
    setLanguage(snippet.language || 'typescript');
    setDescription(snippet.description || '');
    setCode(snippet.code || '');
    setTagsText((snippet.tags || []).join(', '));
    setIsPinned(Boolean(snippet.isPinned));
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      toast('Snippet title is required', 'warning');
      return;
    }

    const payload = {
      title: cleanTitle,
      language: language.trim().toLowerCase() || 'text',
      description: description.trim(),
      code,
      tags: parseTags(tagsText),
      isPinned,
    };

    setSaving(true);
    try {
      if (editing) {
        const updated = await api.patch<Snippet>(
          `/api/snippets/${editing.id}`,
          payload,
        );
        setSnippets((prev) =>
          prev.map((s) => (s.id === updated.id ? updated : s)),
        );
        toast('Snippet updated', 'success');
      } else {
        const created = await api.post<Snippet>('/api/snippets', payload);
        setSnippets((prev) => [created, ...prev]);
        toast('Snippet created', 'success');
      }
      setModalOpen(false);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to save snippet',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (snippet: Snippet) => {
    const nextPinned = !snippet.isPinned;
    setSnippets((prev) =>
      prev.map((s) =>
        s.id === snippet.id ? { ...s, isPinned: nextPinned } : s,
      ),
    );
    try {
      const updated = await api.patch<Snippet>(`/api/snippets/${snippet.id}`, {
        isPinned: nextPinned,
      });
      setSnippets((prev) =>
        prev.map((s) => (s.id === updated.id ? updated : s)),
      );
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to update snippet',
        'error',
      );
      void loadSnippets();
    }
  };

  const handleCopy = async (snippet: Snippet) => {
    try {
      await navigator.clipboard.writeText(snippet.code);
      setCopiedId(snippet.id);
      toast('Snippet copied to clipboard', 'success');
      setTimeout(() => {
        setCopiedId((prev) => (prev === snippet.id ? null : prev));
      }, 2000);
    } catch {
      toast('Clipboard permission unavailable', 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/snippets/${deleteTarget.id}`);
      setSnippets((prev) => prev.filter((s) => s.id !== deleteTarget.id));
      setDeleteTarget(null);
      triggerRefresh();
      toast('Snippet deleted', 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to delete snippet',
        'error',
      );
    } finally {
      setDeleting(false);
    }
  };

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
              placeholder="Search snippets & code…"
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
              value={languageFilter}
              onChange={(e) => setLanguageFilter(e.target.value)}
              options={[
                { value: '__all__', label: 'All languages' },
                ...availableLanguages.map((lang) => ({
                  value: lang,
                  label: lang,
                })),
              ]}
            />
          </div>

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
          Add Snippet
        </Button>
      </div>

      {/* Snippets List */}
      {loading && snippets.length === 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SkeletonCard rows={4} />
          <SkeletonCard rows={4} />
        </div>
      ) : filteredSnippets.length === 0 ? (
        <EmptyState
          icon={<Code2 className="w-5 h-5" />}
          title={
            snippets.length === 0
              ? 'No code snippets yet'
              : 'No matching snippets'
          }
          description={
            snippets.length === 0
              ? 'Save reusable SQL queries, bash one-liners, and TypeScript helpers.'
              : 'Try adjusting your search or language filter.'
          }
          action={
            snippets.length === 0 ? (
              <Button
                size="sm"
                leftIcon={<Plus className="w-3.5 h-3.5" />}
                onClick={openCreateModal}
              >
                Add Snippet
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredSnippets.map((snippet) => {
            const isCopied = copiedId === snippet.id;
            return (
              <Card
                key={snippet.id}
                padding="none"
                hover
                className="flex flex-col overflow-hidden"
              >
                <div className="px-4 py-3 border-b border-hairline flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-semibold text-ink truncate">
                        {snippet.title}
                      </h3>
                      <Badge variant="accent" className="font-mono">
                        {snippet.language || 'text'}
                      </Badge>
                    </div>
                    {snippet.description && (
                      <p className="text-xs text-muted mt-0.5 line-clamp-1">
                        {snippet.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      size="sm"
                      variant={isCopied ? 'secondary' : 'outline'}
                      onClick={() => void handleCopy(snippet)}
                      leftIcon={
                        isCopied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )
                      }
                    >
                      {isCopied ? 'Copied' : 'Copy'}
                    </Button>
                    <IconButton
                      label={snippet.isPinned ? 'Unpin snippet' : 'Pin snippet'}
                      size="sm"
                      variant="ghost"
                      active={snippet.isPinned}
                      onClick={() => void handleTogglePin(snippet)}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </IconButton>
                    <IconButton
                      label="Edit snippet"
                      size="sm"
                      variant="ghost"
                      onClick={() => openEditModal(snippet)}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </IconButton>
                    <IconButton
                      label="Delete snippet"
                      size="sm"
                      variant="ghost"
                      className="text-muted hover:text-red-600 dark:hover:text-red-400"
                      onClick={() => setDeleteTarget(snippet)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </IconButton>
                  </div>
                </div>

                <div className="bg-sidebar/55 px-4 py-3 overflow-x-auto max-h-60 flex-1">
                  <pre className="font-mono text-xs leading-relaxed text-ink whitespace-pre">
                    <code>{snippet.code || '// empty snippet'}</code>
                  </pre>
                </div>

                <div className="px-4 py-2 border-t border-hairline flex items-center justify-between gap-2 bg-surface">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {snippet.tags.map((tag) => (
                      <span
                        key={tag}
                        className="text-[11px] text-muted bg-sidebar px-1.5 py-0.5 rounded border border-hairline"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                  <span className="text-[11px] text-muted tabular-nums">
                    {formatShortDate(snippet.updatedAt)}
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add/Edit Snippet Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Snippet' : 'New Snippet'}
        size="lg"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={saving}
              type="submit"
              form="snippet-form"
            >
              {editing ? 'Save Snippet' : 'Create Snippet'}
            </Button>
          </>
        }
      >
        <form
          id="snippet-form"
          onSubmit={(e) => void handleSave(e)}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., SQLite FTS5 Sanitizer"
              required
            />
            <Input
              label="Language"
              list="snippet-language-presets"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              placeholder="typescript, sql, bash…"
            />
            <datalist id="snippet-language-presets">
              {LANGUAGE_PRESETS.map((l) => (
                <option key={l} value={l} />
              ))}
            </datalist>
          </div>
          <Input
            label="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Brief note about what this snippet does…"
          />
          <Textarea
            label="Code"
            rows={10}
            className="font-mono text-xs leading-relaxed"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Paste or write code…"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <Input
              label="Tags (comma-separated)"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="sqlite, utils"
            />
            <label className="inline-flex items-center gap-2 text-xs text-ink pb-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
                className="rounded border-hairline accent-current"
              />
              Pin snippet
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
        title="Delete snippet?"
        description={`"${deleteTarget?.title ?? ''}" will be permanently removed.`}
        confirmLabel="Delete"
      />
    </div>
  );
};
