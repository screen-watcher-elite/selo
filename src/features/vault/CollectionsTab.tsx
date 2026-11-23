import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Download,
  ExternalLink,
  Pencil,
  Plus,
  Search,
  Settings2,
  Star,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  Collection,
  CollectionCellValue,
  CollectionColumn,
  CollectionColumnType,
  CollectionRow,
} from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { cn } from '../../lib/utils';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Input,
  Modal,
  Select,
  Skeleton,
  Textarea,
} from '../../components/ui';

interface DraftColumn {
  id: string;
  name: string;
  type: CollectionColumnType;
  optionsText: string;
}

const COLUMN_TYPE_OPTIONS: Array<{ value: CollectionColumnType; label: string }> = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'date', label: 'Date' },
  { value: 'select', label: 'Select' },
  { value: 'checkbox', label: 'Checkbox' },
  { value: 'url', label: 'URL' },
  { value: 'rating', label: 'Rating (1-5)' },
];

function makeColumnId(name: string, idx: number): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const rand = Math.random().toString(36).slice(2, 6);
  return `${slug || `col_${idx + 1}`}_${rand}`;
}

function defaultCellValue(type: CollectionColumnType): CollectionCellValue {
  switch (type) {
    case 'checkbox':
      return false;
    case 'rating':
      return 0;
    case 'number':
      return null;
    default:
      return '';
  }
}

