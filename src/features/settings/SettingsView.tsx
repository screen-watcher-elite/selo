import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Database,
  Download,
  FileText,
  HardDrive,
  KeyRound,
  Lock,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  Shield,
  Sun,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import type {
  AccentColor,
  AppSettings,
  DensityMode,
  ThemeMode,
} from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { cn, formatBytes, todayStr } from '../../lib/utils';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Input,
} from '../../components/ui';

const THEME_OPTIONS: Array<{
  id: ThemeMode;
  label: string;
  description: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'light',
    label: 'Light — Warm Paper',
    description: 'Warm archival canvas (#FAF9F6)',
    icon: <Sun className="w-4 h-4" />,
  },
  {
    id: 'dark',
    label: 'Dark — Obsidian',
    description: 'Low-glare matte charcoal (#0F0F10)',
    icon: <Moon className="w-4 h-4" />,
  },
  {
    id: 'system',
    label: 'System',
    description: 'Matches OS appearance automatically',
    icon: <Monitor className="w-4 h-4" />,
  },
];

const ACCENT_SWATCHES: Array<{
  id: AccentColor;
  label: string;
  lightHex: string;
  darkHex: string;
}> = [
  { id: 'ink', label: 'Ink', lightHex: '#191918', darkHex: '#F2F2F0' },
  { id: 'sage', label: 'Sage', lightHex: '#3B6E52', darkHex: '#6BB089' },
  {
    id: 'terracotta',
    label: 'Terracotta',
    lightHex: '#B85A3A',
    darkHex: '#DF7D5B',
  },
  { id: 'cobalt', label: 'Cobalt', lightHex: '#2D5DA8', darkHex: '#699BF2' },
  { id: 'amber', label: 'Amber', lightHex: '#A8711A', darkHex: '#DF9F3B' },
];

const DENSITY_OPTIONS: Array<{
  id: DensityMode;
  label: string;
  description: string;
}> = [
  {
    id: 'comfortable',
    label: 'Comfortable',
    description: 'Airy spacing and relaxed padding',
  },
  {
    id: 'compact',
    label: 'Compact',
    description: 'Higher information density',
  },
];

