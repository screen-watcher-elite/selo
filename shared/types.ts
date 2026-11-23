/**
 * Single source of truth for all frontend & backend domain models and API wire shapes.
 * All JSON payloads use camelCase properties; boolean flags are booleans in JSON
 * (stored as 0/1 integers in SQLite) and date strings use ISO 8601 (`YYYY-MM-DD` for dates,
 * full ISO timestamps for createdAt/updatedAt).
 */

// ---------------------------------------------------------------------------
// Navigation, Theme & Settings
// ---------------------------------------------------------------------------

export type NavView =
  | 'today'
  | 'inbox'
  | 'projects'
  | 'tasks'
  | 'calendar'
  | 'diary'
  | 'knowledge'
  | 'vault'
  | 'habits'
  | 'focus'
  | 'analytics'
  | 'settings';

export type ThemeMode = 'light' | 'dark' | 'system';

export type AccentColor = 'ink' | 'sage' | 'terracotta' | 'cobalt' | 'amber';

export type DensityMode = 'comfortable' | 'compact';

export interface StorageStats {
  dbSizeBytes: number;
  uploadsSizeBytes: number;
  counts: {
    projects: number;
    milestones: number;
    tasks: number;
    diaryEntries: number;
    notes: number;
    collections: number;
    collectionRows: number;
    bookmarks: number;
    snippets: number;
    files: number;
    habits: number;
    goals: number;
    focusSessions: number;
    calendarEvents: number;
    inboxItems: number;
  };
}

export interface AppSettings {
  userName: string;
  theme: ThemeMode;
  accent: AccentColor;
  density: DensityMode;
  pomodoroMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  dailyIntention: string;
  dailyIntentionDate: string; // YYYY-MM-DD
  pinEnabled: boolean;
  diaryLocked: boolean;
  sidebarCollapsed: boolean;
  storageStats?: StorageStats;
}

// ---------------------------------------------------------------------------
// Projects & Milestones
// ---------------------------------------------------------------------------

export type ProjectStatus = 'active' | 'on_hold' | 'completed' | 'archived';

export interface Project {
  id: string;
  title: string;
  description: string;
  status: ProjectStatus;
  color: string;
  icon: string;
  area: string;
  targetDate: string | null;
  progress: number; // 0..100
  isPinned: boolean;
  position: number;
  createdAt: string;
  updatedAt: string;
  taskCount?: number;
  completedTaskCount?: number;
  milestoneCount?: number;
  completedMilestoneCount?: number;
}

