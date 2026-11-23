import React from 'react';
import { Keyboard } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Modal } from './ui';

interface ShortcutRow {
  keys: string[];
  description: string;
}

const GLOBAL_SHORTCUTS: ShortcutRow[] = [
  { keys: ['Ctrl / Cmd', 'K'], description: 'Open Command Palette & global search' },
  { keys: ['Alt', 'S'], description: 'Toggle Quick Scratchpad drawer' },
  { keys: ['Ctrl / Cmd', '\\'], description: 'Toggle Zen distraction-free mode' },
  { keys: ['?'], description: 'Open keyboard shortcuts cheat sheet' },
  { keys: ['Esc'], description: 'Close active modal, drawer, or exit Zen mode' },
];

const NAV_CHORDS: ShortcutRow[] = [
  { keys: ['g', 't'], description: 'Go to Today Dashboard' },
  { keys: ['g', 'i'], description: 'Go to Inbox' },
  { keys: ['g', 'p'], description: 'Go to Projects' },
  { keys: ['g', 'k'], description: 'Go to Tasks' },
  { keys: ['g', 'c'], description: 'Go to Calendar' },
  { keys: ['g', 'd'], description: 'Go to Diary' },
  { keys: ['g', 'h'], description: 'Go to Habits & Goals' },
  { keys: ['g', 'f'], description: 'Go to Focus Studio' },
  { keys: ['g', 'n'], description: 'Go to Knowledge Base' },
  { keys: ['g', 'v'], description: 'Go to Data Vault' },
  { keys: ['g', 'a'], description: 'Go to Analytics & Review' },
  { keys: ['g', ','], description: 'Go to Settings' },
];

const EDITOR_SHORTCUTS: ShortcutRow[] = [
  { keys: ['/'], description: 'Open Markdown slash command menu' },
  { keys: ['[['], description: 'Autocomplete & insert Wiki-link to a note' },
];

export const ShortcutsModal: React.FC = () => {
  const { shortcutsOpen, setShortcutsOpen } = useApp();

  return (
    <Modal
      open={shortcutsOpen}
      onClose={() => setShortcutsOpen(false)}
      title={
        <span className="inline-flex items-center gap-2">
          <Keyboard className="w-4 h-4 text-accent" />
          <span>Keyboard Shortcuts</span>
        </span>
      }
      description="Navigate and capture without leaving your keyboard."
      size="lg"
    >
      <div className="space-y-6">
        <ShortcutSection title="Global Controls" rows={GLOBAL_SHORTCUTS} />
        <ShortcutSection
          title="Navigation Chords (press g, then second key)"
          rows={NAV_CHORDS}
          columns={2}
        />
        <ShortcutSection title="Markdown Editor" rows={EDITOR_SHORTCUTS} />
      </div>
    </Modal>
  );
};

const ShortcutSection: React.FC<{
  title: string;
  rows: ShortcutRow[];
  columns?: 1 | 2;
}> = ({ title, rows, columns = 1 }) => (
  <div>
    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-2.5">
      {title}
    </h3>
    <div
      className={
        columns === 2
          ? 'grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2'
          : 'space-y-2'
      }
    >
      {rows.map((row) => (
        <div
          key={row.description}
          className="flex items-center justify-between gap-3 py-1.5 border-b border-hairline/60 last:border-b-0"
        >
          <span className="text-xs text-ink/90">{row.description}</span>
          <span className="flex items-center gap-1 shrink-0">
            {row.keys.map((k, idx) => (
              <React.Fragment key={k}>
                {idx > 0 && <span className="text-[10px] text-muted">then</span>}
                <kbd className="px-1.5 py-0.5 text-[11px] font-mono rounded bg-sidebar border border-hairline text-ink">
                  {k}
                </kbd>
              </React.Fragment>
            ))}
          </span>
        </div>
      ))}
    </div>
  </div>
);
