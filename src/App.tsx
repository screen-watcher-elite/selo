import React, { useEffect, useRef, useState } from 'react';
import { Lock, Menu, Minimize2, Search, ShieldCheck, StickyNote } from 'lucide-react';
import type { NavView } from '../shared/types';
import { AppProvider, useApp } from './context/AppContext';
import { api } from './lib/api';
import { cn } from './lib/utils';
import { Button, Input } from './components/ui';
import { Sidebar } from './components/layout/Sidebar';
import { CommandPalette } from './components/CommandPalette';
import { ShortcutsModal } from './components/ShortcutsModal';
import { PinLockScreen } from './components/PinLockScreen';

import { TodayView } from './features/dashboard/TodayView';
import { InboxView } from './features/inbox/InboxView';
import { QuickScratchpadDrawer } from './features/inbox/QuickScratchpadDrawer';
import { ProjectsView } from './features/projects/ProjectsView';
import { TasksView } from './features/tasks/TasksView';
import { CalendarView } from './features/calendar/CalendarView';
import { DiaryView } from './features/diary/DiaryView';
import { HabitsGoalsView } from './features/habits/HabitsGoalsView';
import { FocusStudioView } from './features/focus/FocusStudioView';
import { FloatingMiniTimer } from './features/focus/FloatingMiniTimer';
import { KnowledgeBaseView } from './features/knowledge/KnowledgeBaseView';
import { DataVaultView } from './features/vault/DataVaultView';
import { AnalyticsReviewView } from './features/analytics/AnalyticsReviewView';
import { SettingsView } from './features/settings/SettingsView';

const VIEW_LABELS: Record<NavView, string> = {
  today: 'Today',
  inbox: 'Inbox',
  projects: 'Projects',
  tasks: 'Tasks',
  calendar: 'Calendar',
  diary: 'Diary',
  habits: 'Habits & Goals',
  focus: 'Focus Studio',
  knowledge: 'Knowledge Base',
  vault: 'Data Vault',
  analytics: 'Analytics & Review',
  settings: 'Settings',
};

const CHORD_MAP: Record<string, NavView> = {
  t: 'today',
  i: 'inbox',
  p: 'projects',
  k: 'tasks',
  c: 'calendar',
  d: 'diary',
  h: 'habits',
  f: 'focus',
  n: 'knowledge',
  v: 'vault',
  a: 'analytics',
  ',': 'settings',
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

const DiaryPrivacyGate: React.FC<{ onUnlocked: () => void }> = ({
  onUnlocked,
}) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin.trim() || verifying) return;
    setVerifying(true);
    setError(null);
    try {
      const res = await api.post<{ valid?: boolean; ok?: boolean }>(
        '/api/settings/verify-pin',
        { pin: pin.trim() },
      );
      if (res?.valid ?? res?.ok) {
        onUnlocked();
      } else {
        setError('Incorrect PIN. Please try again.');
        setPin('');
      }
    } catch {
      setError('Unable to verify PIN right now.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <form
        onSubmit={(e) => void handleVerify(e)}
        className="w-full max-w-sm rounded-2xl bg-surface border border-hairline shadow-card p-6 space-y-4 text-center"
      >
        <div className="mx-auto w-10 h-10 rounded-full bg-accent-soft text-accent flex items-center justify-center">
          <Lock className="w-4 h-4" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-ink">Diary Protected</h2>
          <p className="text-xs text-muted mt-1">
            Enter your workspace PIN to view personal journal entries.
          </p>
        </div>
        <Input
          type="password"
          inputMode="numeric"
          autoFocus
          value={pin}
          onChange={(e) => {
            setPin(e.target.value);
            setError(null);
          }}
          placeholder="Enter 4–8 digit PIN"
          error={error ?? undefined}
        />
        <Button
          type="submit"
          variant="primary"
          className="w-full"
          loading={verifying}
          leftIcon={<ShieldCheck className="w-4 h-4" />}
        >
          Unlock Diary
        </Button>
      </form>
    </div>
  );
};