export interface Milestone {
  id: string;
  projectId: string;
  title: string;
  description: string;
  dueDate: string | null;
  completed: boolean;
  completedAt: string | null;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDetail {
  project: Project;
  milestones: Milestone[];
  tasks: Task[];
  notes: Note[];
  bookmarks: Bookmark[];
  files: VaultFile[];
  stats: {
    totalTasks: number;
    completedTasks: number;
    totalMilestones: number;
    completedMilestones: number;
    focusMinutes: number;
    completionRate: number;
  };
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export type TaskStatus = 'backlog' | 'todo' | 'in_progress' | 'review' | 'done';

export type TaskPriority = 'urgent' | 'high' | 'medium' | 'low';

export type EisenhowerQuadrant = 'do' | 'schedule' | 'delegate' | 'eliminate';

export type TaskRecurrence = 'none' | 'daily' | 'weekly' | 'monthly';

export interface Task {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  quadrant: EisenhowerQuadrant;
  projectId: string | null;
  milestoneId: string | null;
  parentTaskId: string | null;
  dueDate: string | null;
  scheduledStart: string | null;
  estimatedMinutes: number | null;
  actualMinutes: number;
  recurrence: TaskRecurrence;
  tags: string[];
  position: number;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  subtasks?: Task[];
  projectTitle?: string;
  projectColor?: string;
}

// ---------------------------------------------------------------------------
// Diary & Journal
// ---------------------------------------------------------------------------

export type DiaryMood = 'great' | 'good' | 'okay' | 'low' | 'rough';

export interface DiaryEntry {
  id: string;
  entryDate: string; // YYYY-MM-DD
  title: string;
  content: string;
  mood: DiaryMood;
  energy: number; // 1..5
  weather: string;
  gratitude: string[];
  highlights: string[];
  tags: string[];
  wordCount: number;
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DiaryActivity {
  date: string;
  completedTasks: number;
  focusMinutes: number;
  completedHabits: number;
  taskItems?: Array<{ id: string; title: string; projectTitle?: string | null }>;
  habitItems?: Array<{ id: string; title: string; color: string }>;
  focusItems?: Array<{ id: string; label: string; durationMinutes: number; mode: FocusMode }>;
}

export interface DiaryHeatmapDay {
  date: string;
  mood: DiaryMood | null;
  energy: number | null;
  wordCount: number;
}

// ---------------------------------------------------------------------------
// Knowledge Base & Wiki Graph
// ---------------------------------------------------------------------------

export interface NoteBacklink {
  id: string;
  title: string;
  folder: string;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  folder: string;
  projectId: string | null;
  tags: string[];
  isPinned: boolean;
  isTemplate: boolean;
  createdAt: string;
  updatedAt: string;
  backlinks?: NoteBacklink[];
  projectTitle?: string;
  projectColor?: string;
}

export interface NoteGraphData {
  nodes: Array<{
    id: string;
    label: string;
    type: 'note' | 'project';
    folder?: string;
    color?: string;
    linkCount: number;
  }>;
  edges: Array<{
    source: string;
    target: string;
    type: 'wikilink' | 'project';
  }>;
}

// ---------------------------------------------------------------------------
// Data Vault (Collections, Bookmarks, Snippets, Files)
// ---------------------------------------------------------------------------

export type CollectionColumnType =
  | 'text'
  | 'number'
  | 'date'
  | 'select'
  | 'checkbox'
  | 'url'
  | 'rating';

export interface CollectionColumn {
  id: string;
  name: string;
  type: CollectionColumnType;
  options?: string[];
}

export interface Collection {
  id: string;
  title: string;
  description: string;
  icon: string;
  columns: CollectionColumn[];
  rowCount?: number;
  createdAt: string;
  updatedAt: string;
}

export type CollectionCellValue = string | number | boolean | null;

export interface CollectionRow {
  id: string;
  collectionId: string;
  data: Record<string, CollectionCellValue>;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface Bookmark {
  id: string;
  title: string;
  url: string;
  description: string;
  category: string;
  tags: string[];
  projectId: string | null;
  isPinned: boolean;
  isRead: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Snippet {
  id: string;
  title: string;
  language: string;
  code: string;
  description: string;
  tags: string[];
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VaultFile {
  id: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  sizeBytes: number;
  category: string;
  description: string;
  tags: string[];
  projectId: string | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Habits & Goals
// ---------------------------------------------------------------------------

export type HabitFrequency = 'daily' | 'weekdays' | 'weekly';

export interface Habit {
  id: string;
  title: string;
  description: string;
  frequency: HabitFrequency;
  targetPerDay: number;
  unit: string;
  color: string;
  icon: string;
  isArchived: boolean;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface HabitLog {
  id: string;
  habitId: string;
  logDate: string; // YYYY-MM-DD
  count: number;
  note: string;
  createdAt: string;
}

export interface HabitWithStats extends Habit {
  todayCount: number;
  currentStreak: number;
  longestStreak: number;
  completionRate: number;
  logs: HabitLog[];
}

export interface KeyResult {
  id: string;
  title: string;
  current: number;
  target: number;
  unit: string;
}

export type GoalStatus = 'active' | 'completed' | 'archived';

export interface Goal {
  id: string;
  title: string;
  description: string;
  timeframe: string;
  progress: number;
  status: GoalStatus;
  projectId: string | null;
  keyResults: KeyResult[];
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Focus, Calendar & Inbox
// ---------------------------------------------------------------------------

export type FocusMode = 'pomodoro' | 'deep_work' | 'stopwatch';

export interface FocusSession {
  id: string;
  mode: FocusMode;
  label: string;
  taskId: string | null;
  projectId: string | null;
  startedAt: string;
  endedAt: string;
  durationMinutes: number;
  completed: boolean;
  notes: string;
  createdAt: string;
  taskTitle?: string;
  projectTitle?: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  description: string;
  eventDate: string; // YYYY-MM-DD
  startTime: string | null; // HH:mm
  endTime: string | null; // HH:mm
  allDay: boolean;
  color: string;
  category: string;
  projectId: string | null;
  taskId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UnifiedCalendarData {
  events: CalendarEvent[];
  tasks: Task[];
  milestones: Array<Milestone & { projectTitle?: string; projectColor?: string }>;
  diaryEntries: Array<{
    id: string;
    entryDate: string;
    title: string;
    mood: DiaryMood;
    energy: number;
  }>;
}

export type InboxProcessedType = 'task' | 'note' | 'bookmark' | 'diary' | 'archived';

export interface InboxItem {
  id: string;
  content: string;
  source: string;
  processed: boolean;
  processedType: InboxProcessedType | null;
  processedId: string | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Search, Dashboard, Analytics & Weekly Review
// ---------------------------------------------------------------------------

export type SearchEntityType =
  | 'project'
  | 'task'
  | 'diary'
  | 'note'
  | 'collection'
  | 'bookmark'
  | 'snippet'
  | 'file'
  | 'habit'
  | 'goal'
  | 'event'
  | 'inbox';

export interface SearchResult {
  entityType: SearchEntityType;
  entityId: string;
  title: string;
  snippet: string;
  tags: string[];
  subtitle?: string;
  updatedAt?: string;
  rank?: number;
}

export interface DashboardData {
  today: string;
  greetingName: string;
  dailyIntention: string;
  dailyIntentionDate: string;
  todayTasks: Task[];
  overdueTasks: Task[];
  activeProjects: Project[];
  todayHabits: HabitWithStats[];
  todayDiary: DiaryEntry | null;
  todayEvents: CalendarEvent[];
  inboxCount: number;
  focusTodayMinutes: number;
  focusSessionsToday: number;
  recentNotes: Note[];
  upcomingMilestones: Array<Milestone & { projectTitle?: string; projectColor?: string }>;
}

export interface AnalyticsOverview {
  rangeDays: number;
  tasksCompleted: number;
  tasksTotal: number;
  taskCompletionByDay: Array<{ date: string; completed: number; created: number }>;
  focusMinutesTotal: number;
  focusByDay: Array<{ date: string; minutes: number; sessions: number }>;
  habitCompletionRate: number;
  habitConsistencyByDay: Array<{ date: string; completed: number; total: number }>;
  diaryEntriesCount: number;
  averageMood: number | null;
  averageEnergy: number | null;
  moodTrend: Array<{ date: string; mood: DiaryMood; energy: number }>;
  projectBreakdown: Array<{
    id: string;
    title: string;
    color: string;
    completedTasks: number;
    totalTasks: number;
    focusMinutes: number;
  }>;
}

export interface WeeklyReviewData {
  weekStart: string;
  weekEnd: string;
  completedTasks: Task[];
  openHighPriorityTasks: Task[];
  focusMinutes: number;
  focusSessionsCount: number;
  diaryEntries: DiaryEntry[];
  habitSummary: Array<{
    id: string;
    title: string;
    color: string;
    completedDays: number;
    targetDays: number;
  }>;
  goalsProgress: Goal[];
  notesCreatedOrUpdated: Note[];
  inboxPendingCount: number;
}
