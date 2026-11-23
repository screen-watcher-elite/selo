import React from 'react';
import {
  BarChart3,
  BookOpen,
  Calendar,
  CheckSquare,
  Database,
  Feather,
  FolderKanban,
  HelpCircle,
  Inbox,
  Lock,
  Maximize2,
  Minimize2,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  StickyNote,
  Sun,
  Target,
  Timer,
  X,
} from 'lucide-react';
import type { NavView } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { cn } from '../../lib/utils';

export interface SidebarProps {
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

interface NavItemDef {
  id: NavView;
  label: string;
  icon: React.ReactNode;
  shortcut?: string;
}

interface NavGroupDef {
  title: string;
  items: NavItemDef[];
}

const NAV_GROUPS: NavGroupDef[] = [
  {
    title: 'Core',
    items: [
      { id: 'today', label: 'Today', icon: <Sun className="w-4 h-4" />, shortcut: 'g t' },
      { id: 'inbox', label: 'Inbox', icon: <Inbox className="w-4 h-4" />, shortcut: 'g i' },
    ],
  },
  {
    title: 'Work',
    items: [
      { id: 'projects', label: 'Projects', icon: <FolderKanban className="w-4 h-4" />, shortcut: 'g p' },
      { id: 'tasks', label: 'Tasks', icon: <CheckSquare className="w-4 h-4" />, shortcut: 'g k' },
      { id: 'calendar', label: 'Calendar', icon: <Calendar className="w-4 h-4" />, shortcut: 'g c' },
    ],
  },
  {
    title: 'Reflect',
    items: [
      { id: 'diary', label: 'Diary', icon: <Feather className="w-4 h-4" />, shortcut: 'g d' },
      { id: 'habits', label: 'Habits & Goals', icon: <Target className="w-4 h-4" />, shortcut: 'g h' },
      { id: 'focus', label: 'Focus Studio', icon: <Timer className="w-4 h-4" />, shortcut: 'g f' },
    ],
  },
  {
    title: 'Data',
    items: [
      { id: 'knowledge', label: 'Knowledge Base', icon: <BookOpen className="w-4 h-4" />, shortcut: 'g n' },
      { id: 'vault', label: 'Data Vault', icon: <Database className="w-4 h-4" />, shortcut: 'g v' },
      { id: 'analytics', label: 'Analytics & Review', icon: <BarChart3 className="w-4 h-4" />, shortcut: 'g a' },
      { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" />, shortcut: 'g ,' },
    ],
  },
];

export const Sidebar: React.FC<SidebarProps> = ({
  mobileOpen = false,
  onCloseMobile,
}) => {
  const {
    activeView,
    navigate,
    settings,
    resolvedTheme,
    toggleTheme,
    zenMode,
    toggleZenMode,
    sidebarCollapsed,
    toggleSidebar,
    scratchpadOpen,
    setScratchpadOpen,
    setCommandPaletteOpen,
    setShortcutsOpen,
    lockApp,
    timer,
    inboxCount,
  } = useApp();

  const timerActive = timer.status === 'running' || timer.status === 'paused';

  const handleSelectNav = (id: NavView) => {
    navigate(id);
    onCloseMobile?.();
  };

  const renderRailContent = (isMobileDrawer: boolean) => {
    const collapsed = !isMobileDrawer && sidebarCollapsed;

    return (
      <div className="flex flex-col h-full bg-sidebar text-ink select-none">
        {/* Workspace Header */}
        <div
          className={cn(
            'flex items-center h-14 border-b border-hairline shrink-0',
            collapsed ? 'justify-center px-2' : 'justify-between px-3.5',
          )}
        >
          <button
            type="button"
            onClick={() => handleSelectNav('today')}
            className={cn(
              'flex items-center gap-2.5 min-w-0 text-left group',
              collapsed && 'justify-center',
            )}
            title="Self-Manage — Today"
          >
            <div className="w-7 h-7 rounded-lg bg-accent text-accent-fg flex items-center justify-center shrink-0 shadow-subtle">
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <path d="M6 7.5h12M6 12h8.5M6 16.5h5.5" />
                <circle cx="17.5" cy="16.5" r="1.7" fill="currentColor" stroke="none" />
              </svg>
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-sm font-semibold tracking-tight text-ink truncate leading-tight">
                  Self-Manage
                </div>
                <div className="text-[11px] text-muted truncate leading-tight">
                  {settings.userName || 'Workspace'}
                </div>
              </div>
            )}
          </button>

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation"
              className="p-1.5 rounded-lg text-muted hover:text-ink hover:bg-surface transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            !collapsed && (
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="p-1.5 rounded-lg text-muted hover:text-ink hover:bg-surface transition-colors"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        {/* Global Search Trigger */}
        <div className={cn('px-2.5 pt-3 pb-1 shrink-0', collapsed && 'px-2')}>
          <button
            type="button"
            onClick={() => {
              onCloseMobile?.();
              setCommandPaletteOpen(true);
            }}
            title="Search & Command Palette (Ctrl+K)"
            className={cn(
              'w-full flex items-center rounded-lg border border-hairline bg-surface/80 hover:bg-surface text-muted hover:text-ink transition-colors',
              collapsed ? 'justify-center h-9 px-0' : 'justify-between h-8 px-2.5 text-xs',
            )}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Search className="w-3.5 h-3.5 shrink-0" />
              {!collapsed && <span className="truncate">Search…</span>}
            </span>
            {!collapsed && (
              <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sidebar border border-hairline text-muted">
                Ctrl K
              </kbd>
            )}
          </button>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-2 space-y-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              {!collapsed && (
                <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted/80">
                  {group.title}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const isActive = activeView === item.id;
                  const showInboxBadge = item.id === 'inbox' && inboxCount > 0;
                  const showFocusDot = item.id === 'focus' && timerActive;
                  const showDiaryLock =
                    item.id === 'diary' &&
                    settings.diaryLocked &&
                    settings.pinEnabled;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectNav(item.id)}
                      title={collapsed ? item.label : `${item.label}${item.shortcut ? ` (${item.shortcut})` : ''}`}
                      className={cn(
                        'w-full relative flex items-center rounded-lg text-sm transition-colors group',
                        collapsed
                          ? 'justify-center h-9 px-0'
                          : 'justify-between h-8 px-2.5',
                        isActive
                          ? 'bg-accent-soft text-ink font-medium'
                          : 'text-muted hover:text-ink hover:bg-surface/70',
                      )}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={cn(
                            'shrink-0',
                            isActive ? 'text-accent' : 'text-muted group-hover:text-ink',
                          )}
                        >
                          {item.icon}
                        </span>
                        {!collapsed && (
                          <span className="truncate text-[13px]">{item.label}</span>
                        )}
                      </span>

                      {!collapsed && (
                        <span className="flex items-center gap-1.5 shrink-0">
                          {showDiaryLock && (
                            <Lock className="w-3 h-3 text-muted/80" />
                          )}
                          {showFocusDot && (
                            <span
                              className={cn(
                                'w-2 h-2 rounded-full',
                                timer.status === 'running'
                                  ? 'bg-emerald-500 animate-pulse'
                                  : 'bg-amber-500',
                              )}
                            />
                          )}
                          {showInboxBadge && (
                            <span className="px-1.5 py-0.5 min-w-[18px] text-center rounded-full bg-accent text-accent-fg text-[10px] font-semibold tabular-nums leading-none">
                              {inboxCount > 99 ? '99+' : inboxCount}
                            </span>
                          )}
                        </span>
                      )}

                      {collapsed && showInboxBadge && (
                        <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-accent" />
                      )}
                      {collapsed && showFocusDot && (
                        <span
                          className={cn(
                            'absolute bottom-1 right-1 w-2 h-2 rounded-full',
                            timer.status === 'running'
                              ? 'bg-emerald-500 animate-pulse'
                              : 'bg-amber-500',
                          )}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom Utility Actions */}
        <div className="border-t border-hairline p-2 shrink-0">
          {collapsed ? (
            <div className="flex flex-col items-center gap-1">
              <RailIconBtn
                label="Expand sidebar"
                onClick={toggleSidebar}
              >
                <PanelLeftOpen className="w-4 h-4" />
              </RailIconBtn>
              <RailIconBtn
                label="Quick Scratchpad (Alt+S)"
                active={scratchpadOpen}
                onClick={() => setScratchpadOpen(!scratchpadOpen)}
              >
                <StickyNote className="w-4 h-4" />
              </RailIconBtn>
              <RailIconBtn
                label={`Switch to ${resolvedTheme === 'dark' ? 'Warm Paper Light' : 'Obsidian Dark'}`}
                onClick={toggleTheme}
              >
                {resolvedTheme === 'dark' ? (
                  <Sun className="w-4 h-4" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </RailIconBtn>
              <RailIconBtn
                label="Zen Mode (Ctrl+\\)"
                active={zenMode}
                onClick={toggleZenMode}
              >
                {zenMode ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </RailIconBtn>
              {settings.pinEnabled && (
                <RailIconBtn label="Lock Workspace" onClick={lockApp}>
                  <Lock className="w-4 h-4" />
                </RailIconBtn>
              )}
              <RailIconBtn
                label="Keyboard Shortcuts (?)"
                onClick={() => setShortcutsOpen(true)}
              >
                <HelpCircle className="w-4 h-4" />
              </RailIconBtn>
            </div>
          ) : (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  onCloseMobile?.();
                  setScratchpadOpen(!scratchpadOpen);
                }}
                className={cn(
                  'w-full flex items-center justify-between px-2.5 h-8 rounded-lg text-xs font-medium transition-colors',
                  scratchpadOpen
                    ? 'bg-accent-soft text-accent'
                    : 'text-muted hover:text-ink hover:bg-surface/70',
                )}
              >
                <span className="flex items-center gap-2">
                  <StickyNote className="w-3.5 h-3.5" />
                  <span>Quick Scratchpad</span>
                </span>
                <kbd className="text-[10px] font-mono text-muted">Alt+S</kbd>
              </button>

              <div className="flex items-center justify-between gap-1 px-1">
                <RailIconBtn
                  label={
                    resolvedTheme === 'dark'
                      ? 'Switch to Warm Paper Light'
                      : 'Switch to Obsidian Dark'
                  }
                  onClick={toggleTheme}
                >
                  {resolvedTheme === 'dark' ? (
                    <Sun className="w-4 h-4" />
                  ) : (
                    <Moon className="w-4 h-4" />
                  )}
                </RailIconBtn>

                <RailIconBtn
                  label="Zen Mode (Ctrl+\\)"
                  active={zenMode}
                  onClick={toggleZenMode}
                >
                  {zenMode ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </RailIconBtn>

                {settings.pinEnabled && (
                  <RailIconBtn label="Lock Workspace Now" onClick={lockApp}>
                    <Lock className="w-4 h-4" />
                  </RailIconBtn>
                )}

                <RailIconBtn
                  label="Keyboard Shortcuts (?)"
                  onClick={() => {
                    onCloseMobile?.();
                    setShortcutsOpen(true);
                  }}
                >
                  <HelpCircle className="w-4 h-4" />
                </RailIconBtn>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Rail */}
      <aside
        className={cn(
          'hidden md:flex flex-col shrink-0 border-r border-hairline h-screen sticky top-0 transition-[width] duration-200',
          sidebarCollapsed ? 'w-[56px]' : 'w-[240px]',
        )}
      >
        {renderRailContent(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 w-[260px] max-w-[85vw] h-full border-r border-hairline shadow-popover">
            {renderRailContent(true)}
          </aside>
        </div>
      )}
    </>
  );
};

const RailIconBtn: React.FC<{
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ label, active, onClick, children }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    onClick={onClick}
    className={cn(
      'h-8 w-8 inline-flex items-center justify-center rounded-lg transition-colors',
      active
        ? 'bg-accent-soft text-accent'
        : 'text-muted hover:text-ink hover:bg-surface',
    )}
  >
    {children}
  </button>
);