export const CollectionsTab: React.FC = () => {
  const { toast, refreshKey, triggerRefresh } = useApp();

  const [collections, setCollections] = useState<Collection[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rows, setRows] = useState<CollectionRow[]>([]);
  const [loadingCollections, setLoadingCollections] = useState(true);
  const [loadingRows, setLoadingRows] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [sortColId, setSortColId] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  // Inline editing state: { rowId, colId, value }
  const [editingCell, setEditingCell] = useState<{
    rowId: string;
    colId: string;
    draftValue: string;
  } | null>(null);

  // Schema builder modal
  const [schemaModalOpen, setSchemaModalOpen] = useState(false);
  const [editingCollection, setEditingCollection] = useState<Collection | null>(null);
  const [colTitle, setColTitle] = useState('');
  const [colDescription, setColDescription] = useState('');
  const [draftColumns, setDraftColumns] = useState<DraftColumn[]>([]);
  const [savingSchema, setSavingSchema] = useState(false);

  // CSV Import modal
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importingCsv, setImportingCsv] = useState(false);

  // Delete collection confirmation
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingCollection, setDeletingCollection] = useState(false);

  const loadCollections = useCallback(async () => {
    setLoadingCollections(true);
    try {
      const list = await api.get<Collection[]>('/api/collections');
      setCollections(list);
      setSelectedId((prev) => {
        if (prev && list.some((c) => c.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to load collections',
        'error',
      );
    } finally {
      setLoadingCollections(false);
    }
  }, [toast]);

  const loadRows = useCallback(
    async (collectionId: string) => {
      setLoadingRows(true);
      try {
        const data = await api.get<CollectionRow[]>(
          `/api/collections/${collectionId}/rows`,
        );
        setRows(data);
      } catch (err) {
        toast(
          err instanceof Error ? err.message : 'Failed to load collection rows',
          'error',
        );
      } finally {
        setLoadingRows(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    void loadCollections();
  }, [loadCollections, refreshKey]);

  useEffect(() => {
    if (!selectedId) {
      setRows([]);
      return;
    }
    setSortColId(null);
    setEditingCell(null);
    void loadRows(selectedId);
  }, [loadRows, selectedId]);

  const activeCollection = useMemo(
    () => collections.find((c) => c.id === selectedId) ?? null,
    [collections, selectedId],
  );

  const openNewCollectionModal = () => {
    setEditingCollection(null);
    setColTitle('');
    setColDescription('');
    setDraftColumns([
      { id: makeColumnId('name', 0), name: 'Name', type: 'text', optionsText: '' },
      {
        id: makeColumnId('status', 1),
        name: 'Status',
        type: 'select',
        optionsText: 'Backlog, Active, Done',
      },
      { id: makeColumnId('notes', 2), name: 'Notes', type: 'text', optionsText: '' },
    ]);
    setSchemaModalOpen(true);
  };

  const openEditSchemaModal = (collection: Collection) => {
    setEditingCollection(collection);
    setColTitle(collection.title);
    setColDescription(collection.description || '');
    setDraftColumns(
      collection.columns.map((col) => ({
        id: col.id,
        name: col.name,
        type: col.type,
        optionsText: (col.options || []).join(', '),
      })),
    );
    setSchemaModalOpen(true);
  };

  const handleSaveCollectionSchema = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = colTitle.trim();
    if (!title) {
      toast('Collection title is required', 'warning');
      return;
    }
    const validColumns: CollectionColumn[] = draftColumns
      .filter((c) => c.name.trim().length > 0)
      .map((c, idx) => {
        const col: CollectionColumn = {
          id: c.id || makeColumnId(c.name, idx),
          name: c.name.trim(),
          type: c.type,
        };
        if (c.type === 'select') {
          col.options = c.optionsText
            .split(',')
            .map((o) => o.trim())
            .filter(Boolean);
        }
        return col;
      });

    if (validColumns.length === 0) {
      toast('Add at least one named column', 'warning');
      return;
    }

    setSavingSchema(true);
    try {
      if (editingCollection) {
        const updated = await api.patch<Collection>(
          `/api/collections/${editingCollection.id}`,
          {
            title,
            description: colDescription.trim(),
            columns: validColumns,
          },
        );
        setCollections((prev) =>
          prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)),
        );
        toast('Collection updated', 'success');
      } else {
        const created = await api.post<Collection>('/api/collections', {
          title,
          description: colDescription.trim(),
          icon: 'table',
          columns: validColumns,
        });
        setCollections((prev) => [...prev, created]);
        setSelectedId(created.id);
        toast(`Created "${created.title}"`, 'success');
      }
      setSchemaModalOpen(false);
      triggerRefresh();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to save collection',
        'error',
      );
    } finally {
      setSavingSchema(false);
    }
  };

  const handleDeleteCollection = async () => {
    if (!activeCollection) return;
    setDeletingCollection(true);
    try {
      const deletedId = activeCollection.id;
      await api.delete(`/api/collections/${deletedId}`);
      const remaining = collections.filter((c) => c.id !== deletedId);
      setCollections(remaining);
      setSelectedId(remaining[0]?.id ?? null);
      setDeleteDialogOpen(false);
      triggerRefresh();
      toast('Collection deleted', 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to delete collection',
        'error',
      );
    } finally {
      setDeletingCollection(false);
    }
  };

  const handleAddRow = async () => {
    if (!activeCollection) return;
    const initialData: Record<string, CollectionCellValue> = {};
    for (const col of activeCollection.columns) {
      initialData[col.id] = defaultCellValue(col.type);
    }
    try {
      const created = await api.post<CollectionRow>(
        `/api/collections/${activeCollection.id}/rows`,
        { data: initialData },
      );
      setRows((prev) => [...prev, created]);
      setCollections((prev) =>
        prev.map((c) =>
          c.id === activeCollection.id
            ? { ...c, rowCount: (c.rowCount ?? rows.length) + 1 }
            : c,
        ),
      );
      const firstEditable = activeCollection.columns.find(
        (c) => c.type === 'text' || c.type === 'number' || c.type === 'url',
      );
      if (firstEditable) {
        setEditingCell({
          rowId: created.id,
          colId: firstEditable.id,
          draftValue: '',
        });
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to add row', 'error');
    }
  };

  const handleUpdateCell = async (
    row: CollectionRow,
    colId: string,
    nextVal: CollectionCellValue,
  ) => {
    if (!activeCollection) return;
    const nextData = { ...row.data, [colId]: nextVal };
    setRows((prev) =>
      prev.map((r) => (r.id === row.id ? { ...r, data: nextData } : r)),
    );
    try {
      const updated = await api.patch<CollectionRow>(
        `/api/collections/${activeCollection.id}/rows/${row.id}`,
        { data: nextData },
      );
      setRows((prev) => prev.map((r) => (r.id === row.id ? updated : r)));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to update cell', 'error');
      void loadRows(activeCollection.id);
    }
  };

  const commitInlineEdit = async (row: CollectionRow, col: CollectionColumn) => {
    if (!editingCell || editingCell.rowId !== row.id || editingCell.colId !== col.id) {
      return;
    }
    const raw = editingCell.draftValue;
    let parsed: CollectionCellValue = raw;
    if (col.type === 'number') {
      parsed = raw.trim() === '' ? null : Number(raw);
      if (parsed !== null && Number.isNaN(parsed)) {
        toast('Please enter a valid number', 'warning');
        return;
      }
    }
    setEditingCell(null);
    if ((row.data[col.id] ?? '') !== parsed) {
      await handleUpdateCell(row, col.id, parsed);
    }
  };

  const handleDeleteRow = async (rowId: string) => {
    if (!activeCollection) return;
    try {
      await api.delete(`/api/collections/${activeCollection.id}/rows/${rowId}`);
      setRows((prev) => prev.filter((r) => r.id !== rowId));
      setCollections((prev) =>
        prev.map((c) =>
          c.id === activeCollection.id
            ? { ...c, rowCount: Math.max(0, (c.rowCount ?? rows.length) - 1) }
            : c,
        ),
      );
      toast('Row deleted', 'default');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to delete row', 'error');
    }
  };

  const handleExportCsv = async () => {
    if (!activeCollection) return;
    try {
      const res = await fetch(`/api/collections/${activeCollection.id}/export.csv`);
      if (!res.ok) throw new Error('CSV export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = activeCollection.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      a.download = `${safeName || 'collection'}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast('CSV exported', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to export CSV', 'error');
    }
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCollection || !csvText.trim()) return;
    setImportingCsv(true);
    try {
      const res = await api.post<{ imported: number; rows: CollectionRow[] }>(
        `/api/collections/${activeCollection.id}/import.csv`,
        { csv: csvText },
      );
      await loadRows(activeCollection.id);
      await loadCollections();
      setImportModalOpen(false);
      setCsvText('');
      toast(`Imported ${res.imported} rows`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'CSV import failed', 'error');
    } finally {
      setImportingCsv(false);
    }
  };

  const toggleSort = (colId: string) => {
    if (sortColId !== colId) {
      setSortColId(colId);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortColId(null);
    }
  };

  const filteredAndSortedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let result = rows;
    if (q) {
      result = rows.filter((row) =>
        Object.values(row.data).some((val) =>
          String(val ?? '')
            .toLowerCase()
            .includes(q),
        ),
      );
    }
    if (sortColId) {
      const col = activeCollection?.columns.find((c) => c.id === sortColId);
      result = [...result].sort((a, b) => {
        const av = a.data[sortColId];
        const bv = b.data[sortColId];
        if (av === bv) return 0;
        if (av === null || av === undefined || av === '') return 1;
        if (bv === null || bv === undefined || bv === '') return -1;

        let cmp = 0;
        if (col?.type === 'number' || col?.type === 'rating') {
          cmp = Number(av) - Number(bv);
        } else if (col?.type === 'checkbox') {
          cmp = Number(Boolean(av)) - Number(Boolean(bv));
        } else {
          cmp = String(av).localeCompare(String(bv), undefined, {
            numeric: true,
            sensitivity: 'base',
          });
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }
    return result;
  }, [activeCollection?.columns, rows, searchQuery, sortColId, sortDir]);

  if (loadingCollections && collections.length === 0) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Skeleton className="lg:col-span-3 h-72 rounded-xl" />
        <Skeleton className="lg:col-span-9 h-72 rounded-xl" />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      {/* Left Sidebar: Collections List */}
      <aside className="lg:col-span-3 rounded-xl border border-hairline bg-surface shadow-subtle p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted">
            Tables
          </span>
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<Plus className="w-3.5 h-3.5" />}
            onClick={openNewCollectionModal}
          >
            New
          </Button>
        </div>

        {collections.length === 0 ? (
          <p className="text-xs text-muted py-4 text-center">
            No structured tables yet.
          </p>
        ) : (
          <div className="space-y-1">
            {collections.map((col) => {
              const active = col.id === selectedId;
              return (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => setSelectedId(col.id)}
                  className={cn(
                    'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors border',
                    active
                      ? 'bg-accent-soft/75 border-accent/25 text-ink'
                      : 'bg-transparent border-transparent hover:bg-sidebar text-ink/85',
                  )}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Table2
                      className={cn(
                        'w-3.5 h-3.5 shrink-0',
                        active ? 'text-accent' : 'text-muted',
                      )}
                    />
                    <span className="text-xs font-medium truncate">
                      {col.title}
                    </span>
                  </span>
                  <span className="text-[11px] tabular-nums text-muted">
                    {col.rowCount ?? (col.id === selectedId ? rows.length : 0)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </aside>

      {/* Main Table Area */}
      <section className="lg:col-span-9 space-y-4">
        {!activeCollection ? (
          <EmptyState
            icon={<Table2 className="w-5 h-5" />}
            title="Create your first structured collection"
            description="Track reading lists, software subscriptions, workouts, or anything else with custom typed columns and CSV import/export."
            action={
              <Button
                size="sm"
                leftIcon={<Plus className="w-3.5 h-3.5" />}
                onClick={openNewCollectionModal}
              >
                New Collection
              </Button>
            }
          />
        ) : (
          <div className="rounded-xl border border-hairline bg-surface shadow-subtle overflow-hidden">
            {/* Collection Toolbar */}
            <div className="p-4 border-b border-hairline flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-semibold text-ink tracking-tight">
                    {activeCollection.title}
                  </h2>
                  <Badge variant="muted" className="tabular-nums">
                    {rows.length} row{rows.length === 1 ? '' : 's'}
                  </Badge>
                </div>
                {activeCollection.description && (
                  <p className="text-xs text-muted mt-0.5">
                    {activeCollection.description}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<Upload className="w-3.5 h-3.5" />}
                  onClick={() => setImportModalOpen(true)}
                >
                  Import CSV
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<Download className="w-3.5 h-3.5" />}
                  onClick={() => void handleExportCsv()}
                >
                  Export CSV
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<Settings2 className="w-3.5 h-3.5" />}
                  onClick={() => openEditSchemaModal(activeCollection)}
                >
                  Columns
                </Button>
                <IconButton
                  label="Delete collection"
                  size="sm"
                  variant="ghost"
                  className="text-muted hover:text-red-600 dark:hover:text-red-400"
                  onClick={() => setDeleteDialogOpen(true)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </IconButton>
              </div>
            </div>

            {/* Search & Add Row Bar */}
            <div className="px-4 py-2.5 bg-sidebar/35 border-b border-hairline flex flex-wrap items-center justify-between gap-2">
              <div className="w-64">
                <Input
                  inputSize="sm"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter rows…"
                  leftIcon={<Search className="w-3.5 h-3.5" />}
                />
              </div>
              <Button
                size="sm"
                variant="primary"
                leftIcon={<Plus className="w-3.5 h-3.5" />}
                onClick={() => void handleAddRow()}
              >
                Add Row
              </Button>
            </div>

            {/* Spreadsheet Table */}
            {loadingRows ? (
              <div className="p-4 space-y-2">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            ) : filteredAndSortedRows.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  compact
                  title={rows.length === 0 ? 'No rows yet' : 'No matching rows'}
                  description={
                    rows.length === 0
                      ? 'Add your first row or import data from a CSV file.'
                      : 'Try clearing the search filter.'
                  }
                  action={
                    rows.length === 0 ? (
                      <Button
                        size="sm"
                        leftIcon={<Plus className="w-3.5 h-3.5" />}
                        onClick={() => void handleAddRow()}
                      >
                        Add Row
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-hairline bg-sidebar/50">
                      {activeCollection.columns.map((col) => {
                        const isSorted = sortColId === col.id;
                        return (
                          <th
                            key={col.id}
                            className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-muted whitespace-nowrap border-r border-hairline last:border-r-0"
                          >
                            <button
                              type="button"
                              onClick={() => toggleSort(col.id)}
                              className="inline-flex items-center gap-1 hover:text-ink transition-colors"
                            >
                              <span>{col.name}</span>
                              {isSorted ? (
                                sortDir === 'asc' ? (
                                  <ArrowUp className="w-3 h-3 text-accent" />
                                ) : (
                                  <ArrowDown className="w-3 h-3 text-accent" />
                                )
                              ) : (
                                <ArrowUpDown className="w-3 h-3 opacity-40" />
                              )}
                            </button>
                          </th>
                        );
                      })}
                      <th className="w-10 px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-muted" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {filteredAndSortedRows.map((row) => (
                      <tr
                        key={row.id}
                        className="group hover:bg-sidebar/35 transition-colors"
                      >
                        {activeCollection.columns.map((col) => {
                          const val = row.data[col.id];
                          const isEditing =
                            editingCell?.rowId === row.id &&
                            editingCell?.colId === col.id;

                          return (
                            <td
                              key={col.id}
                              className="px-3 py-2 text-xs text-ink align-middle border-r border-hairline/70 last:border-r-0 min-w-[110px]"
                            >
                              {col.type === 'checkbox' ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleUpdateCell(row, col.id, !Boolean(val))
                                  }
                                  className={cn(
                                    'w-4 h-4 rounded border inline-flex items-center justify-center transition-colors',
                                    val
                                      ? 'bg-accent border-accent text-accent-fg'
                                      : 'bg-surface border-hairline hover:border-muted',
                                  )}
                                  aria-label={`Toggle ${col.name}`}
                                >
                                  {Boolean(val) && <Check className="w-3 h-3" />}
                                </button>
                              ) : col.type === 'rating' ? (
                                <div className="inline-flex items-center gap-0.5">
                                  {[1, 2, 3, 4, 5].map((star) => {
                                    const numVal = Number(val) || 0;
                                    const filled = star <= numVal;
                                    return (
                                      <button
                                        key={star}
                                        type="button"
                                        onClick={() =>
                                          void handleUpdateCell(
                                            row,
                                            col.id,
                                            numVal === star ? 0 : star,
                                          )
                                        }
                                        className="p-0.5 text-muted hover:text-amber-500 transition-colors"
                                        aria-label={`Rate ${star} out of 5`}
                                      >
                                        <Star
                                          className={cn(
                                            'w-3.5 h-3.5',
                                            filled
                                              ? 'fill-amber-500 text-amber-500'
                                              : 'text-hairline',
                                          )}
                                        />
                                      </button>
                                    );
                                  })}
                                </div>
                              ) : col.type === 'select' ? (
                                <select
                                  value={String(val ?? '')}
                                  onChange={(e) =>
                                    void handleUpdateCell(row, col.id, e.target.value)
                                  }
                                  className="w-full bg-transparent text-xs text-ink rounded px-1.5 py-1 border border-transparent hover:border-hairline focus:border-accent focus:outline-none cursor-pointer"
                                >
                                  <option value="">—</option>
                                  {(col.options || []).map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                              ) : col.type === 'date' ? (
                                <input
                                  type="date"
                                  value={String(val ?? '')}
                                  onChange={(e) =>
                                    void handleUpdateCell(row, col.id, e.target.value)
                                  }
                                  className="bg-transparent text-xs text-ink tabular-nums rounded px-1 py-0.5 border border-transparent hover:border-hairline focus:border-accent focus:outline-none"
                                />
                              ) : isEditing ? (
                                <input
                                  autoFocus
                                  type={col.type === 'number' ? 'number' : 'text'}
                                  step={col.type === 'number' ? 'any' : undefined}
                                  value={editingCell.draftValue}
                                  onChange={(e) =>
                                    setEditingCell({
                                      rowId: row.id,
                                      colId: col.id,
                                      draftValue: e.target.value,
                                    })
                                  }
                                  onBlur={() => void commitInlineEdit(row, col)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void commitInlineEdit(row, col);
                                    } else if (e.key === 'Escape') {
                                      setEditingCell(null);
                                    }
                                  }}
                                  className="w-full h-7 px-2 rounded border border-accent bg-surface text-xs text-ink focus:outline-none"
                                />
                              ) : col.type === 'url' ? (
                                <div className="flex items-center justify-between gap-1.5 min-w-[140px]">
                                  {val ? (
                                    <a
                                      href={String(val)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-accent hover:underline truncate inline-flex items-center gap-1 max-w-[180px]"
                                    >
                                      <span className="truncate">
                                        {String(val).replace(/^https?:\/\//, '')}
                                      </span>
                                      <ExternalLink className="w-3 h-3 shrink-0" />
                                    </a>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditingCell({
                                          rowId: row.id,
                                          colId: col.id,
                                          draftValue: '',
                                        })
                                      }
                                      className="text-muted/60 hover:text-muted italic"
                                    >
                                      Add URL
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingCell({
                                        rowId: row.id,
                                        colId: col.id,
                                        draftValue: String(val ?? ''),
                                      })
                                    }
                                    className="opacity-0 group-hover:opacity-100 text-muted hover:text-ink p-0.5 rounded transition-opacity"
                                    aria-label={`Edit ${col.name}`}
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingCell({
                                      rowId: row.id,
                                      colId: col.id,
                                      draftValue:
                                        val === null || val === undefined
                                          ? ''
                                          : String(val),
                                    })
                                  }
                                  className={cn(
                                    'w-full text-left min-h-[24px] rounded px-1 py-0.5 hover:bg-sidebar/80 transition-colors',
                                    col.type === 'number' && 'tabular-nums font-mono',
                                    (val === null || val === undefined || val === '') &&
                                      'text-muted/50',
                                  )}
                                >
                                  {val === null || val === undefined || val === ''
                                    ? '—'
                                    : String(val)}
                                </button>
                              )}
                            </td>
                          );
                        })}
                        <td className="px-2 py-2 text-right">
                          <IconButton
                            label="Delete row"
                            size="sm"
                            variant="ghost"
                            className="opacity-0 group-hover:opacity-100 text-muted hover:text-red-600 dark:hover:text-red-400 transition-opacity"
                            onClick={() => void handleDeleteRow(row.id)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </IconButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Collection & Column Schema Builder Modal */}
      <Modal
        open={schemaModalOpen}
        onClose={() => setSchemaModalOpen(false)}
        size="lg"
        title={editingCollection ? 'Edit Collection Schema' : 'New Collection'}
        description="Define structured columns for your personal database table."
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSchemaModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              loading={savingSchema}
              type="submit"
              form="collection-schema-form"
            >
              {editingCollection ? 'Save Schema' : 'Create Collection'}
            </Button>
          </>
        }
      >
        <form
          id="collection-schema-form"
          onSubmit={(e) => void handleSaveCollectionSchema(e)}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Collection Title"
              value={colTitle}
              onChange={(e) => setColTitle(e.target.value)}
              placeholder="e.g., Book Tracker"
              required
            />
            <Input
              label="Description"
              value={colDescription}
              onChange={(e) => setColDescription(e.target.value)}
              placeholder="Optional summary…"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-ink">Columns</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                leftIcon={<Plus className="w-3 h-3" />}
                onClick={() =>
                  setDraftColumns((prev) => [
                    ...prev,
                    {
                      id: makeColumnId('col', prev.length),
                      name: '',
                      type: 'text',
                      optionsText: '',
                    },
                  ])
                }
              >
                Add Column
              </Button>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {draftColumns.map((col, idx) => (
                <div
                  key={col.id || idx}
                  className="rounded-lg border border-hairline bg-sidebar/35 p-2.5 space-y-2"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <div className="sm:col-span-6">
                      <Input
                        inputSize="sm"
                        value={col.name}
                        onChange={(e) =>
                          setDraftColumns((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, name: e.target.value } : item,
                            ),
                          )
                        }
                        placeholder={`Column ${idx + 1} name`}
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <Select
                        selectSize="sm"
                        value={col.type}
                        options={COLUMN_TYPE_OPTIONS}
                        onChange={(e) =>
                          setDraftColumns((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? {
                                    ...item,
                                    type: e.target.value as CollectionColumnType,
                                  }
                                : item,
                            ),
                          )
                        }
                      />
                    </div>
                    <div className="sm:col-span-2 flex justify-end">
                      <IconButton
                        label="Remove column"
                        size="sm"
                        variant="ghost"
                        disabled={draftColumns.length <= 1}
                        onClick={() =>
                          setDraftColumns((prev) =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                      >
                        <X className="w-3.5 h-3.5" />
                      </IconButton>
                    </div>
                  </div>

                  {col.type === 'select' && (
                    <Input
                      inputSize="sm"
                      value={col.optionsText}
                      onChange={(e) =>
                        setDraftColumns((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, optionsText: e.target.value }
                              : item,
                          ),
                        )
                      }
                      placeholder="Select options (comma-separated, e.g. Todo, Doing, Done)"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        </form>
      </Modal>

      {/* CSV Import Modal */}
      <Modal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        size="md"
        title={`Import CSV into "${activeCollection?.title ?? ''}"`}
        description={
          activeCollection
            ? `Matching columns: ${activeCollection.columns.map((c) => c.name).join(', ')}`
            : undefined
        }
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setImportModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              loading={importingCsv}
              type="submit"
              form="csv-import-form"
              disabled={!csvText.trim()}
            >
              Import Rows
            </Button>
          </>
        }
      >
        <form
          id="csv-import-form"
          onSubmit={(e) => void handleImportCsv(e)}
          className="space-y-3"
        >
          <div>
            <label className="block text-xs font-medium text-ink mb-1.5">
              Choose a .csv file or paste CSV below
            </label>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void file.text().then((content) => setCsvText(content));
              }}
              className="block w-full text-xs text-muted file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-hairline file:text-xs file:font-medium file:bg-sidebar file:text-ink hover:file:bg-hairline/50"
            />
          </div>
          <Textarea
            label="CSV Content"
            rows={7}
            className="font-mono text-xs"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={
              activeCollection
                ? `${activeCollection.columns.map((c) => c.name).join(',')}\n...`
                : 'col1,col2\nval1,val2'
            }
          />
        </form>
      </Modal>

      {/* Confirm Delete Collection */}
      <ConfirmDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirm={handleDeleteCollection}
        loading={deletingCollection}
        title="Delete collection?"
        description={`"${activeCollection?.title ?? ''}" and all of its rows will be permanently deleted.`}
        confirmLabel="Delete Collection"
      />
    </div>
  );
};