const WorkspaceShell: React.FC = () => {
  const {
    activeView,
    navigate,
    settings,
    zenMode,
    toggleZenMode,
    scratchpadOpen,
    setScratchpadOpen,
    commandPaletteOpen,
    setCommandPaletteOpen,
    shortcutsOpen,
    setShortcutsOpen,
    isLocked,
    inboxCount,
  } = useApp();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [diaryUnlocked, setDiaryUnlocked] = useState(false);

  const gPendingRef = useRef(false);
  const gTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Re-lock Diary when workspace locks or diaryLocked is turned on
  useEffect(() => {
    if (isLocked || settings.diaryLocked) {
      setDiaryUnlocked(false);
    }
  }, [isLocked, settings.diaryLocked]);

  // Global keyboard shortcuts & 'g' navigation chords
  useEffect(() => {
    const clearChord = () => {
      gPendingRef.current = false;
      if (gTimeoutRef.current) {
        clearTimeout(gTimeoutRef.current);
        gTimeoutRef.current = null;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isLocked) return;

      const mod = e.ctrlKey || e.metaKey;
      const keyLower = e.key.toLowerCase();

      // Ctrl/Cmd + K -> Command Palette
      if (mod && keyLower === 'k') {
        e.preventDefault();
        clearChord();
        setCommandPaletteOpen(!commandPaletteOpen);
        return;
      }

      // Ctrl/Cmd + \ -> Zen Mode
      if (mod && e.key === '\\') {
        e.preventDefault();
        clearChord();
        toggleZenMode();
        return;
      }

      // Alt + S -> Quick Scratchpad
      if (e.altKey && !mod && keyLower === 's') {
        e.preventDefault();
        clearChord();
        setScratchpadOpen(!scratchpadOpen);
        return;
      }

      // Ignore remaining shortcuts while typing inside inputs/editors
      if (isEditableElement(e.target)) {
        return;
      }

      // Exit Zen mode on Escape when no dialog is open
      if (
        e.key === 'Escape' &&
        zenMode &&
        !commandPaletteOpen &&
        !shortcutsOpen &&
        !scratchpadOpen &&
        !document.querySelector('[role="dialog"]')
      ) {
        e.preventDefault();
        toggleZenMode();
        return;
      }

      // '?' -> Shortcuts cheat sheet
      if (e.key === '?' && !mod && !e.altKey) {
        e.preventDefault();
        clearChord();
        setShortcutsOpen(!shortcutsOpen);
        return;
      }

      if (mod || e.altKey) return;

      // Second key of 'g + <key>' chord
      if (gPendingRef.current) {
        const targetView = CHORD_MAP[keyLower];
        clearChord();
        if (targetView) {
          e.preventDefault();
          navigate(targetView);
        }
        return;
      }

      // Initiate 'g' chord
      if (keyLower === 'g' && !e.shiftKey) {
        gPendingRef.current = true;
        gTimeoutRef.current = setTimeout(() => {
          gPendingRef.current = false;
          gTimeoutRef.current = null;
        }, 900);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      clearChord();
    };
  }, [
    commandPaletteOpen,
    isLocked,
    navigate,
    scratchpadOpen,
    setCommandPaletteOpen,
    setScratchpadOpen,
    setShortcutsOpen,
    shortcutsOpen,
    toggleZenMode,
    zenMode,
  ]);

  const renderActiveView = () => {
    switch (activeView) {
      case 'today':
        return <TodayView />;
      case 'inbox':
        return <InboxView />;
      case 'projects':
        return <ProjectsView />;
      case 'tasks':
        return <TasksView />;
      case 'calendar':
        return <CalendarView />;
      case 'diary':
        if (settings.diaryLocked && settings.pinEnabled && !diaryUnlocked) {
          return (
            <DiaryPrivacyGate onUnlocked={() => setDiaryUnlocked(true)} />
          );
        }
        return <DiaryView />;
      case 'habits':
        return <HabitsGoalsView />;
      case 'focus':
        return <FocusStudioView />;
      case 'knowledge':
        return <KnowledgeBaseView />;
      case 'vault':
        return <DataVaultView />;
      case 'analytics':
        return <AnalyticsReviewView />;
      case 'settings':
        return <SettingsView />;
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col md:flex-row">
      {!zenMode && (
        <Sidebar
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
        />
      )}

      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Compact Mobile Top Header */}
        {!zenMode && (
          <header className="md:hidden sticky top-0 z-30 h-12 px-3 border-b border-hairline bg-canvas/95 backdrop-blur-sm flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation"
                className="h-8 w-8 rounded-lg flex items-center justify-center text-muted hover:text-ink hover:bg-sidebar transition-colors"
              >
                <Menu className="w-4 h-4" />
              </button>
              <span className="text-sm font-semibold text-ink truncate">
                {VIEW_LABELS[activeView]}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCommandPaletteOpen(true)}
                aria-label="Search workspace"
                className="h-8 w-8 rounded-lg flex items-center justify-center text-muted hover:text-ink hover:bg-sidebar transition-colors"
              >
                <Search className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setScratchpadOpen(true)}
                aria-label="Quick Scratchpad"
                className="relative h-8 w-8 rounded-lg flex items-center justify-center text-muted hover:text-ink hover:bg-sidebar transition-colors"
              >
                <StickyNote className="w-4 h-4" />
                {inboxCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-accent" />
                )}
              </button>
            </div>
          </header>
        )}

        {/* Main Workspace Canvas */}
        <main
          className={cn(
            'flex-1 min-w-0 w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6',
            zenMode ? 'max-w-5xl' : 'max-w-[1440px]',
          )}
        >
          {renderActiveView()}
        </main>
      </div>

      {/* Floating Exit Zen Mode Pill */}
      {zenMode && (
        <button
          type="button"
          onClick={toggleZenMode}
          className="fixed top-3 right-4 z-40 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface/90 backdrop-blur-sm border border-hairline shadow-card text-xs font-medium text-muted hover:text-ink transition-colors"
          title="Exit Zen Mode (Ctrl+\)"
        >
          <Minimize2 className="w-3.5 h-3.5" />
          <span>Exit Zen</span>
        </button>
      )}

      <QuickScratchpadDrawer />
      <FloatingMiniTimer />
      <CommandPalette />
      <ShortcutsModal />
      {isLocked && <PinLockScreen />}
    </div>
  );
};

export function App() {
  return (
    <AppProvider>
      <WorkspaceShell />
    </AppProvider>
  );
}

export default App;