export const SettingsView: React.FC = () => {
  const {
    settings,
    resolvedTheme,
    refreshSettings,
    updateSettings,
    lockApp,
    toast,
    triggerRefresh,
  } = useApp();

  // Profile & Focus form states
  const [userName, setUserName] = useState(settings.userName);
  const [savingProfile, setSavingProfile] = useState(false);

  const [pomodoroMinutes, setPomodoroMinutes] = useState(
    String(settings.pomodoroMinutes),
  );
  const [shortBreakMinutes, setShortBreakMinutes] = useState(
    String(settings.shortBreakMinutes),
  );
  const [longBreakMinutes, setLongBreakMinutes] = useState(
    String(settings.longBreakMinutes),
  );
  const [savingFocus, setSavingFocus] = useState(false);

  // PIN management state
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [disablePinInput, setDisablePinInput] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  // Data Sovereignty actions
  const [refreshingStats, setRefreshingStats] = useState(false);
  const [exportingJson, setExportingJson] = useState(false);
  const [exportingMd, setExportingMd] = useState(false);
  const [pendingRestorePayload, setPendingRestorePayload] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [pendingRestoreName, setPendingRestoreName] = useState('');
  const [restoringBackup, setRestoringBackup] = useState(false);

  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resettingDemo, setResettingDemo] = useState(false);
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void refreshSettings();
  }, [refreshSettings]);

  useEffect(() => {
    setUserName(settings.userName);
    setPomodoroMinutes(String(settings.pomodoroMinutes));
    setShortBreakMinutes(String(settings.shortBreakMinutes));
    setLongBreakMinutes(String(settings.longBreakMinutes));
  }, [
    settings.longBreakMinutes,
    settings.pomodoroMinutes,
    settings.shortBreakMinutes,
    settings.userName,
  ]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = userName.trim();
    if (!cleaned) {
      toast('Profile name cannot be empty', 'warning');
      return;
    }
    setSavingProfile(true);
    try {
      await updateSettings({ userName: cleaned });
      toast('Profile name updated', 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to update profile',
        'error',
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveFocusDefaults = async (e: React.FormEvent) => {
    e.preventDefault();
    const pomo = Math.round(Number(pomodoroMinutes));
    const shortB = Math.round(Number(shortBreakMinutes));
    const longB = Math.round(Number(longBreakMinutes));
    if (
      !Number.isFinite(pomo) ||
      pomo < 1 ||
      pomo > 180 ||
      !Number.isFinite(shortB) ||
      shortB < 1 ||
      shortB > 60 ||
      !Number.isFinite(longB) ||
      longB < 1 ||
      longB > 90
    ) {
      toast('Enter valid focus durations (Pomodoro 1–180m, breaks 1–90m)', 'warning');
      return;
    }
    setSavingFocus(true);
    try {
      await updateSettings({
        pomodoroMinutes: pomo,
        shortBreakMinutes: shortB,
        longBreakMinutes: longB,
      });
      toast('Focus timer defaults saved', 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to save focus defaults',
        'error',
      );
    } finally {
      setSavingFocus(false);
    }
  };

  const handleSetOrChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    const pin = newPin.trim();
    if (!/^\d{4,8}$/.test(pin)) {
      toast('PIN must be 4 to 8 digits', 'warning');
      return;
    }
    if (pin !== confirmPin.trim()) {
      toast('PIN confirmation does not match', 'warning');
      return;
    }
    if (settings.pinEnabled && !currentPin.trim()) {
      toast('Enter your current PIN to change it', 'warning');
      return;
    }

    setSavingPin(true);
    try {
      await api.post<{ pinEnabled: boolean }>('/api/settings/pin', {
        action: 'set',
        pin,
        ...(settings.pinEnabled ? { currentPin: currentPin.trim() } : {}),
      });
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      await refreshSettings();
      toast(
        settings.pinEnabled ? 'Workspace PIN updated' : 'Workspace PIN enabled',
        'success',
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to update PIN', 'error');
    } finally {
      setSavingPin(false);
    }
  };

  const handleDisablePin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cur = disablePinInput.trim();
    if (!cur) {
      toast('Enter your current PIN to disable lock', 'warning');
      return;
    }
    setSavingPin(true);
    try {
      await api.post<{ pinEnabled: boolean }>('/api/settings/pin', {
        action: 'disable',
        currentPin: cur,
        pin: cur,
      });
      setDisablePinInput('');
      await refreshSettings();
      toast('PIN lock disabled', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Incorrect PIN', 'error');
    } finally {
      setSavingPin(false);
    }
  };

  const handleRefreshStats = async () => {
    setRefreshingStats(true);
    try {
      await refreshSettings();
    } finally {
      setRefreshingStats(false);
    }
  };

  const handleExportJsonBackup = async () => {
    setExportingJson(true);
    try {
      const payload = await api.get<unknown>('/api/settings/backup/export');
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `self-manage-backup-${todayStr()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast('Full JSON backup exported', 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to export JSON backup',
        'error',
      );
    } finally {
      setExportingJson(false);
    }
  };

  const handleSelectBackupFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        parsed.version !== 1 ||
        !parsed.tables ||
        typeof parsed.tables !== 'object'
      ) {
        toast('Invalid backup file format (expected version 1 backup)', 'error');
        return;
      }
      setPendingRestorePayload(parsed);
      setPendingRestoreName(file.name);
    } catch {
      toast('Unable to parse backup JSON file', 'error');
    } finally {
      if (restoreInputRef.current) restoreInputRef.current.value = '';
    }
  };

  const handleConfirmRestoreBackup = async () => {
    if (!pendingRestorePayload) return;
    setRestoringBackup(true);
    try {
      await api.post<{ restored: boolean; settings: AppSettings }>(
        '/api/settings/backup/import',
        pendingRestorePayload,
      );
      setPendingRestorePayload(null);
      setPendingRestoreName('');
      await refreshSettings();
      triggerRefresh();
      toast('Workspace restored from backup', 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to restore JSON backup',
        'error',
      );
    } finally {
      setRestoringBackup(false);
    }
  };

  const handleExportMarkdown = async () => {
    setExportingMd(true);
    try {
      const res = await api.get<
        | { diaryMarkdown?: string; combinedMarkdown?: string }
        | string
      >('/api/settings/export/markdown');
      const mdText =
        typeof res === 'string'
          ? res
          : res.combinedMarkdown || res.diaryMarkdown || '';
      const blob = new Blob([mdText], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `self-manage-markdown-${todayStr()}.md`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast('Diary & Notes exported as Markdown', 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to export Markdown',
        'error',
      );
    } finally {
      setExportingMd(false);
    }
  };

  const handleResetDemo = async () => {
    setResettingDemo(true);
    try {
      await api.post('/api/settings/demo/reset');
      setResetDialogOpen(false);
      await refreshSettings();
      triggerRefresh();
      toast('Sample workspace data restored', 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to reset sample data',
        'error',
      );
    } finally {
      setResettingDemo(false);
    }
  };

  const handleClearAll = async () => {
    setClearingAll(true);
    try {
      await api.post('/api/settings/demo/clear');
      setClearDialogOpen(false);
      await refreshSettings();
      triggerRefresh();
      toast('All workspace data cleared', 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to clear workspace data',
        'error',
      );
    } finally {
      setClearingAll(false);
    }
  };

  const stats = settings.storageStats;

  const statItems = stats
    ? [
        { label: 'Projects', count: stats.counts.projects },
        { label: 'Milestones', count: stats.counts.milestones },
        { label: 'Tasks', count: stats.counts.tasks },
        { label: 'Diary Entries', count: stats.counts.diaryEntries },
        { label: 'Notes', count: stats.counts.notes },
        { label: 'Collections', count: stats.counts.collections },
        { label: 'Table Rows', count: stats.counts.collectionRows },
        { label: 'Bookmarks', count: stats.counts.bookmarks },
        { label: 'Snippets', count: stats.counts.snippets },
        { label: 'Files', count: stats.counts.files },
        { label: 'Habits', count: stats.counts.habits },
        { label: 'Goals', count: stats.counts.goals },
        { label: 'Focus Sessions', count: stats.counts.focusSessions },
        { label: 'Calendar Events', count: stats.counts.calendarEvents },
        { label: 'Inbox Items', count: stats.counts.inboxItems },
      ]
    : [];

  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-ink tracking-tight">
          Settings
        </h1>
        <p className="text-xs text-muted mt-0.5">
          Personalize appearance, focus defaults, local privacy lock, and data sovereignty.
        </p>
      </div>

      {/* 1. Profile */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
              <User className="w-4 h-4" />
            </div>
            <div>
              <CardTitle>Profile</CardTitle>
              <CardDescription>
                Used for your daily greeting and workspace identity.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => void handleSaveProfile(e)}
            className="flex flex-wrap items-end gap-3"
          >
            <div className="w-72 max-w-full">
              <Input
                label="Display Name"
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                placeholder="Your name"
              />
            </div>
            <Button
              type="submit"
              size="md"
              loading={savingProfile}
              disabled={userName.trim() === settings.userName}
            >
              Save Name
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* 2. Appearance */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
              <Palette className="w-4 h-4" />
            </div>
            <div>
              <CardTitle>Appearance</CardTitle>
              <CardDescription>
                Warm Paper light, Obsidian dark, accent palette, and layout density.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Theme */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-ink">Theme</span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {THEME_OPTIONS.map((opt) => {
                const active = settings.theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void updateSettings({ theme: opt.id })}
                    className={cn(
                      'text-left rounded-xl border p-3 transition-colors flex items-start gap-3',
                      active
                        ? 'border-accent bg-accent-soft/55'
                        : 'border-hairline bg-surface hover:bg-sidebar/50',
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 shrink-0',
                        active ? 'text-accent' : 'text-muted',
                      )}
                    >
                      {opt.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-ink">
                        {opt.label}
                      </div>
                      <div className="text-[11px] text-muted mt-0.5">
                        {opt.description}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5 Accent Color Swatches */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-ink">Accent Color</span>
            <div className="flex flex-wrap items-center gap-2.5">
              {ACCENT_SWATCHES.map((swatch) => {
                const active = settings.accent === swatch.id;
                const hex =
                  resolvedTheme === 'dark' ? swatch.darkHex : swatch.lightHex;
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    onClick={() => void updateSettings({ accent: swatch.id })}
                    className={cn(
                      'inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-medium transition-all',
                      active
                        ? 'border-accent bg-accent-soft/65 text-ink ring-2 ring-accent/20'
                        : 'border-hairline bg-surface text-muted hover:text-ink hover:bg-sidebar/50',
                    )}
                  >
                    <span
                      className="w-4 h-4 rounded-full border border-black/15 dark:border-white/20 flex items-center justify-center shrink-0"
                      style={{ backgroundColor: hex }}
                    >
                      {active && (
                        <Check className="w-2.5 h-2.5 text-white mix-blend-difference" />
                      )}
                    </span>
                    <span>{swatch.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Density */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-ink">Density</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-lg">
              {DENSITY_OPTIONS.map((opt) => {
                const active = settings.density === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void updateSettings({ density: opt.id })}
                    className={cn(
                      'text-left rounded-xl border px-3.5 py-2.5 transition-colors',
                      active
                        ? 'border-accent bg-accent-soft/55'
                        : 'border-hairline bg-surface hover:bg-sidebar/50',
                    )}
                  >
                    <div className="text-xs font-semibold text-ink">
                      {opt.label}
                    </div>
                    <div className="text-[11px] text-muted mt-0.5">
                      {opt.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 3. Focus Defaults */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <CardTitle>Focus Timer Defaults</CardTitle>
              <CardDescription>
                Default interval durations (in minutes) used by the persistent Focus Studio timer.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => void handleSaveFocusDefaults(e)}
            className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <Input
              label="Pomodoro (min)"
              type="number"
              min={1}
              max={180}
              value={pomodoroMinutes}
              onChange={(e) => setPomodoroMinutes(e.target.value)}
            />
            <Input
              label="Short Break (min)"
              type="number"
              min={1}
              max={60}
              value={shortBreakMinutes}
              onChange={(e) => setShortBreakMinutes(e.target.value)}
            />
            <Input
              label="Long Break (min)"
              type="number"
              min={1}
              max={90}
              value={longBreakMinutes}
              onChange={(e) => setLongBreakMinutes(e.target.value)}
            />
            <div>
              <Button type="submit" loading={savingFocus} className="w-full sm:w-auto">
                Save Durations
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* 4. Privacy & PIN Lock */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <CardTitle>Privacy & PIN Lock</CardTitle>
              <CardDescription>
                Protect your local workspace and private journal entries with a 4–8 digit PIN.
              </CardDescription>
            </div>
          </div>
          <Badge variant={settings.pinEnabled ? 'success' : 'muted'}>
            {settings.pinEnabled ? 'PIN Active' : 'No PIN Set'}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* Diary Lock Toggle + Lock Now */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-sidebar/40 p-3.5">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.diaryLocked}
                onChange={(e) =>
                  void updateSettings({ diaryLocked: e.target.checked })
                }
                className="rounded border-hairline accent-current"
              />
              <div>
                <div className="text-xs font-medium text-ink">
                  Require unlock for Diary access
                </div>
                <div className="text-[11px] text-muted">
                  Adds an extra privacy guard around your personal journal view.
                </div>
              </div>
            </label>

            <Button
              size="sm"
              variant="outline"
              leftIcon={<Lock className="w-3.5 h-3.5" />}
              onClick={() => {
                if (!settings.pinEnabled) {
                  toast('Set a 4–8 digit PIN below first to lock with a passcode', 'warning');
                  return;
                }
                lockApp();
              }}
            >
              Lock Workspace Now
            </Button>
          </div>

          {/* Enable or Change PIN */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <form
              onSubmit={(e) => void handleSetOrChangePin(e)}
              className="rounded-xl border border-hairline p-4 space-y-3"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                <KeyRound className="w-3.5 h-3.5 text-muted" />
                {settings.pinEnabled ? 'Change Workspace PIN' : 'Enable Workspace PIN'}
              </div>

              {settings.pinEnabled && (
                <Input
                  label="Current PIN"
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value)}
                  placeholder="Enter current PIN"
                />
              )}

              <Input
                label="New PIN (4–8 digits)"
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder="••••"
              />
              <Input
                label="Confirm New PIN"
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value)}
                placeholder="••••"
              />
              <Button type="submit" size="sm" loading={savingPin}>
                {settings.pinEnabled ? 'Update PIN' : 'Enable PIN'}
              </Button>
            </form>

            {/* Disable PIN */}
            {settings.pinEnabled && (
              <form
                onSubmit={(e) => void handleDisablePin(e)}
                className="rounded-xl border border-hairline p-4 space-y-3 flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-ink">
                    Disable PIN Lock
                  </div>
                  <p className="text-xs text-muted leading-relaxed">
                    Verify your current PIN to remove the workspace lock screen.
                  </p>
                  <Input
                    label="Current PIN"
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={disablePinInput}
                    onChange={(e) => setDisablePinInput(e.target.value)}
                    placeholder="Enter current PIN"
                  />
                </div>
                <div>
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    loading={savingPin}
                  >
                    Disable PIN Lock
                  </Button>
                </div>
              </form>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 5. Data Sovereignty & Storage */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <CardTitle>Data Sovereignty & Local Storage</CardTitle>
              <CardDescription>
                Everything lives in your local SQLite database and disk uploads folder. Export, restore, or reset anytime.
              </CardDescription>
            </div>
          </div>
          <Button
            size="sm"
            variant="ghost"
            leftIcon={
              <RefreshCw
                className={cn('w-3.5 h-3.5', refreshingStats && 'animate-spin')}
              />
            }
            onClick={() => void handleRefreshStats()}
          >
            Refresh
          </Button>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Storage Footprint */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-hairline bg-sidebar/40 p-3.5">
              <div className="flex items-center gap-1.5 text-xs text-muted">
                <Database className="w-3.5 h-3.5" />
                SQLite Database
              </div>
              <div className="text-lg font-semibold text-ink tabular-nums mt-1">
                {stats ? formatBytes(stats.dbSizeBytes) : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-hairline bg-sidebar/40 p-3.5">
              <div className="flex items-center gap-1.5 text-xs text-muted">
                <HardDrive className="w-3.5 h-3.5" />
                Vault File Uploads
              </div>
              <div className="text-lg font-semibold text-ink tabular-nums mt-1">
                {stats ? formatBytes(stats.uploadsSizeBytes) : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-hairline bg-sidebar/40 p-3.5">
              <div className="text-xs text-muted">Total Local Footprint</div>
              <div className="text-lg font-semibold text-ink tabular-nums mt-1">
                {stats
                  ? formatBytes(stats.dbSizeBytes + stats.uploadsSizeBytes)
                  : '—'}
              </div>
            </div>
          </div>

          {/* Record Counts Grid */}
          {statItems.length > 0 && (
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {statItems.map((item) => (
                <div
                  key={item.label}
                  className="rounded-lg border border-hairline px-2.5 py-2 bg-surface"
                >
                  <div className="text-[11px] text-muted truncate">
                    {item.label}
                  </div>
                  <div className="text-sm font-semibold text-ink tabular-nums mt-0.5">
                    {item.count}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Export / Import Actions */}
          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-hairline">
            <Button
              size="sm"
              variant="primary"
              loading={exportingJson}
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={() => void handleExportJsonBackup()}
            >
              Export Full JSON Backup
            </Button>

            <input
              ref={restoreInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => void handleSelectBackupFile(e)}
            />
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Upload className="w-3.5 h-3.5" />}
              onClick={() => restoreInputRef.current?.click()}
            >
              Restore JSON Backup
            </Button>

            <Button
              size="sm"
              variant="outline"
              loading={exportingMd}
              leftIcon={<FileText className="w-3.5 h-3.5" />}
              onClick={() => void handleExportMarkdown()}
            >
              Export Diary & Notes (.md)
            </Button>
          </div>

          {/* Sample Data Reset / Clear */}
          <div className="rounded-xl border border-hairline bg-sidebar/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-ink">
                Sample Data & Reset
              </div>
              <div className="text-[11px] text-muted mt-0.5">
                Restore realistic demo records or wipe everything for a fresh blank slate.
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                onClick={() => setResetDialogOpen(true)}
              >
                Reset Sample Data
              </Button>
              <Button
                size="sm"
                variant="danger"
                leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                onClick={() => setClearDialogOpen(true)}
              >
                Clear All Data
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Restore Backup Confirm */}
      <ConfirmDialog
        open={pendingRestorePayload !== null}
        onClose={() => {
          setPendingRestorePayload(null);
          setPendingRestoreName('');
        }}
        onConfirm={handleConfirmRestoreBackup}
        loading={restoringBackup}
        variant="primary"
        title="Restore workspace from JSON backup?"
        description={`Importing "${pendingRestoreName}" will replace all current tables and settings with the contents of this backup file.`}
        confirmLabel="Restore Backup"
      />

      {/* Reset Sample Data Confirm */}
      <ConfirmDialog
        open={resetDialogOpen}
        onClose={() => setResetDialogOpen(false)}
        onConfirm={handleResetDemo}
        loading={resettingDemo}
        variant="primary"
        title="Reset sample data?"
        description="This will replace current records with the curated Personal OS sample projects, tasks, notes, diary entries, and collections."
        confirmLabel="Reset Sample Data"
      />

      {/* Clear All Data Confirm */}
      <ConfirmDialog
        open={clearDialogOpen}
        onClose={() => setClearDialogOpen(false)}
        onConfirm={handleClearAll}
        loading={clearingAll}
        variant="danger"
        title="Clear all workspace data?"
        description="This permanently removes all tasks, projects, diary entries, notes, collections, bookmarks, snippets, habits, goals, focus sessions, and inbox items. Export a JSON backup first if you want to keep a copy."
        confirmLabel="Clear All Data"
      />
    </div>
  );
};
