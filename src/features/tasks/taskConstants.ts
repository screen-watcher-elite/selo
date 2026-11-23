import type {
  EisenhowerQuadrant,
  TaskPriority,
  TaskRecurrence,
  TaskStatus,
} from '../../../shared/types';

export const TASK_STATUSES: Array<{
  id: TaskStatus;
  label: string;
  badgeVariant: 'muted' | 'default' | 'accent' | 'warning' | 'success';
  dotClass: string;
}> = [
  {
    id: 'backlog',
    label: 'Backlog',
    badgeVariant: 'muted',
    dotClass: 'bg-muted/50',
  },
  {
    id: 'todo',
    label: 'To Do',
    badgeVariant: 'default',
    dotClass: 'bg-ink/60',
  },
  {
    id: 'in_progress',
    label: 'In Progress',
    badgeVariant: 'accent',
    dotClass: 'bg-accent',
  },
  {
    id: 'review',
    label: 'Review',
    badgeVariant: 'warning',
    dotClass: 'bg-amber-500',
  },
  {
    id: 'done',
    label: 'Done',
    badgeVariant: 'success',
    dotClass: 'bg-emerald-500',
  },
];

export const TASK_PRIORITIES: Array<{
  id: TaskPriority;
  label: string;
  dotClass: string;
  badgeVariant: 'danger' | 'warning' | 'accent' | 'muted';
}> = [
  {
    id: 'urgent',
    label: 'Urgent',
    dotClass: 'bg-red-500',
    badgeVariant: 'danger',
  },
  {
    id: 'high',
    label: 'High',
    dotClass: 'bg-amber-500',
    badgeVariant: 'warning',
  },
  {
    id: 'medium',
    label: 'Medium',
    dotClass: 'bg-sky-500',
    badgeVariant: 'accent',
  },
  {
    id: 'low',
    label: 'Low',
    dotClass: 'bg-muted/60',
    badgeVariant: 'muted',
  },
];

export const EISENHOWER_QUADRANTS: Array<{
  id: EisenhowerQuadrant;
  title: string;
  subtitle: string;
  accentClass: string;
}> = [
  {
    id: 'do',
    title: 'Do First',
    subtitle: 'Urgent & Important',
    accentClass: 'border-l-red-500/70',
  },
  {
    id: 'schedule',
    title: 'Schedule',
    subtitle: 'Important, Not Urgent',
    accentClass: 'border-l-emerald-600/70',
  },
  {
    id: 'delegate',
    title: 'Delegate',
    subtitle: 'Urgent, Less Important',
    accentClass: 'border-l-amber-500/70',
  },
  {
    id: 'eliminate',
    title: 'Eliminate',
    subtitle: 'Low Urgency & Impact',
    accentClass: 'border-l-muted/50',
  },
];

export const RECURRENCE_OPTIONS: Array<{
  value: TaskRecurrence;
  label: string;
}> = [
  { value: 'none', label: 'No recurrence' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];

export function getStatusMeta(status: TaskStatus) {
  return TASK_STATUSES.find((s) => s.id === status) || TASK_STATUSES[1];
}

export function getPriorityMeta(priority: TaskPriority) {
  return TASK_PRIORITIES.find((p) => p.id === priority) || TASK_PRIORITIES[2];
}
