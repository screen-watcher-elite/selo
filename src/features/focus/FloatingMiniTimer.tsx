import React from 'react';
import { ArrowUpRight, Check, Pause, Play } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { cn, formatDurationSeconds } from '../../lib/utils';
import { IconButton } from '../../components/ui';

export const FloatingMiniTimer: React.FC = () => {
  const { activeView, timer, navigate, toast } = useApp();

  if (
    activeView === 'focus' ||
    (timer.status !== 'running' && timer.status !== 'paused')
  ) {
    return null;
  }

  const displayClock = formatDurationSeconds(
    timer.mode === 'stopwatch' ? timer.elapsedSeconds : timer.secondsLeft,
  );

  const label =
    timer.taskTitle ||
    (timer.mode === 'pomodoro'
      ? 'Pomodoro'
      : timer.mode === 'deep_work'
        ? 'Deep Work'
        : 'Stopwatch');

  const handleComplete = () => {
    if (timer.elapsedSeconds > 0 && timer.elapsedSeconds < 10) {
      toast('Focus at least 10 seconds to save session', 'default');
    }
    void timer.complete();
  };

  return (
    <div
      role="region"
      aria-label="Active focus timer"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-[92vw]"
    >
      <div className="flex items-center gap-2.5 rounded-full border border-hairline bg-surface/95 backdrop-blur-md px-3.5 py-2 shadow-popover">
        {/* Open Focus Studio trigger */}
        <button
          type="button"
          onClick={() => navigate('focus')}
          title="Open Focus Studio"
          className="flex items-center gap-2.5 min-w-0 text-left group"
        >
          <span
            className={cn(
              'w-2 h-2 rounded-full shrink-0',
              timer.status === 'running'
                ? 'bg-emerald-500 animate-pulse'
                : 'bg-amber-500',
            )}
          />
          <span className="font-mono text-sm font-semibold tabular-nums text-ink">
            {displayClock}
          </span>
          <span className="text-xs text-muted truncate max-w-[140px] sm:max-w-[200px] group-hover:text-ink transition-colors">
            {label}
          </span>
          <ArrowUpRight className="w-3.5 h-3.5 text-muted group-hover:text-accent transition-colors shrink-0" />
        </button>

        <div className="w-px h-4 bg-hairline shrink-0" />

        <div className="flex items-center gap-1 shrink-0">
          <IconButton
            label={timer.status === 'running' ? 'Pause focus' : 'Resume focus'}
            size="sm"
            variant="secondary"
            onClick={timer.status === 'running' ? timer.pause : timer.resume}
          >
            {timer.status === 'running' ? (
              <Pause className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
          </IconButton>

          <IconButton
            label="Complete and log focus session"
            size="sm"
            variant="ghost"
            onClick={handleComplete}
          >
            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          </IconButton>
        </div>
      </div>
    </div>
  );
};
