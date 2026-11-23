import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Flame, Sparkles } from 'lucide-react';
import type { DiaryHeatmapDay, DiaryMood } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { cn, formatDate, todayStr } from '../../lib/utils';
import { Button, Card, IconButton, Skeleton } from '../../components/ui';

export interface YearInPixelsProps {
  onSelectDate?: (date: string) => void;
  initialYear?: number;
  className?: string;
}

interface MoodStyle {
  label: string;
  cellClass: string;
  dotClass: string;
}

const MOOD_STYLES: Record<DiaryMood, MoodStyle> = {
  great: {
    label: 'Great',
    cellClass: 'bg-emerald-600/85 dark:bg-emerald-500/80 border-emerald-700/20',
    dotClass: 'bg-emerald-600 dark:bg-emerald-500',
  },
  good: {
    label: 'Good',
    cellClass: 'bg-teal-500/65 dark:bg-teal-400/65 border-teal-600/20',
    dotClass: 'bg-teal-500 dark:bg-teal-400',
  },
  okay: {
    label: 'Okay',
    cellClass: 'bg-amber-400/75 dark:bg-amber-400/65 border-amber-500/20',
    dotClass: 'bg-amber-400',
  },
  low: {
    label: 'Low',
    cellClass: 'bg-slate-400/70 dark:bg-slate-500/75 border-slate-500/20',
    dotClass: 'bg-slate-400 dark:bg-slate-500',
  },
  rough: {
    label: 'Rough',
    cellClass: 'bg-rose-500/75 dark:bg-rose-500/70 border-rose-600/20',
    dotClass: 'bg-rose-500',
  },
};

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function daysInMonth(year: number, monthIndex0: number): number {
  return new Date(year, monthIndex0 + 1, 0).getDate();
}

