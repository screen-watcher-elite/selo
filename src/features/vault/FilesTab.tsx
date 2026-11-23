import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  File as FileIcon,
  FileArchive,
  FileCode2,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  List as ListIcon,
  Pencil,
  Search,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type { Project, VaultFile } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { cn, formatBytes, formatShortDate, parseTags } from '../../lib/utils';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Input,
  MarkdownRenderer,
  Modal,
  Select,
  Skeleton,
  Textarea,
} from '../../components/ui';

type FileKind = 'image' | 'pdf' | 'markdown' | 'json' | 'text' | 'archive' | 'other';

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'json',
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'css',
  'scss',
  'html',
  'xml',
  'svg',
  'sql',
  'py',
  'sh',
  'bash',
  'zsh',
  'yml',
  'yaml',
  'toml',
  'ini',
  'csv',
  'log',
  'env',
  'rs',
  'go',
]);

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx === -1) return '';
  return filename.slice(idx + 1).toLowerCase();
}

function detectFileKind(file: VaultFile): FileKind {
  const mime = (file.mimeType || '').toLowerCase();
  const ext = getExtension(file.originalName);

  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico'].includes(ext)) {
    return 'image';
  }
  if (mime === 'application/pdf' || ext === 'pdf') {
    return 'pdf';
  }
  if (mime === 'text/markdown' || ext === 'md' || ext === 'markdown') {
    return 'markdown';
  }
  if (mime === 'application/json' || ext === 'json') {
    return 'json';
  }
  if (
    mime.startsWith('text/') ||
    mime.includes('javascript') ||
    mime.includes('typescript') ||
    mime.includes('xml') ||
    TEXT_EXTENSIONS.has(ext)
  ) {
    return 'text';
  }
  if (
    mime.includes('zip') ||
    mime.includes('tar') ||
    mime.includes('gzip') ||
    ['zip', 'tar', 'gz', 'tgz', '7z', 'rar'].includes(ext)
  ) {
    return 'archive';
  }
  return 'other';
}

function renderKindIcon(kind: FileKind, className = 'w-5 h-5') {
  switch (kind) {
    case 'image':
      return <ImageIcon className={className} />;
    case 'pdf':
    case 'markdown':
      return <FileText className={className} />;
    case 'json':
    case 'text':
      return <FileCode2 className={className} />;
    case 'archive':
      return <FileArchive className={className} />;
    default:
      return <FileIcon className={className} />;
  }
}

const DEFAULT_CATEGORIES = ['Documents', 'Images', 'References', 'Code', 'Archives'];

