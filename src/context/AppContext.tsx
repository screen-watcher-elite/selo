import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import type {
  AppSettings,
  FocusMode,
  FocusSession,
  NavView,
} from '../../shared/types';
import { api } from '../lib/api';
import { cn, playGentleChime, todayStr } from '../lib/utils';

export type ToastVariant = 'default' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

export interface TimerConfigOptions {
  mode?: FocusMode;
  minutes?: number;
  taskId?: string | null;
  taskTitle?: string | null;
  projectId?: string | null;
}

export interface FocusTimerState {
  mode: FocusMode;
  status: 'idle' | 'running' | 'paused';
  secondsLeft: number;
  elapsedSeconds: number;
  totalSeconds: number;
  projectId: string | null;
  taskId: string | null;
  taskTitle: string | null;
  start: (options?: TimerConfigOptions) => void;
  pause: () => void;
  resume: () => void;
  reset: () => void;
  complete: () => Promise<void>;
  configure: (options: TimerConfigOptions) => void;
  startTaskFocus: (task: {
    id: string;
    title: string;
    projectId?: string | null;
    estimatedMinutes?: number | null;
  }) => void;
}

export interface AppContextValue {
  activeView: NavView;
  navParams: Record<string, unknown>;
  navigate: (view: NavView, params?: Record<string, unknown>) => void;
  settings: AppSettings;
  refreshSettings: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  resolvedTheme: 'light' | 'dark';
  toggleTheme: () => void;
  zenMode: boolean;
  toggleZenMode: () => void;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  scratchpadOpen: boolean;
  setScratchpadOpen: (open: boolean) => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  isLocked: boolean;
  unlock: (pin?: string) => Promise<boolean>;
  lockApp: () => void;
  timer: FocusTimerState;
  toasts: ToastItem[];
  toast: (message: string, variant?: ToastVariant) => void;
  dismissToast: (id: string) => void;
  refreshKey: number;
  triggerRefresh: () => void;
  inboxCount: number;
  setInboxCount: (count: number) => void;
}

const DEFAULT_CLIENT_SETTINGS: AppSettings = {
  userName: 'Ashutosh',
  theme: 'light',
  accent: 'ink',
  density: 'comfortable',
  pomodoroMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  dailyIntention: '',
  dailyIntentionDate: todayStr(),
  pinEnabled: false,
  diaryLocked: false,
  sidebarCollapsed: false,
};

