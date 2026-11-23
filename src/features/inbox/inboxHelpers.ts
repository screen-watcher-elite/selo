import type {
  InboxItem,
  InboxProcessedType,
  NavView,
} from '../../../shared/types';
import { api } from '../../lib/api';

export type PromoteTarget = 'task' | 'note' | 'bookmark' | 'diary';

export interface PromotePayload {
  target: PromoteTarget;
  title?: string;
  url?: string;
  projectId?: string | null;
  dueDate?: string | null;
}

export interface PromoteResponse {
  item: InboxItem;
  createdId: string;
  target: PromoteTarget;
}

export const PROCESSED_TYPE_META: Record<
  InboxProcessedType,
  {
    label: string;
    variant: 'accent' | 'success' | 'warning' | 'muted' | 'default';
    navView?: NavView;
  }
> = {
  task: { label: 'Task', variant: 'accent', navView: 'tasks' },
  note: { label: 'Note', variant: 'success', navView: 'knowledge' },
  bookmark: { label: 'Bookmark', variant: 'default', navView: 'vault' },
  diary: { label: 'Diary', variant: 'warning', navView: 'diary' },
  archived: { label: 'Archived', variant: 'muted' },
};

export function extractUrlFromText(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s)]+/i);
  return match ? match[0] : null;
}

export function normalizeInboxResponse(
  raw: InboxItem[] | { items?: InboxItem[] } | unknown,
): InboxItem[] {
  if (Array.isArray(raw)) return raw as InboxItem[];
  if (
    raw &&
    typeof raw === 'object' &&
    'items' in raw &&
    Array.isArray((raw as { items?: unknown }).items)
  ) {
    return (raw as { items: InboxItem[] }).items;
  }
  return [];
}

export async function promoteInboxItem(
  id: string,
  payload: PromotePayload,
): Promise<PromoteResponse> {
  return api.post<PromoteResponse>(`/api/inbox/${id}/promote`, payload);
}

export async function archiveInboxItem(id: string): Promise<InboxItem> {
  return api.patch<InboxItem>(`/api/inbox/${id}`, {
    processed: true,
    processedType: 'archived',
  });
}