export const FilesTab: React.FC = () => {
  const { toast, refreshKey, triggerRefresh, navigate } = useApp();

  const [files, setFiles] = useState<VaultFile[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('__all__');
  const [projectFilter, setProjectFilter] = useState('__all__');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Upload dropzone state & defaults
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadCategory, setUploadCategory] = useState('Documents');
  const [uploadProjectId, setUploadProjectId] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Preview Modal
  const [previewFile, setPreviewFile] = useState<VaultFile | null>(null);
  const [previewText, setPreviewText] = useState<string>('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [markdownRawMode, setMarkdownRawMode] = useState(false);
  const [copiedPreview, setCopiedPreview] = useState(false);

  // Metadata Edit Modal
  const [editFile, setEditFile] = useState<VaultFile | null>(null);
  const [editCategory, setEditCategory] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editProjectId, setEditProjectId] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<VaultFile | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [filesRes, projRes] = await Promise.all([
        api.get<VaultFile[]>('/api/files'),
        api.get<Project[]>('/api/projects').catch(() => [] as Project[]),
      ]);
      setFiles(filesRes);
      setProjects(projRes);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to load files', 'error');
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
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const f of files) {
      if (f.category) set.add(f.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [files]);

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return files.filter((f) => {
      if (categoryFilter !== '__all__' && f.category !== categoryFilter) {
        return false;
      }
      if (projectFilter !== '__all__' && (f.projectId || '') !== projectFilter) {
        return false;
      }
      if (!q) return true;
      return (
        f.originalName.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        f.mimeType.toLowerCase().includes(q) ||
        f.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [categoryFilter, files, projectFilter, searchQuery]);

  const handleUploadFiles = async (fileList: FileList | File[]) => {
    const selected = Array.from(fileList);
    if (selected.length === 0) return;

    setUploading(true);
    let uploadedCount = 0;
    try {
      for (const file of selected) {
        const formData = new FormData();
        formData.append('file', file);
        const inferredCat =
          uploadCategory.trim() ||
          (file.type.startsWith('image/') ? 'Images' : 'Documents');
        formData.append('category', inferredCat);
        if (uploadProjectId) {
          formData.append('projectId', uploadProjectId);
        }
        const created = await api.upload<VaultFile>('/api/files/upload', formData);
        setFiles((prev) => [created, ...prev]);
        uploadedCount++;
      }
      triggerRefresh();
      toast(
        uploadedCount === 1
          ? `Uploaded "${selected[0].name}"`
          : `Uploaded ${uploadedCount} files`,
        'success',
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'File upload failed', 'error');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const openPreview = async (file: VaultFile) => {
    setPreviewFile(file);
    setPreviewText('');
    setPreviewError(null);
    setMarkdownRawMode(false);
    setCopiedPreview(false);

    const kind = detectFileKind(file);
    if (kind === 'text' || kind === 'markdown' || kind === 'json') {
      setPreviewLoading(true);
      try {
        const res = await fetch(`/api/files/${file.id}/content`);
        if (!res.ok) throw new Error('Unable to load file content');
        const text = await res.text();
        if (kind === 'json') {
          try {
            setPreviewText(JSON.stringify(JSON.parse(text), null, 2));
          } catch {
            setPreviewText(text);
          }
        } else {
          setPreviewText(text);
        }
      } catch (err) {
        setPreviewError(
          err instanceof Error ? err.message : 'Failed to load file preview',
        );
      } finally {
        setPreviewLoading(false);
      }
    }
  };

  const openEditModal = (file: VaultFile) => {
    setEditFile(file);
    setEditCategory(file.category || 'Documents');
    setEditDescription(file.description || '');
    setEditTags((file.tags || []).join(', '));
    setEditProjectId(file.projectId || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editFile) return;
    setSavingEdit(true);
    try {
      const updated = await api.patch<VaultFile>(`/api/files/${editFile.id}`, {
        category: editCategory.trim() || 'Documents',
        description: editDescription.trim(),
        tags: parseTags(editTags),
        projectId: editProjectId || null,
      });
      setFiles((prev) =>
        prev.map((f) => (f.id === updated.id ? updated : f)),
      );
      if (previewFile?.id === updated.id) {
        setPreviewFile(updated);
      }
      setEditFile(null);
      triggerRefresh();
      toast('File details updated', 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to update file metadata',
        'error',
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/files/${deleteTarget.id}`);
      setFiles((prev) => prev.filter((f) => f.id !== deleteTarget.id));
      if (previewFile?.id === deleteTarget.id) setPreviewFile(null);
      setDeleteTarget(null);
      triggerRefresh();
      toast('File deleted', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to delete file', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleDownload = (file: VaultFile) => {
    const a = document.createElement('a');
    a.href = `/api/files/${file.id}/download`;
    a.download = file.originalName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const previewKind = previewFile ? detectFileKind(previewFile) : 'other';

  return (
    <div className="space-y-4">
      {/* Drag & Drop Upload Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (e.dataTransfer.files?.length) {
            void handleUploadFiles(e.dataTransfer.files);
          }
        }}
        className={cn(
          'rounded-xl border-2 border-dashed transition-colors p-5 bg-surface shadow-subtle',
          isDragging
            ? 'border-accent bg-accent-soft/40'
            : 'border-hairline hover:border-muted/50',
        )}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-sidebar border border-hairline flex items-center justify-center text-accent shrink-0">
              <UploadCloud className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-ink">
                Drop files here or choose from disk
              </h3>
              <p className="text-xs text-muted mt-0.5">
                Stored locally on disk in your vault (up to 50 MB per file). Preview images, PDFs, Markdown, and code inline.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="w-36">
              <Select
                selectSize="sm"
                aria-label="Upload category"
                value={uploadCategory}
                onChange={(e) => setUploadCategory(e.target.value)}
                options={categories.map((c) => ({ value: c, label: c }))}
              />
            </div>
            <div className="w-40">
              <Select
                selectSize="sm"
                aria-label="Upload project"
                value={uploadProjectId}
                onChange={(e) => setUploadProjectId(e.target.value)}
                options={[
                  { value: '', label: 'No project link' },
                  ...projects.map((p) => ({ value: p.id, label: p.title })),
                ]}
              />
            </div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void handleUploadFiles(e.target.files);
                }
              }}
            />
            <Button
              size="sm"
              loading={uploading}
              leftIcon={<UploadCloud className="w-3.5 h-3.5" />}
              onClick={() => fileInputRef.current?.click()}
            >
              Upload Files
            </Button>
          </div>
        </div>
      </div>

      {/* Filters & Grid/List Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface p-3 shadow-subtle">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="w-56">
            <Input
              inputSize="sm"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search files…"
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

          <div className="w-36">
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

          <div className="w-40">
            <Select
              selectSize="sm"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              options={[
                { value: '__all__', label: 'All projects' },
                ...projects.map((p) => ({ value: p.id, label: p.title })),
              ]}
            />
          </div>
        </div>

        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-sidebar border border-hairline">
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            className={cn(
              'h-7 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 transition-colors',
              viewMode === 'grid'
                ? 'bg-surface text-ink shadow-subtle'
                : 'text-muted hover:text-ink',
            )}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            Grid
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={cn(
              'h-7 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 transition-colors',
              viewMode === 'list'
                ? 'bg-surface text-ink shadow-subtle'
                : 'text-muted hover:text-ink',
            )}
          >
            <ListIcon className="w-3.5 h-3.5" />
            List
          </button>
        </div>
      </div>

      {/* File Vault Grid / List */}
      {loading && files.length === 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <Skeleton className="h-44 rounded-xl" />
          <Skeleton className="h-44 rounded-xl" />
          <Skeleton className="h-44 rounded-xl" />
        </div>
      ) : filteredFiles.length === 0 ? (
        <EmptyState
          icon={<FileIcon className="w-5 h-5" />}
          title={files.length === 0 ? 'File Vault is empty' : 'No matching files'}
          description={
            files.length === 0
              ? 'Drag and drop PDFs, images, markdown documents, or archives above to keep them organized locally.'
              : 'Try clearing your search or category filter.'
          }
        />
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredFiles.map((file) => {
            const kind = detectFileKind(file);
            const proj = file.projectId ? projectMap.get(file.projectId) : undefined;
            return (
              <Card
                key={file.id}
                padding="none"
                hover
                className="flex flex-col overflow-hidden"
              >
                {/* Thumbnail or Icon Preview */}
                <button
                  type="button"
                  onClick={() => void openPreview(file)}
                  className="h-32 w-full bg-sidebar/60 border-b border-hairline flex items-center justify-center overflow-hidden group relative"
                >
                  {kind === 'image' ? (
                    <img
                      src={`/api/files/${file.id}/content`}
                      alt={file.originalName}
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1.5 text-muted group-hover:text-ink transition-colors">
                      {renderKindIcon(kind, 'w-7 h-7')}
                      <span className="text-[10px] font-mono uppercase tracking-wider">
                        {getExtension(file.originalName) || kind}
                      </span>
                    </div>
                  )}
                  <span className="absolute right-2 top-2 opacity-0 group-hover:opacity-100 transition-opacity rounded-md bg-surface/90 border border-hairline px-2 py-1 text-[11px] font-medium text-ink shadow-subtle inline-flex items-center gap-1">
                    <Eye className="w-3 h-3" />
                    Preview
                  </span>
                </button>

                <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <div
                      className="text-sm font-medium text-ink truncate"
                      title={file.originalName}
                    >
                      {file.originalName}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-muted mt-0.5 tabular-nums">
                      <span>{formatBytes(file.sizeBytes)}</span>
                      <span>·</span>
                      <span>{formatShortDate(file.createdAt)}</span>
                    </div>
                    {file.description && (
                      <p className="text-xs text-muted mt-1.5 line-clamp-2">
                        {file.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-hairline/70">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <Badge variant="default">{file.category || 'Documents'}</Badge>
                      {proj && (
                        <button
                          type="button"
                          onClick={() =>
                            navigate('projects', { projectId: proj.id })
                          }
                        >
                          <Badge variant="outline" dotColor={proj.color}>
                            {proj.title}
                          </Badge>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <IconButton
                        label="Preview file"
                        size="sm"
                        variant="ghost"
                        onClick={() => void openPreview(file)}
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </IconButton>
                      <IconButton
                        label="Download file"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDownload(file)}
                      >
                        <Download className="w-3.5 h-3.5" />
                      </IconButton>
                      <IconButton
                        label="Edit details"
                        size="sm"
                        variant="ghost"
                        onClick={() => openEditModal(file)}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </IconButton>
                      <IconButton
                        label="Delete file"
                        size="sm"
                        variant="ghost"
                        className="text-muted hover:text-red-600 dark:hover:text-red-400"
                        onClick={() => setDeleteTarget(file)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </IconButton>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-hairline bg-surface shadow-subtle overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-hairline bg-sidebar/50 text-[11px] font-semibold uppercase tracking-wider text-muted">
                <th className="px-4 py-2.5">Name</th>
                <th className="px-3 py-2.5">Category</th>
                <th className="px-3 py-2.5">Project</th>
                <th className="px-3 py-2.5">Size</th>
                <th className="px-3 py-2.5">Uploaded</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline text-xs">
              {filteredFiles.map((file) => {
                const kind = detectFileKind(file);
                const proj = file.projectId ? projectMap.get(file.projectId) : undefined;
                return (
                  <tr
                    key={file.id}
                    className="hover:bg-sidebar/35 transition-colors"
                  >
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => void openPreview(file)}
                        className="inline-flex items-center gap-2 font-medium text-ink hover:text-accent text-left"
                      >
                        <span className="text-muted shrink-0">
                          {renderKindIcon(kind, 'w-4 h-4')}
                        </span>
                        <span className="truncate max-w-[260px]">
                          {file.originalName}
                        </span>
                      </button>
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge variant="default">{file.category || 'Documents'}</Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      {proj ? (
                        <Badge variant="outline" dotColor={proj.color}>
                          {proj.title}
                        </Badge>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-muted">
                      {formatBytes(file.sizeBytes)}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-muted">
                      {formatShortDate(file.createdAt)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <IconButton
                          label="Preview"
                          size="sm"
                          variant="ghost"
                          onClick={() => void openPreview(file)}
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </IconButton>
                        <IconButton
                          label="Download"
                          size="sm"
                          variant="ghost"
                          onClick={() => handleDownload(file)}
                        >
                          <Download className="w-3.5 h-3.5" />
                        </IconButton>
                        <IconButton
                          label="Edit"
                          size="sm"
                          variant="ghost"
                          onClick={() => openEditModal(file)}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </IconButton>
                        <IconButton
                          label="Delete"
                          size="sm"
                          variant="ghost"
                          className="text-muted hover:text-red-600 dark:hover:text-red-400"
                          onClick={() => setDeleteTarget(file)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </IconButton>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* In-App Preview Modal */}
      <Modal
        open={previewFile !== null}
        onClose={() => setPreviewFile(null)}
        size="xl"
        title={previewFile?.originalName}
        description={
          previewFile
            ? `${formatBytes(previewFile.sizeBytes)} · ${previewFile.mimeType} · ${previewFile.category}`
            : undefined
        }
        footer={
          previewFile && (
            <>
              {(previewKind === 'text' ||
                previewKind === 'markdown' ||
                previewKind === 'json') &&
                previewText && (
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={
                      copiedPreview ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )
                    }
                    onClick={() => {
                      void navigator.clipboard.writeText(previewText);
                      setCopiedPreview(true);
                      toast('Content copied', 'success');
                      setTimeout(() => setCopiedPreview(false), 1800);
                    }}
                  >
                    {copiedPreview ? 'Copied' : 'Copy Text'}
                  </Button>
                )}
              {previewKind === 'markdown' && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setMarkdownRawMode((v) => !v)}
                >
                  {markdownRawMode ? 'Rendered' : 'Raw Markdown'}
                </Button>
              )}
              <Button
                size="sm"
                variant="primary"
                leftIcon={<Download className="w-3.5 h-3.5" />}
                onClick={() => handleDownload(previewFile)}
              >
                Download
              </Button>
            </>
          )
        }
      >
        {previewFile && (
          <div className="space-y-3">
            {previewKind === 'image' && (
              <div className="rounded-xl border border-hairline bg-sidebar/50 p-3 flex items-center justify-center">
                <img
                  src={`/api/files/${previewFile.id}/content`}
                  alt={previewFile.originalName}
                  className="max-h-[65vh] max-w-full rounded-lg object-contain"
                />
              </div>
            )}

            {previewKind === 'pdf' && (
              <iframe
                src={`/api/files/${previewFile.id}/content`}
                title={previewFile.originalName}
                className="w-full h-[65vh] rounded-xl border border-hairline bg-white"
              />
            )}

            {(previewKind === 'text' ||
              previewKind === 'markdown' ||
              previewKind === 'json') && (
              <>
                {previewLoading ? (
                  <Skeleton className="h-64 w-full" />
                ) : previewError ? (
                  <div className="rounded-lg border border-red-300 bg-red-50/50 p-4 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300 dark:border-red-800/40">
                    {previewError}
                  </div>
                ) : previewKind === 'markdown' && !markdownRawMode ? (
                  <div className="rounded-xl border border-hairline bg-canvas p-5 max-h-[65vh] overflow-y-auto">
                    <MarkdownRenderer content={previewText} editorial />
                  </div>
                ) : (
                  <pre className="rounded-xl border border-hairline bg-sidebar/60 p-4 font-mono text-xs leading-relaxed text-ink overflow-auto max-h-[65vh] whitespace-pre-wrap break-words">
                    <code>{previewText}</code>
                  </pre>
                )}
              </>
            )}

            {(previewKind === 'archive' || previewKind === 'other') && (
              <div className="rounded-xl border border-hairline bg-sidebar/40 p-8 text-center space-y-3">
                <div className="w-12 h-12 mx-auto rounded-xl bg-surface border border-hairline flex items-center justify-center text-muted">
                  {renderKindIcon(previewKind, 'w-6 h-6')}
                </div>
                <div>
                  <p className="text-sm font-medium text-ink">
                    Inline preview unavailable for this file type
                  </p>
                  <p className="text-xs text-muted mt-1">
                    {previewFile.mimeType} · {formatBytes(previewFile.sizeBytes)}
                  </p>
                </div>
                <Button
                  size="sm"
                  leftIcon={<Download className="w-3.5 h-3.5" />}
                  onClick={() => handleDownload(previewFile)}
                >
                  Download to Open
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Edit File Metadata Modal */}
      <Modal
        open={editFile !== null}
        onClose={() => setEditFile(null)}
        title="Edit File Details"
        description={editFile?.originalName}
        size="md"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setEditFile(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={savingEdit}
              type="submit"
              form="file-edit-form"
            >
              Save Details
            </Button>
          </>
        }
      >
        <form
          id="file-edit-form"
          onSubmit={(e) => void handleSaveEdit(e)}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Category"
              list="file-category-suggestions"
              value={editCategory}
              onChange={(e) => setEditCategory(e.target.value)}
            />
            <datalist id="file-category-suggestions">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>

            <Select
              label="Linked Project"
              value={editProjectId}
              onChange={(e) => setEditProjectId(e.target.value)}
              options={[
                { value: '', label: 'None' },
                ...projects.map((p) => ({ value: p.id, label: p.title })),
              ]}
            />
          </div>
          <Textarea
            label="Description"
            rows={2}
            value={editDescription}
            onChange={(e) => setEditDescription(e.target.value)}
            placeholder="Optional description or context…"
          />
          <Input
            label="Tags (comma-separated)"
            value={editTags}
            onChange={(e) => setEditTags(e.target.value)}
            placeholder="reference, architecture"
          />
        </form>
      </Modal>

      {/* Delete File Confirmation */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete file?"
        description={`"${deleteTarget?.originalName ?? ''}" will be permanently removed from disk and the File Vault.`}
        confirmLabel="Delete File"
      />
    </div>
  );
};