const AppContext = createContext<AppContextValue | null>(null);

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [activeView, setActiveView] = useState<NavView>('today');
  const [navParams, setNavParams] = useState<Record<string, unknown>>({});
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_CLIENT_SETTINGS);
  const [systemDark, setSystemDark] = useState<boolean>(getSystemPrefersDark);
  const [zenMode, setZenMode] = useState<boolean>(false);
  const [scratchpadOpen, setScratchpadOpen] = useState<boolean>(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [refreshKey, setRefreshKey] = useState<number>(0);
  const [inboxCount, setInboxCount] = useState<number>(0);

  // Focus Timer state
  const [timerMode, setTimerMode] = useState<FocusMode>('pomodoro');
  const [timerStatus, setTimerStatus] = useState<'idle' | 'running' | 'paused'>('idle');
  const [totalSeconds, setTotalSeconds] = useState<number>(25 * 60);
  const [secondsLeft, setSecondsLeft] = useState<number>(25 * 60);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [timerProjectId, setTimerProjectId] = useState<string | null>(null);
  const [timerTaskId, setTimerTaskId] = useState<string | null>(null);
  const [timerTaskTitle, setTimerTaskTitle] = useState<string | null>(null);

  const timerStartedAtRef = useRef<string | null>(null);
  const completingTimerRef = useRef<boolean>(false);
  const initialLockCheckedRef = useRef<boolean>(false);

  const triggerRefresh = useCallback(() => {
    setRefreshKey((prev) => prev + 1);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, variant: ToastVariant = 'default') => {
      const id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`;
      setToasts((prev) => [...prev.slice(-4), { id, message, variant }]);
      setTimeout(() => {
        dismissToast(id);
      }, 3600);
    },
    [dismissToast],
  );

  // Listen to OS dark mode changes when theme === 'system'
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolvedTheme: 'light' | 'dark' = useMemo(() => {
    if (settings.theme === 'system') {
      return systemDark ? 'dark' : 'light';
    }
    return settings.theme === 'dark' ? 'dark' : 'light';
  }, [settings.theme, systemDark]);

  // Apply theme, accent, and density attributes on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', resolvedTheme);
    root.setAttribute('data-accent', settings.accent || 'ink');
    root.setAttribute('data-density', settings.density || 'comfortable');
  }, [resolvedTheme, settings.accent, settings.density]);

  const refreshSettings = useCallback(async () => {
    try {
      const data = await api.get<AppSettings>('/api/settings');
      if (data && typeof data === 'object') {
        setSettings((prev) => ({ ...prev, ...data }));
        if (!initialLockCheckedRef.current) {
          initialLockCheckedRef.current = true;
          if (data.pinEnabled) {
            setIsLocked(true);
          }
        }
      }
    } catch {
      // Settings route may not be mounted yet during early foundation checks
    }

    try {
      const inbox = await api.get<{ items?: unknown[]; pendingCount?: number } | unknown[]>(
        '/api/inbox',
        { processed: false },
      );
      if (Array.isArray(inbox)) {
        setInboxCount(inbox.length);
      } else if (inbox && typeof inbox === 'object') {
        if (typeof inbox.pendingCount === 'number') {
          setInboxCount(inbox.pendingCount);
        } else if (Array.isArray(inbox.items)) {
          setInboxCount(inbox.items.length);
        }
      }
    } catch {
      // Inbox route may not be mounted yet
    }
  }, []);

  useEffect(() => {
    void refreshSettings();
  }, [refreshSettings]);

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>): Promise<AppSettings> => {
      let optimisticNext: AppSettings = settings;
      setSettings((prev) => {
        optimisticNext = { ...prev, ...patch };
        return optimisticNext;
      });
      try {
        const saved = await api.put<AppSettings>('/api/settings', patch);
        if (saved && typeof saved === 'object') {
          setSettings((prev) => ({ ...prev, ...saved }));
          return saved;
        }
      } catch {
        // Keep optimistic state if settings endpoint is unavailable
      }
      return optimisticNext;
    },
    [settings],
  );

  const toggleTheme = useCallback(() => {
    const nextTheme = resolvedTheme === 'dark' ? 'light' : 'dark';
    void updateSettings({ theme: nextTheme });
  }, [resolvedTheme, updateSettings]);

  const toggleZenMode = useCallback(() => {
    setZenMode((prev) => !prev);
  }, []);

  const toggleSidebar = useCallback(() => {
    void updateSettings({ sidebarCollapsed: !settings.sidebarCollapsed });
  }, [settings.sidebarCollapsed, updateSettings]);

  const navigate = useCallback(
    (view: NavView, params: Record<string, unknown> = {}) => {
      setActiveView(view);
      setNavParams(params);
    },
    [],
  );

  const unlock = useCallback(
    async (pin?: string): Promise<boolean> => {
      if (!settings.pinEnabled) {
        setIsLocked(false);
        return true;
      }
      try {
        const res = await api.post<{ valid?: boolean; ok?: boolean }>(
          '/api/settings/verify-pin',
          { pin: pin ?? '' },
        );
        const valid = Boolean(res?.valid ?? res?.ok);
        if (valid) {
          setIsLocked(false);
        }
        return valid;
      } catch (err) {
        if ((err as { status?: number })?.status === 404) {
          setIsLocked(false);
          return true;
        }
        return false;
      }
    },
    [settings.pinEnabled],
  );

  const lockApp = useCallback(() => {
    setIsLocked(true);
  }, []);

  // Sync idle pomodoro duration if settings change
  useEffect(() => {
    if (timerStatus === 'idle' && timerMode === 'pomodoro') {
      const secs = Math.max(1, settings.pomodoroMinutes || 25) * 60;
      setTotalSeconds(secs);
      setSecondsLeft(secs);
    }
  }, [settings.pomodoroMinutes, timerMode, timerStatus]);

  const persistFocusSession = useCallback(
    async (params: {
      mode: FocusMode;
      taskId: string | null;
      projectId: string | null;
      taskTitle: string | null;
      elapsedSecs: number;
      completed: boolean;
    }) => {
      const minutes = Math.max(1, Math.round(params.elapsedSecs / 60));
      const endedAt = new Date().toISOString();
      const startedAt =
        timerStartedAtRef.current ||
        new Date(Date.now() - params.elapsedSecs * 1000).toISOString();

      const fallbackLabel =
        params.mode === 'pomodoro'
          ? 'Pomodoro Session'
          : params.mode === 'deep_work'
            ? 'Deep Work Session'
            : 'Stopwatch Focus';

      try {
        await api.post<FocusSession>('/api/focus/sessions', {
          mode: params.mode,
          label: params.taskTitle || fallbackLabel,
          taskId: params.taskId,
          projectId: params.projectId,
          startedAt,
          endedAt,
          durationMinutes: minutes,
          completed: params.completed,
          notes: '',
        });
        triggerRefresh();
        toast(
          `Logged ${minutes}m ${params.mode.replace('_', ' ')} session`,
          'success',
        );
      } catch {
        toast('Focus session finished locally', 'default');
      }
    },
    [toast, triggerRefresh],
  );

  const getDefaultSecondsForMode = useCallback(
    (mode: FocusMode, customMinutes?: number): number => {
      if (mode === 'stopwatch') return 0;
      if (typeof customMinutes === 'number' && customMinutes > 0) {
        return Math.round(customMinutes * 60);
      }
      if (mode === 'deep_work') return 50 * 60;
      return Math.max(1, settings.pomodoroMinutes || 25) * 60;
    },
    [settings.pomodoroMinutes],
  );

  const configureTimer = useCallback(
    (options: TimerConfigOptions) => {
      const nextMode = options.mode ?? timerMode;
      const secs = getDefaultSecondsForMode(nextMode, options.minutes);
      setTimerMode(nextMode);
      setTimerStatus('idle');
      setTotalSeconds(secs);
      setSecondsLeft(secs);
      setElapsedSeconds(0);
      timerStartedAtRef.current = null;
      if (options.projectId !== undefined) setTimerProjectId(options.projectId);
      if (options.taskId !== undefined) setTimerTaskId(options.taskId);
      if (options.taskTitle !== undefined) setTimerTaskTitle(options.taskTitle);
    },
    [getDefaultSecondsForMode, timerMode],
  );

  const startTimer = useCallback(
    (options?: TimerConfigOptions) => {
      if (options) {
        const nextMode = options.mode ?? timerMode;
        const secs = getDefaultSecondsForMode(nextMode, options.minutes);
        setTimerMode(nextMode);
        setTotalSeconds(secs);
        setSecondsLeft(secs);
        setElapsedSeconds(0);
        if (options.projectId !== undefined) setTimerProjectId(options.projectId);
        if (options.taskId !== undefined) setTimerTaskId(options.taskId);
        if (options.taskTitle !== undefined) setTimerTaskTitle(options.taskTitle);
      } else if (timerStatus === 'idle') {
        const secs =
          totalSeconds > 0
            ? totalSeconds
            : getDefaultSecondsForMode(timerMode);
        setTotalSeconds(secs);
        setSecondsLeft(secs);
        setElapsedSeconds(0);
      }
      if (!timerStartedAtRef.current) {
        timerStartedAtRef.current = new Date().toISOString();
      }
      completingTimerRef.current = false;
      setTimerStatus('running');
    },
    [getDefaultSecondsForMode, timerMode, timerStatus, totalSeconds],
  );

  const pauseTimer = useCallback(() => {
    setTimerStatus((prev) => (prev === 'running' ? 'paused' : prev));
  }, []);

  const resumeTimer = useCallback(() => {
    if (!timerStartedAtRef.current) {
      timerStartedAtRef.current = new Date().toISOString();
    }
    setTimerStatus((prev) => (prev === 'paused' ? 'running' : prev));
  }, []);

  const resetTimer = useCallback(() => {
    setTimerStatus('idle');
    const secs =
      timerMode === 'stopwatch'
        ? 0
        : totalSeconds > 0
          ? totalSeconds
          : getDefaultSecondsForMode(timerMode);
    setSecondsLeft(secs);
    setElapsedSeconds(0);
    timerStartedAtRef.current = null;
    completingTimerRef.current = false;
  }, [getDefaultSecondsForMode, timerMode, totalSeconds]);

  const completeTimer = useCallback(async () => {
    if (completingTimerRef.current) return;
    completingTimerRef.current = true;
    const recordedElapsed =
      elapsedSeconds > 0
        ? elapsedSeconds
        : timerMode === 'stopwatch'
          ? 0
          : totalSeconds;

    const snapshot = {
      mode: timerMode,
      taskId: timerTaskId,
      projectId: timerProjectId,
      taskTitle: timerTaskTitle,
      elapsedSecs: recordedElapsed,
      completed: true,
    };

    setTimerStatus('idle');
    setElapsedSeconds(0);
    setSecondsLeft(timerMode === 'stopwatch' ? 0 : totalSeconds);
    timerStartedAtRef.current = null;

    if (recordedElapsed >= 10) {
      playGentleChime();
      await persistFocusSession(snapshot);
    }
    completingTimerRef.current = false;
  }, [
    elapsedSeconds,
    persistFocusSession,
    timerMode,
    timerProjectId,
    timerTaskId,
    timerTaskTitle,
    totalSeconds,
  ]);

  const startTaskFocus = useCallback(
    (task: {
      id: string;
      title: string;
      projectId?: string | null;
      estimatedMinutes?: number | null;
    }) => {
      const mins =
        task.estimatedMinutes && task.estimatedMinutes > 0
          ? Math.min(120, Math.max(5, task.estimatedMinutes))
          : settings.pomodoroMinutes || 25;
      startTimer({
        mode: 'pomodoro',
        minutes: mins,
        taskId: task.id,
        taskTitle: task.title,
        projectId: task.projectId ?? null,
      });
      toast(`Focus started: ${task.title}`, 'default');
    },
    [settings.pomodoroMinutes, startTimer, toast],
  );

  // 1-second timer interval
  useEffect(() => {
    if (timerStatus !== 'running') return;

    const interval = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      if (timerMode !== 'stopwatch') {
        setSecondsLeft((prev) => {
          if (prev <= 1) {
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [timerMode, timerStatus]);

  // Auto-complete countdown when secondsLeft hits 0
  useEffect(() => {
    if (
      timerStatus === 'running' &&
      timerMode !== 'stopwatch' &&
      secondsLeft === 0 &&
      !completingTimerRef.current
    ) {
      void completeTimer();
    }
  }, [completeTimer, secondsLeft, timerMode, timerStatus]);

  const timer: FocusTimerState = useMemo(
    () => ({
      mode: timerMode,
      status: timerStatus,
      secondsLeft,
      elapsedSeconds,
      totalSeconds,
      projectId: timerProjectId,
      taskId: timerTaskId,
      taskTitle: timerTaskTitle,
      start: startTimer,
      pause: pauseTimer,
      resume: resumeTimer,
      reset: resetTimer,
      complete: completeTimer,
      configure: configureTimer,
      startTaskFocus,
    }),
    [
      completeTimer,
      configureTimer,
      elapsedSeconds,
      pauseTimer,
      resetTimer,
      resumeTimer,
      secondsLeft,
      startTaskFocus,
      startTimer,
      timerMode,
      timerProjectId,
      timerStatus,
      timerTaskId,
      timerTaskTitle,
      totalSeconds,
    ],
  );

  const value: AppContextValue = useMemo(
    () => ({
      activeView,
      navParams,
      navigate,
      settings,
      refreshSettings,
      updateSettings,
      resolvedTheme,
      toggleTheme,
      zenMode,
      toggleZenMode,
      sidebarCollapsed: settings.sidebarCollapsed,
      toggleSidebar,
      scratchpadOpen,
      setScratchpadOpen,
      commandPaletteOpen,
      setCommandPaletteOpen,
      shortcutsOpen,
      setShortcutsOpen,
      isLocked,
      unlock,
      lockApp,
      timer,
      toasts,
      toast,
      dismissToast,
      refreshKey,
      triggerRefresh,
      inboxCount,
      setInboxCount,
    }),
    [
      activeView,
      commandPaletteOpen,
      dismissToast,
      inboxCount,
      isLocked,
      lockApp,
      navParams,
      navigate,
      refreshKey,
      refreshSettings,
      resolvedTheme,
      scratchpadOpen,
      settings,
      shortcutsOpen,
      timer,
      toast,
      toasts,
      toggleSidebar,
      toggleTheme,
      toggleZenMode,
      triggerRefresh,
      unlock,
      updateSettings,
      zenMode,
    ],
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-[90] flex flex-col gap-2 max-w-sm pointer-events-none"
        >
          {toasts.map((item) => (
            <div
              key={item.id}
              className={cn(
                'pointer-events-auto flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm shadow-popover bg-surface text-ink border-hairline transition-all',
                item.variant === 'success' && 'border-emerald-500/40',
                item.variant === 'warning' && 'border-amber-500/40',
                item.variant === 'error' && 'border-red-500/40',
              )}
            >
              {item.variant === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : item.variant === 'error' || item.variant === 'warning' ? (
                <AlertCircle
                  className={cn(
                    'w-4 h-4 shrink-0',
                    item.variant === 'error'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-amber-600 dark:text-amber-400',
                  )}
                />
              ) : (
                <Info className="w-4 h-4 text-accent shrink-0" />
              )}
              <span className="flex-1 leading-snug">{item.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(item.id)}
                className="text-muted hover:text-ink p-0.5 rounded transition-colors"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside an AppProvider');
  }
  return ctx;
}