function toIsoDate(year: number, monthIndex0: number, day: number): string {
  return `${year}-${String(monthIndex0 + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export const YearInPixels: React.FC<YearInPixelsProps> = ({
  onSelectDate,
  initialYear,
  className,
}) => {
  const { navigate, toast, refreshKey } = useApp();
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState<number>(initialYear ?? currentYear);
  const [days, setDays] = useState<DiaryHeatmapDay[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [colorBy, setColorBy] = useState<'mood' | 'energy'>('mood');
  const [hovered, setHovered] = useState<{
    date: string;
    data?: DiaryHeatmapDay;
    x: number;
    y: number;
  } | null>(null);

  const today = todayStr();

  const loadedYearRef = React.useRef<number | null>(null);

  const fetchHeatmap = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.get<DiaryHeatmapDay[]>(`/api/diary/heatmap/${year}`);
        setDays(Array.isArray(res) ? res : []);
        loadedYearRef.current = year;
      } catch (err) {
        toast(
          err instanceof Error ? err.message : 'Could not load yearly mood grid',
          'error',
        );
        setDays([]);
      } finally {
        setLoading(false);
      }
    },
    [toast, year],
  );

  useEffect(() => {
    void fetchHeatmap(loadedYearRef.current === year);
  }, [fetchHeatmap, refreshKey, year]);

  const dayMap = useMemo(() => {
    const map = new Map<string, DiaryHeatmapDay>();
    for (const item of days) {
      map.set(item.date, item);
    }
    return map;
  }, [days]);

  const summary = useMemo(() => {
    let entries = 0;
    let totalWords = 0;
    let energySum = 0;
    let energyCount = 0;
    const moodCounts: Record<DiaryMood, number> = {
      great: 0,
      good: 0,
      okay: 0,
      low: 0,
      rough: 0,
    };

    for (const item of days) {
      if (item.mood || item.wordCount > 0 || item.energy !== null) {
        entries++;
        totalWords += item.wordCount || 0;
        if (item.mood && item.mood in moodCounts) {
          moodCounts[item.mood]++;
        }
        if (typeof item.energy === 'number' && item.energy > 0) {
          energySum += item.energy;
          energyCount++;
        }
      }
    }

    return {
      entries,
      totalWords,
      avgEnergy: energyCount > 0 ? (energySum / energyCount).toFixed(1) : '—',
      moodCounts,
    };
  }, [days]);

  const handleSelectDate = (date: string) => {
    if (onSelectDate) {
      onSelectDate(date);
    } else {
      navigate('diary', { diaryDate: date });
    }
  };

  const getCellAppearance = (entry?: DiaryHeatmapDay): string => {
    if (!entry || (!entry.mood && !entry.wordCount && entry.energy === null)) {
      return 'bg-sidebar/70 border-hairline/70 hover:border-muted/50';
    }
    if (colorBy === 'energy') {
      const e = entry.energy ?? 3;
      if (e >= 5) return 'bg-accent border-accent/40';
      if (e === 4) return 'bg-accent/75 border-accent/30';
      if (e === 3) return 'bg-accent/50 border-accent/20';
      if (e === 2) return 'bg-accent/30 border-accent/15';
      return 'bg-accent/15 border-hairline';
    }
    if (entry.mood && MOOD_STYLES[entry.mood]) {
      return MOOD_STYLES[entry.mood].cellClass;
    }
    return 'bg-accent/25 border-accent/20';
  };

  return (
    <Card className={cn('relative overflow-visible', className)}>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div>
          <h2 className="text-base font-semibold text-ink tracking-tight flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-accent" />
            <span>Year in Pixels — {year}</span>
          </h2>
          <p className="text-xs text-muted mt-0.5">
            Click any day to open or begin its journal entry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-sidebar border border-hairline text-xs">
            <button
              type="button"
              onClick={() => setColorBy('mood')}
              className={cn(
                'px-2.5 py-1 rounded-md font-medium transition-colors',
                colorBy === 'mood'
                  ? 'bg-surface text-ink shadow-subtle'
                  : 'text-muted hover:text-ink',
              )}
            >
              Mood
            </button>
            <button
              type="button"
              onClick={() => setColorBy('energy')}
              className={cn(
                'px-2.5 py-1 rounded-md font-medium transition-colors',
                colorBy === 'energy'
                  ? 'bg-surface text-ink shadow-subtle'
                  : 'text-muted hover:text-ink',
              )}
            >
              Energy
            </button>
          </div>

          <div className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface p-0.5">
            <IconButton
              label="Previous year"
              size="sm"
              onClick={() => setYear((y) => y - 1)}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </IconButton>
            <span className="px-2 text-xs font-medium tabular-nums text-ink">
              {year}
            </span>
            <IconButton
              label="Next year"
              size="sm"
              onClick={() => setYear((y) => y + 1)}
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </IconButton>
          </div>

          {year !== currentYear && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setYear(currentYear)}
            >
              This Year
            </Button>
          )}
        </div>
      </div>

      {/* Year Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2">
          <div className="text-[11px] text-muted">Entries Logged</div>
          <div className="text-base font-semibold text-ink tabular-nums mt-0.5">
            {summary.entries}
          </div>
        </div>
        <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2">
          <div className="text-[11px] text-muted">Words Written</div>
          <div className="text-base font-semibold text-ink tabular-nums mt-0.5">
            {summary.totalWords.toLocaleString()}
          </div>
        </div>
        <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2">
          <div className="text-[11px] text-muted">Average Energy</div>
          <div className="text-base font-semibold text-ink tabular-nums mt-0.5">
            {summary.avgEnergy}
            {summary.avgEnergy !== '—' && (
              <span className="text-xs font-normal text-muted"> / 5</span>
            )}
          </div>
        </div>
        <div className="rounded-lg border border-hairline bg-canvas/60 px-3 py-2">
          <div className="text-[11px] text-muted">Top Mood</div>
          <div className="text-base font-semibold text-ink capitalize mt-0.5 flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-accent" />
            <span>
              {(Object.entries(summary.moodCounts).sort((a, b) => b[1] - a[1])[0]?.[1] ?? 0) > 0
                ? Object.entries(summary.moodCounts).sort((a, b) => b[1] - a[1])[0][0]
                : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* 12 Months × 31 Days Grid */}
      {loading ? (
        <div className="space-y-2 py-2">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-4 w-full" />
          ))}
        </div>
      ) : (
        <div
          className="overflow-x-auto pb-2"
          onMouseLeave={() => setHovered(null)}
        >
          <div className="min-w-[640px]">
            {/* Day Header Row (1..31) */}
            <div className="grid grid-cols-[42px_repeat(31,minmax(0,1fr))] gap-1 items-center mb-1.5">
              <div />
              {Array.from({ length: 31 }, (_, idx) => {
                const dayNum = idx + 1;
                return (
                  <div
                    key={dayNum}
                    className="text-center text-[10px] font-medium text-muted tabular-nums select-none"
                  >
                    {dayNum === 1 || dayNum % 5 === 0 || dayNum === 31 ? dayNum : ''}
                  </div>
                );
              })}
            </div>

            {/* 12 Month Rows */}
            <div className="space-y-1">
              {MONTH_LABELS.map((monthLabel, monthIdx) => {
                const maxDay = daysInMonth(year, monthIdx);
                return (
                  <div
                    key={monthLabel}
                    className="grid grid-cols-[42px_repeat(31,minmax(0,1fr))] gap-1 items-center"
                  >
                    <div className="text-[11px] font-medium text-muted pr-1 select-none">
                      {monthLabel}
                    </div>
                    {Array.from({ length: 31 }, (_, dayIdx) => {
                      const dayNum = dayIdx + 1;
                      if (dayNum > maxDay) {
                        return (
                          <div
                            key={dayNum}
                            className="aspect-square w-full rounded-[3px] opacity-0 pointer-events-none"
                          />
                        );
                      }

                      const iso = toIsoDate(year, monthIdx, dayNum);
                      const entry = dayMap.get(iso);
                      const isToday = iso === today;

                      return (
                        <button
                          key={iso}
                          type="button"
                          onClick={() => handleSelectDate(iso)}
                          onMouseEnter={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            setHovered({
                              date: iso,
                              data: entry,
                              x: rect.left + rect.width / 2,
                              y: rect.top,
                            });
                          }}
                          aria-label={`${iso}${entry?.mood ? `, mood ${entry.mood}` : ''}, ${entry?.wordCount ?? 0} words`}
                          className={cn(
                            'aspect-square w-full rounded-[3px] border transition-transform duration-100 hover:scale-125 hover:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                            getCellAppearance(entry),
                            isToday &&
                              'ring-1 ring-accent ring-offset-1 ring-offset-surface',
                          )}
                        />
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Legend */}
      <div className="mt-4 pt-3 border-t border-hairline flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
        {colorBy === 'mood' ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[11px] font-medium">Mood:</span>
            {(Object.keys(MOOD_STYLES) as DiaryMood[]).map((moodKey) => (
              <span key={moodKey} className="inline-flex items-center gap-1.5">
                <span
                  className={cn(
                    'w-2.5 h-2.5 rounded-[2px]',
                    MOOD_STYLES[moodKey].dotClass,
                  )}
                />
                <span>
                  {MOOD_STYLES[moodKey].label}{' '}
                  <span className="tabular-nums opacity-70">
                    ({summary.moodCounts[moodKey]})
                  </span>
                </span>
              </span>
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-[11px] font-medium">Energy:</span>
            <span className="text-[11px]">Low</span>
            {[1, 2, 3, 4, 5].map((lvl) => (
              <span
                key={lvl}
                className={cn(
                  'w-3 h-3 rounded-[2px] border',
                  lvl === 1 && 'bg-accent/15 border-hairline',
                  lvl === 2 && 'bg-accent/30 border-accent/15',
                  lvl === 3 && 'bg-accent/50 border-accent/20',
                  lvl === 4 && 'bg-accent/75 border-accent/30',
                  lvl === 5 && 'bg-accent border-accent/40',
                )}
                title={`Energy ${lvl}/5`}
              />
            ))}
            <span className="text-[11px]">High</span>
          </div>
        )}
        <span className="inline-flex items-center gap-1.5 text-[11px]">
          <span className="w-2.5 h-2.5 rounded-[2px] bg-sidebar/70 border border-hairline" />
          No entry
        </span>
      </div>

      {/* Floating Hover Tooltip */}
      {hovered && (
        <div
          style={{
            left: Math.min(
              typeof window !== 'undefined' ? window.innerWidth - 210 : hovered.x,
              Math.max(12, hovered.x - 90),
            ),
            top: Math.max(12, hovered.y - 68),
          }}
          className="fixed z-50 pointer-events-none w-48 rounded-lg border border-hairline bg-surface px-3 py-2 shadow-popover text-xs"
        >
          <div className="font-medium text-ink">
            {formatDate(hovered.date, {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}
          </div>
          {hovered.data && (hovered.data.mood || hovered.data.wordCount > 0) ? (
            <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted">
              <span className="capitalize inline-flex items-center gap-1 text-ink/90">
                {hovered.data.mood && MOOD_STYLES[hovered.data.mood] && (
                  <span
                    className={cn(
                      'w-2 h-2 rounded-full',
                      MOOD_STYLES[hovered.data.mood].dotClass,
                    )}
                  />
                )}
                {hovered.data.mood || 'Entry'}
                {hovered.data.energy ? ` · E${hovered.data.energy}` : ''}
              </span>
              <span className="tabular-nums">
                {hovered.data.wordCount} words
              </span>
            </div>
          ) : (
            <div className="mt-0.5 text-[11px] text-muted">
              No entry yet · Click to write
            </div>
          )}
        </div>
      )}
    </Card>
  );
};
