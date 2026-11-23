import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CloudRain,
  Flame,
  Headphones,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Timer,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import type {
  FocusMode,
  FocusSession,
  Project,
  Task,
} from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import {
  cn,
  formatDate,
  formatDurationSeconds,
  formatMinutes,
} from '../../lib/utils';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  Select,
  Skeleton,
  Tabs,
} from '../../components/ui';
import {
  AMBIENT_CHANNELS,
  AmbientChannelId,
  AmbientEngineState,
  AmbientSoundEngine,
} from './AmbientSoundEngine';

interface FocusStats {
  todayMinutes: number;
  todaySessions: number;
  weekMinutes: number;
  totalMinutes: number;
}

const CHANNEL_ICONS: Record<AmbientChannelId, React.ReactNode> = {
  rain: <CloudRain className="w-4 h-4" />,
  brown: <Waves className="w-4 h-4" />,
  fireplace: <Flame className="w-4 h-4" />,
  hum: <Radio className="w-4 h-4" />,
};

const MODE_LABELS: Record<FocusMode, string> = {
  pomodoro: 'Pomodoro',
  deep_work: 'Deep Work',
  stopwatch: 'Stopwatch',
};

export const FocusStudioView: React.FC = () => {
  const { timer, settings, toast, refreshKey } = useApp();

  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [stats, setStats] = useState<FocusStats>({
    todayMinutes: 0,
    todaySessions: 0,
    weekMinutes: 0,
    totalMinutes: 0,
  });
  const [sessions, setSessions] = useState<FocusSession[]>([]);
  const [loadingPanel, setLoadingPanel] = useState<boolean>(true);

  // Ambient Sound Engine lifecycle (StrictMode-safe)
  const engineRef = useRef<AmbientSoundEngine | null>(null);
  const [soundState, setSoundState] = useState<AmbientEngineState>(() => {
    const tmp = new AmbientSoundEngine();
    const initial = tmp.getState();
    tmp.dispose();
    return initial;
  });

  useEffect(() => {
    const engine = new AmbientSoundEngine();
    engineRef.current = engine;
    setSoundState(engine.getState());
    const unsub = engine.subscribe(() => {
      setSoundState(engine.getState());
    });
    return () => {
      unsub();
      engine.dispose();
      if (engineRef.current === engine) {
        engineRef.current = null;
      }
    };
  }, []);

  const hasLoadedRef = useRef<boolean>(false);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingPanel(true);
      try {
        const [projRes, taskRes, statsRes, sessionsRes] = await Promise.all([
          api.get<Project[]>('/api/projects').catch(() => [] as Project[]),
          api
            .get<Task[]>('/api/tasks', { flat: true })
            .catch(() => [] as Task[]),
          api.get<FocusStats>('/api/focus/stats').catch(() => ({
            todayMinutes: 0,
            todaySessions: 0,
            weekMinutes: 0,
            totalMinutes: 0,
          })),
          api
            .get<FocusSession[]>('/api/focus/sessions', { limit: 12 })
            .catch(() => [] as FocusSession[]),
        ]);

        setProjects(Array.isArray(projRes) ? projRes : []);
        const activeTasks = Array.isArray(taskRes)
          ? taskRes.filter(
              (t) => t.status === 'todo' || t.status === 'in_progress',
            )
          : [];
        setTasks(activeTasks);
        if (statsRes) setStats(statsRes);
        setSessions(Array.isArray(sessionsRes) ? sessionsRes : []);
        hasLoadedRef.current = true;
      } catch (err) {
        toast(
          err instanceof Error ? err.message : 'Failed to load focus data',
          'error',
        );
      } finally {
        setLoadingPanel(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    void loadData(hasLoadedRef.current);
  }, [loadData, refreshKey]);

  const pomodoroPresets = useMemo(() => {
    const base = [15, 25, 45];
    const custom = settings.pomodoroMinutes || 25;
    if (!base.includes(custom)) base.push(custom);
    return base.sort((a, b) => a - b);
  }, [settings.pomodoroMinutes]);

  const deepWorkPresets = [50, 90];

  const availableTasks = useMemo(() => {
    if (!timer.projectId) return tasks;
    return tasks.filter((t) => t.projectId === timer.projectId);
  }, [tasks, timer.projectId]);

  const activeMinutesPreset =
    timer.mode === 'stopwatch'
      ? 0
      : Math.max(1, Math.round(timer.totalSeconds / 60));

  const isRunningOrPaused = timer.status !== 'idle';

  const handleModeChange = (nextMode: FocusMode) => {
    if (isRunningOrPaused) {
      toast('Reset or complete the active timer before switching mode', 'warning');
      return;
    }
    const defaultMins =
      nextMode === 'pomodoro'
        ? settings.pomodoroMinutes || 25
        : nextMode === 'deep_work'
          ? 50
          : undefined;
    timer.configure({
      mode: nextMode,
      minutes: defaultMins,
      projectId: timer.projectId,
      taskId: timer.taskId,
      taskTitle: timer.taskTitle,
    });
  };

  const handlePresetMinutes = (minutes: number) => {
    if (isRunningOrPaused) {
      toast('Reset or complete the active timer before changing duration', 'warning');
      return;
    }
    timer.configure({
      mode: timer.mode,
      minutes,
      projectId: timer.projectId,
      taskId: timer.taskId,
      taskTitle: timer.taskTitle,
    });
  };

  const handleProjectSelect = (projectId: string) => {
    const nextProjectId = projectId || null;
    // Clear selected task if it does not belong to the new project
    const currentTaskMatches =
      !nextProjectId ||
      tasks.some((t) => t.id === timer.taskId && t.projectId === nextProjectId);

    timer.configure({
      mode: timer.mode,
      minutes: timer.mode === 'stopwatch' ? undefined : activeMinutesPreset,
      projectId: nextProjectId,
      taskId: currentTaskMatches ? timer.taskId : null,
      taskTitle: currentTaskMatches ? timer.taskTitle : null,
    });
  };

  const handleTaskSelect = (taskId: string) => {
    if (!taskId) {
      timer.configure({
        mode: timer.mode,
        minutes: timer.mode === 'stopwatch' ? undefined : activeMinutesPreset,
        projectId: timer.projectId,
        taskId: null,
        taskTitle: null,
      });
      return;
    }
    const task = tasks.find((t) => t.id === taskId);
    timer.configure({
      mode: timer.mode,
      minutes: timer.mode === 'stopwatch' ? undefined : activeMinutesPreset,
      projectId: task?.projectId ?? timer.projectId,
      taskId: task?.id ?? taskId,
      taskTitle: task?.title ?? null,
    });
  };

  const handleCompleteSession = async () => {
    if (timer.elapsedSeconds > 0 && timer.elapsedSeconds < 10) {
      toast('Focus for at least 10 seconds to log a session', 'default');
    }
    await timer.complete();
  };

  // Ring geometry
  const ringSize = 240;
  const strokeWidth = 7;
  const radius = (ringSize - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;

  const ringProgress = useMemo(() => {
    if (timer.mode === 'stopwatch') {
      return (timer.elapsedSeconds % 60) / 60;
    }
    if (timer.totalSeconds <= 0) return 0;
    return Math.min(
      1,
      Math.max(0, (timer.totalSeconds - timer.secondsLeft) / timer.totalSeconds),
    );
  }, [timer.elapsedSeconds, timer.mode, timer.secondsLeft, timer.totalSeconds]);

  const strokeDashoffset = circumference * (1 - ringProgress);
  const displayClock = formatDurationSeconds(
    timer.mode === 'stopwatch' ? timer.elapsedSeconds : timer.secondsLeft,
  );

  const activeSoundCount = (
    Object.keys(soundState.channels) as AmbientChannelId[]
  ).filter((id) => soundState.channels[id].enabled).length;

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink tracking-tight">
            Focus Studio
          </h1>
          <p className="text-xs text-muted mt-0.5">
            Calm timers linked to your tasks, paired with procedural ambient audio.
          </p>
        </div>

        <Tabs
          variant="pill"
          size="sm"
          value={timer.mode}
          onChange={(id) => handleModeChange(id as FocusMode)}
          items={[
            {
              id: 'pomodoro',
              label: 'Pomodoro',
              icon: <Timer className="w-3.5 h-3.5" />,
            },
            {
              id: 'deep_work',
              label: 'Deep Work',
              icon: <Clock className="w-3.5 h-3.5" />,
            },
            {
              id: 'stopwatch',
              label: 'Stopwatch',
              icon: <Play className="w-3.5 h-3.5" />,
            },
          ]}
        />
      </div>

      {/* Main Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left/Center Column: Timer Stage + Soundscape */}
        <div className="lg:col-span-7 space-y-5">
          <Card padding="lg" className="flex flex-col items-center space-y-6">
            {/* Duration Presets */}
            <div className="w-full flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                {timer.mode === 'pomodoro' &&
                  pomodoroPresets.map((m) => (
                    <button
                      key={m}
                      type="button"
                      disabled={isRunningOrPaused}
                      onClick={() => handlePresetMinutes(m)}
                      className={cn(
                        'px-2.5 py-1 rounded-full text-xs font-medium tabular-nums border transition-colors disabled:opacity-50',
                        activeMinutesPreset === m
                          ? 'bg-accent text-accent-fg border-accent'
                          : 'bg-canvas text-muted border-hairline hover:text-ink',
                      )}
                    >
                      {m}m
                    </button>
                  ))}

                {timer.mode === 'deep_work' &&
                  deepWorkPresets.map((m) => (
                    <button
                      key={m}
                      type="button"
                      disabled={isRunningOrPaused}
                      onClick={() => handlePresetMinutes(m)}
                      className={cn(
                        'px-2.5 py-1 rounded-full text-xs font-medium tabular-nums border transition-colors disabled:opacity-50',
                        activeMinutesPreset === m
                          ? 'bg-accent text-accent-fg border-accent'
                          : 'bg-canvas text-muted border-hairline hover:text-ink',
                      )}
                    >
                      {m}m
                    </button>
                  ))}

                {timer.mode === 'stopwatch' && (
                  <Badge variant="outline" size="sm">
                    Open-ended count up
                  </Badge>
                )}
              </div>

              <Badge
                variant={
                  timer.status === 'running'
                    ? 'success'
                    : timer.status === 'paused'
                      ? 'warning'
                      : 'muted'
                }
                size="sm"
                dot
              >
                {timer.status === 'running'
                  ? 'Focusing'
                  : timer.status === 'paused'
                    ? 'Paused'
                    : 'Ready'}
              </Badge>
            </div>

            {/* Centered SVG Circular Ring */}
            <div className="relative flex items-center justify-center my-2">
              <svg
                width={ringSize}
                height={ringSize}
                viewBox={`0 0 ${ringSize} ${ringSize}`}
                className="-rotate-90"
              >
                <circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={radius}
                  fill="none"
                  stroke="rgb(var(--hairline-rgb))"
                  strokeWidth={strokeWidth}
                />
                <circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={radius}
                  fill="none"
                  stroke="rgb(var(--accent-rgb))"
                  strokeWidth={strokeWidth}
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  className="transition-[stroke-dashoffset] duration-500 ease-linear"
                />
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                  {MODE_LABELS[timer.mode]}
                </span>
                <span className="font-mono text-4xl sm:text-5xl font-semibold text-ink tabular-nums tracking-tight mt-1">
                  {displayClock}
                </span>
                {timer.taskTitle ? (
                  <span className="text-xs text-muted mt-2 line-clamp-1 max-w-[170px]">
                    {timer.taskTitle}
                  </span>
                ) : (
                  <span className="text-xs text-muted/70 mt-2">
                    Unattached session
                  </span>
                )}
              </div>
            </div>

            {/* Primary Controls */}
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {timer.status === 'idle' && (
                <Button
                  size="lg"
                  variant="primary"
                  leftIcon={<Play className="w-4 h-4" />}
                  onClick={() => timer.start()}
                >
                  Start Focus
                </Button>
              )}

              {timer.status === 'running' && (
                <>
                  <Button
                    size="lg"
                    variant="secondary"
                    leftIcon={<Pause className="w-4 h-4" />}
                    onClick={timer.pause}
                  >
                    Pause
                  </Button>
                  <Button
                    size="lg"
                    variant="primary"
                    leftIcon={<CheckCircle2 className="w-4 h-4" />}
                    onClick={() => void handleCompleteSession()}
                  >
                    Complete & Log
                  </Button>
                </>
              )}

              {timer.status === 'paused' && (
                <>
                  <Button
                    size="lg"
                    variant="primary"
                    leftIcon={<Play className="w-4 h-4" />}
                    onClick={timer.resume}
                  >
                    Resume
                  </Button>
                  <Button
                    size="lg"
                    variant="secondary"
                    leftIcon={<CheckCircle2 className="w-4 h-4" />}
                    onClick={() => void handleCompleteSession()}
                  >
                    Complete & Log
                  </Button>
                </>
              )}

              {timer.status !== 'idle' && (
                <Button
                  size="lg"
                  variant="ghost"
                  leftIcon={<RotateCcw className="w-4 h-4" />}
                  onClick={timer.reset}
                >
                  Reset
                </Button>
              )}
            </div>

            {/* Project & Task Attachment */}
            <div className="w-full pt-4 border-t border-hairline grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="Link Project (optional)"
                selectSize="sm"
                disabled={isRunningOrPaused}
                value={timer.projectId || ''}
                onChange={(e) => handleProjectSelect(e.target.value)}
                options={[
                  { value: '', label: 'No project' },
                  ...projects.map((p) => ({ value: p.id, label: p.title })),
                ]}
              />

              <Select
                label="Link Task (optional)"
                selectSize="sm"
                disabled={isRunningOrPaused}
                value={timer.taskId || ''}
                onChange={(e) => handleTaskSelect(e.target.value)}
                options={[
                  { value: '', label: 'No specific task' },
                  ...(timer.taskId &&
                  timer.taskTitle &&
                  !availableTasks.some((t) => t.id === timer.taskId)
                    ? [{ value: timer.taskId, label: timer.taskTitle }]
                    : []),
                  ...availableTasks.map((t) => ({
                    value: t.id,
                    label: t.title,
                  })),
                ]}
              />
            </div>
          </Card>

          {/* Ambient Soundscape Mixer */}
          <Card padding="md" className="space-y-4">
            <CardHeader className="mb-0">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
                  <Headphones className="w-4 h-4" />
                </div>
                <div>
                  <CardTitle>Ambient Soundscape Mixer</CardTitle>
                  <p className="text-xs text-muted">
                    Procedural Web Audio synthesis — zero external streams.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {activeSoundCount > 0 && (
                  <Badge variant="accent" size="sm" className="tabular-nums">
                    {activeSoundCount} active
                  </Badge>
                )}
                <Button
                  size="sm"
                  variant={soundState.masterMuted ? 'danger' : 'outline'}
                  leftIcon={
                    soundState.masterMuted ? (
                      <VolumeX className="w-3.5 h-3.5" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )
                  }
                  onClick={() =>
                    engineRef.current?.setMasterMuted(!soundState.masterMuted)
                  }
                >
                  {soundState.masterMuted ? 'Muted' : 'Mute'}
                </Button>
                {activeSoundCount > 0 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => engineRef.current?.stopAll()}
                  >
                    Stop All
                  </Button>
                )}
              </div>
            </CardHeader>

            {!soundState.audioSupported ? (
              <p className="text-xs text-muted">
                Web Audio API is unavailable in this browser environment.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {AMBIENT_CHANNELS.map((ch) => {
                  const channelState = soundState.channels[ch.id];
                  const pct = Math.round(channelState.volume * 100);
                  return (
                    <div
                      key={ch.id}
                      className={cn(
                        'rounded-xl border p-3 transition-colors space-y-2.5',
                        channelState.enabled
                          ? 'bg-accent-soft/45 border-accent/35'
                          : 'bg-canvas/70 border-hairline',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={cn(
                              'w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border',
                              channelState.enabled
                                ? 'bg-accent text-accent-fg border-transparent'
                                : 'bg-surface text-muted border-hairline',
                            )}
                          >
                            {CHANNEL_ICONS[ch.id]}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-ink truncate">
                              {ch.label}
                            </div>
                            <div className="text-[11px] text-muted truncate">
                              {ch.description}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={channelState.enabled}
                          aria-label={`Toggle ${ch.label}`}
                          onClick={() =>
                            void engineRef.current?.toggleChannel(ch.id)
                          }
                          className={cn(
                            'px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors shrink-0',
                            channelState.enabled
                              ? 'bg-accent text-accent-fg border-accent'
                              : 'bg-surface text-muted border-hairline hover:text-ink',
                          )}
                        >
                          {channelState.enabled ? 'On' : 'Off'}
                        </button>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={pct}
                          aria-label={`${ch.label} volume`}
                          onChange={(e) =>
                            engineRef.current?.setChannelVolume(
                              ch.id,
                              Number(e.target.value) / 100,
                            )
                          }
                          className="flex-1 h-1.5 accent-current cursor-pointer"
                        />
                        <span className="text-[11px] text-muted tabular-nums w-8 text-right">
                          {pct}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        {/* Right Column: Focus Stats & Recent Sessions */}
        <div className="lg:col-span-5 space-y-5">
          {/* Focus Stats */}
          <Card padding="md" className="space-y-3">
            <CardHeader className="mb-0">
              <CardTitle>Focus Overview</CardTitle>
              <Badge variant="outline" size="sm">
                Live Rollup
              </Badge>
            </CardHeader>

            {loadingPanel ? (
              <Skeleton lines={2} />
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg border border-hairline bg-canvas/60 p-3">
                  <div className="text-[11px] text-muted">Today</div>
                  <div className="text-lg font-semibold text-ink tabular-nums mt-0.5">
                    {formatMinutes(stats.todayMinutes)}
                  </div>
                  <div className="text-[11px] text-muted tabular-nums">
                    {stats.todaySessions}{' '}
                    {stats.todaySessions === 1 ? 'session' : 'sessions'}
                  </div>
                </div>

                <div className="rounded-lg border border-hairline bg-canvas/60 p-3">
                  <div className="text-[11px] text-muted">This Week</div>
                  <div className="text-lg font-semibold text-ink tabular-nums mt-0.5">
                    {formatMinutes(stats.weekMinutes)}
                  </div>
                  <div className="text-[11px] text-muted tabular-nums">
                    Total {formatMinutes(stats.totalMinutes)}
                  </div>
                </div>
              </div>
            )}
          </Card>

          {/* Recent Focus Sessions */}
          <Card padding="md" className="space-y-3">
            <CardHeader className="mb-0">
              <CardTitle>Recent Focus Sessions</CardTitle>
              <span className="text-[11px] text-muted tabular-nums">
                {sessions.length} shown
              </span>
            </CardHeader>

            {loadingPanel ? (
              <Skeleton lines={5} />
            ) : sessions.length === 0 ? (
              <EmptyState
                compact
                icon={<Clock className="w-4 h-4" />}
                title="No logged sessions yet"
                description="Start a Pomodoro, Deep Work block, or Stopwatch session to build your focus history."
              />
            ) : (
              <div className="divide-y divide-hairline">
                {sessions.map((session) => (
                  <div
                    key={session.id}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-medium text-ink truncate">
                        {session.label ||
                          session.taskTitle ||
                          MODE_LABELS[session.mode]}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                        <Badge variant="muted" size="sm">
                          {MODE_LABELS[session.mode] || session.mode}
                        </Badge>
                        {session.projectTitle && (
                          <span className="truncate max-w-[140px]">
                            · {session.projectTitle}
                          </span>
                        )}
                        <span>
                          ·{' '}
                          {formatDate(session.startedAt, {
                            month: 'short',
                            day: 'numeric',
                          })}
                        </span>
                      </div>
                    </div>

                    <span className="text-xs font-semibold tabular-nums text-ink shrink-0">
                      {formatMinutes(session.durationMinutes)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};
