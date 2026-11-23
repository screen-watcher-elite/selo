import React, { useMemo, useRef, useState } from 'react';
import {
  Bold,
  CheckSquare,
  Clock,
  Code,
  Columns2,
  Eye,
  Heading2,
  Italic,
  Link2,
  List,
  Minus,
  PenLine,
  Quote,
  Slash,
  Sparkles,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { MarkdownRenderer } from './MarkdownRenderer';

export interface WikiLinkNoteOption {
  id: string;
  title: string;
  folder?: string;
}

export interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  minHeight?: number;
  editorial?: boolean;
  readOnly?: boolean;
  autoFocus?: boolean;
  wikiLinkNotes?: WikiLinkNoteOption[];
  onWikiLinkClick?: (title: string) => void;
  className?: string;
}

interface SlashCommandItem {
  id: string;
  label: string;
  description: string;
  icon: React.ReactNode;
  insert: () => string;
}

type EditorMode = 'write' | 'split' | 'preview';

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  value,
  onChange,
  placeholder = 'Write with markdown, / for commands, or [[ to link notes…',
  minHeight = 260,
  editorial = false,
  readOnly = false,
  autoFocus = false,
  wikiLinkNotes,
  onWikiLinkClick,
  className,
}) => {
  const [mode, setMode] = useState<EditorMode>('write');
  const [slashState, setSlashState] = useState<{
    open: boolean;
    start: number;
    end: number;
    query: string;
    activeIndex: number;
  }>({ open: false, start: 0, end: 0, query: '', activeIndex: 0 });

  const [wikiState, setWikiState] = useState<{
    open: boolean;
    start: number;
    end: number;
    query: string;
    activeIndex: number;
  }>({ open: false, start: 0, end: 0, query: '', activeIndex: 0 });

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const slashCommands: SlashCommandItem[] = useMemo(
    () => [
      {
        id: 'heading',
        label: 'Heading',
        description: 'Section title (## )',
        icon: <Heading2 className="w-3.5 h-3.5" />,
        insert: () => '## ',
      },
      {
        id: 'checklist',
        label: 'Checklist',
        description: 'Actionable checkbox (- [ ] )',
        icon: <CheckSquare className="w-3.5 h-3.5" />,
        insert: () => '- [ ] ',
      },
      {
        id: 'quote',
        label: 'Quote',
        description: 'Editorial blockquote (> )',
        icon: <Quote className="w-3.5 h-3.5" />,
        insert: () => '> ',
      },
      {
        id: 'callout',
        label: 'Callout',
        description: 'Highlighted note callout',
        icon: <Sparkles className="w-3.5 h-3.5" />,
        insert: () => '> **Note:** ',
      },
      {
        id: 'code',
        label: 'Code Block',
        description: 'Fenced monospace snippet',
        icon: <Code className="w-3.5 h-3.5" />,
        insert: () => '```\n\n```',
      },
      {
        id: 'divider',
        label: 'Divider',
        description: 'Horizontal section rule (---)',
        icon: <Minus className="w-3.5 h-3.5" />,
        insert: () => '\n---\n',
      },
      {
        id: 'timestamp',
        label: 'Timestamp',
        description: 'Insert current date & time',
        icon: <Clock className="w-3.5 h-3.5" />,
        insert: () => {
          const now = new Date();
          const yyyy = now.getFullYear();
          const mm = String(now.getMonth() + 1).padStart(2, '0');
          const dd = String(now.getDate()).padStart(2, '0');
          const hh = String(now.getHours()).padStart(2, '0');
          const min = String(now.getMinutes()).padStart(2, '0');
          return `[${yyyy}-${mm}-${dd} ${hh}:${min}] `;
        },
      },
    ],
    [],
  );

  const filteredSlashCommands = useMemo(() => {
    const q = slashState.query.toLowerCase();
    if (!q) return slashCommands;
    return slashCommands.filter(
      (cmd) =>
        cmd.id.includes(q) ||
        cmd.label.toLowerCase().includes(q) ||
        cmd.description.toLowerCase().includes(q),
    );
  }, [slashCommands, slashState.query]);

  const filteredWikiNotes = useMemo(() => {
    if (!wikiLinkNotes || wikiLinkNotes.length === 0) return [];
    const q = wikiState.query.toLowerCase().trim();
    const list = q
      ? wikiLinkNotes.filter((n) => n.title.toLowerCase().includes(q))
      : wikiLinkNotes;
    return list.slice(0, 8);
  }, [wikiLinkNotes, wikiState.query]);

  const replaceSelection = (
    start: number,
    end: number,
    replacement: string,
    caretOffset?: number,
  ) => {
    const next = value.slice(0, start) + replacement + value.slice(end);
    onChange(next);
    const nextPos = start + (caretOffset ?? replacement.length);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextPos, nextPos);
      }
    });
  };

  const wrapSelection = (before: string, after: string, fallbackText: string) => {
    const el = textareaRef.current;
    if (!el || readOnly) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end);
    const text = selected || fallbackText;
    const replacement = `${before}${text}${after}`;
    const next = value.slice(0, start) + replacement + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      if (selected) {
        el.setSelectionRange(start + before.length, start + before.length + text.length);
      } else {
        el.setSelectionRange(start + before.length, start + before.length + fallbackText.length);
      }
    });
  };

  const insertLinePrefix = (prefix: string) => {
    const el = textareaRef.current;
    if (!el || readOnly) return;
    const start = el.selectionStart ?? value.length;
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const next = value.slice(0, lineStart) + prefix + value.slice(lineStart);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + prefix.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const applySlashCommand = (cmd: SlashCommandItem) => {
    const text = cmd.insert();
    const offset = cmd.id === 'code' ? 4 : text.length;
    replaceSelection(slashState.start, slashState.end, text, offset);
    setSlashState((prev) => ({ ...prev, open: false }));
  };

  const applyWikiLink = (note: WikiLinkNoteOption) => {
    const inserted = `[[${note.title}]]`;
    replaceSelection(wikiState.start, wikiState.end, inserted);
    setWikiState((prev) => ({ ...prev, open: false }));
  };

  const detectTriggers = (nextValue: string, caret: number) => {
    const beforeCaret = nextValue.slice(0, caret);

    // Check wiki-link `[[` trigger first
    if (wikiLinkNotes && wikiLinkNotes.length > 0) {
      const wikiMatch = /\[\[([^\]\n]*)$/.exec(beforeCaret);
      if (wikiMatch) {
        const triggerStart = caret - wikiMatch[0].length;
        setWikiState({
          open: true,
          start: triggerStart,
          end: caret,
          query: wikiMatch[1],
          activeIndex: 0,
        });
        setSlashState((prev) => (prev.open ? { ...prev, open: false } : prev));
        return;
      }
    }
    setWikiState((prev) => (prev.open ? { ...prev, open: false } : prev));

    // Check `/` slash command trigger at line start or after whitespace
    const slashMatch = /(?:^|\s)\/([a-zA-Z0-9_-]*)$/.exec(beforeCaret);
    if (slashMatch) {
      const tokenWithSlash = `/${slashMatch[1]}`;
      const triggerStart = caret - tokenWithSlash.length;
      setSlashState({
        open: true,
        start: triggerStart,
        end: caret,
        query: slashMatch[1],
        activeIndex: 0,
      });
      return;
    }
    setSlashState((prev) => (prev.open ? { ...prev, open: false } : prev));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (wikiState.open && filteredWikiNotes.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setWikiState((prev) => ({
          ...prev,
          activeIndex: (prev.activeIndex + 1) % filteredWikiNotes.length,
        }));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setWikiState((prev) => ({
          ...prev,
          activeIndex:
            (prev.activeIndex - 1 + filteredWikiNotes.length) %
            filteredWikiNotes.length,
        }));
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const chosen =
          filteredWikiNotes[wikiState.activeIndex] || filteredWikiNotes[0];
        if (chosen) applyWikiLink(chosen);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setWikiState((prev) => ({ ...prev, open: false }));
        return;
      }
    }

    if (slashState.open && filteredSlashCommands.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashState((prev) => ({
          ...prev,
          activeIndex: (prev.activeIndex + 1) % filteredSlashCommands.length,
        }));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashState((prev) => ({
          ...prev,
          activeIndex:
            (prev.activeIndex - 1 + filteredSlashCommands.length) %
            filteredSlashCommands.length,
        }));
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const chosen =
          filteredSlashCommands[slashState.activeIndex] ||
          filteredSlashCommands[0];
        if (chosen) applySlashCommand(chosen);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSlashState((prev) => ({ ...prev, open: false }));
        return;
      }
    }
  };

  const openSlashMenuFromToolbar = () => {
    const el = textareaRef.current;
    if (!el || readOnly) return;
    const start = el.selectionStart ?? value.length;
    const prefix = start > 0 && !/\s$/.test(value.slice(0, start)) ? ' /' : '/';
    const next = value.slice(0, start) + prefix + value.slice(start);
    onChange(next);
    const caret = start + prefix.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
      detectTriggers(next, caret);
    });
  };

  return (
    <div
      className={cn(
        'rounded-xl border border-hairline bg-surface overflow-visible flex flex-col relative',
        className,
      )}
    >
      {/* Top Toolbar + Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-hairline bg-sidebar/50 rounded-t-xl">
        <div className="flex items-center gap-0.5 flex-wrap">
          {!readOnly && (
            <>
              <ToolbarBtn
                label="Bold"
                onClick={() => wrapSelection('**', '**', 'bold')}
              >
                <Bold className="w-3.5 h-3.5" />
              </ToolbarBtn>
              <ToolbarBtn
                label="Italic"
                onClick={() => wrapSelection('*', '*', 'italic')}
              >
                <Italic className="w-3.5 h-3.5" />
              </ToolbarBtn>
              <ToolbarBtn
                label="Heading"
                onClick={() => insertLinePrefix('## ')}
              >
                <Heading2 className="w-3.5 h-3.5" />
              </ToolbarBtn>
              <ToolbarBtn
                label="Bullet list"
                onClick={() => insertLinePrefix('- ')}
              >
                <List className="w-3.5 h-3.5" />
              </ToolbarBtn>
              <ToolbarBtn
                label="Checklist"
                onClick={() => insertLinePrefix('- [ ] ')}
              >
                <CheckSquare className="w-3.5 h-3.5" />
              </ToolbarBtn>
              <ToolbarBtn
                label="Quote"
                onClick={() => insertLinePrefix('> ')}
              >
                <Quote className="w-3.5 h-3.5" />
              </ToolbarBtn>
              <ToolbarBtn
                label="Inline code"
                onClick={() => wrapSelection('`', '`', 'code')}
              >
                <Code className="w-3.5 h-3.5" />
              </ToolbarBtn>
              <ToolbarBtn
                label="Link"
                onClick={() => wrapSelection('[', '](https://)', 'link text')}
              >
                <Link2 className="w-3.5 h-3.5" />
              </ToolbarBtn>
              <div className="w-px h-4 bg-hairline mx-1" />
              <ToolbarBtn
                label="Slash commands (/)"
                onClick={openSlashMenuFromToolbar}
              >
                <Slash className="w-3.5 h-3.5" />
              </ToolbarBtn>
            </>
          )}
        </div>

        <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-canvas border border-hairline">
          <ModePill
            active={mode === 'write'}
            onClick={() => setMode('write')}
            icon={<PenLine className="w-3 h-3" />}
            label="Write"
          />
          <ModePill
            active={mode === 'split'}
            onClick={() => setMode('split')}
            icon={<Columns2 className="w-3 h-3" />}
            label="Split"
          />
          <ModePill
            active={mode === 'preview'}
            onClick={() => setMode('preview')}
            icon={<Eye className="w-3 h-3" />}
            label="Preview"
          />
        </div>
      </div>

      {/* Editor Body */}
      <div
        className={cn(
          'grid relative',
          mode === 'split' ? 'grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-hairline' : 'grid-cols-1',
        )}
      >
        {(mode === 'write' || mode === 'split') && (
          <div className="relative">
            <textarea
              ref={textareaRef}
              value={value}
              readOnly={readOnly}
              autoFocus={autoFocus}
              placeholder={placeholder}
              onKeyDown={handleKeyDown}
              onChange={(e) => {
                const nextVal = e.target.value;
                const caret = e.target.selectionStart ?? nextVal.length;
                onChange(nextVal);
                detectTriggers(nextVal, caret);
              }}
              style={{ minHeight }}
              className={cn(
                'w-full h-full bg-transparent px-4 py-3 text-sm text-ink placeholder:text-muted/60 focus:outline-none resize-y leading-relaxed',
                editorial ? 'font-editorial text-[15.5px]' : 'font-sans',
              )}
            />

            {/* Slash Command Popover */}
            {slashState.open && filteredSlashCommands.length > 0 && (
              <div className="absolute left-4 bottom-3 z-30 w-64 rounded-xl border border-hairline bg-surface shadow-popover py-1.5">
                <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
                  Insert block
                </div>
                {filteredSlashCommands.map((cmd, idx) => (
                  <button
                    key={cmd.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applySlashCommand(cmd);
                    }}
                    className={cn(
                      'w-full flex items-center gap-2.5 px-3 py-1.5 text-left text-xs transition-colors',
                      idx === slashState.activeIndex
                        ? 'bg-accent-soft text-ink'
                        : 'text-ink/85 hover:bg-sidebar',
                    )}
                  >
                    <span className="text-muted shrink-0">{cmd.icon}</span>
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{cmd.label}</div>
                      <div className="text-[11px] text-muted truncate">
                        {cmd.description}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {/* Wiki-Link Autocomplete Popover */}
            {wikiState.open && filteredWikiNotes.length > 0 && (
              <div className="absolute left-4 bottom-3 z-30 w-72 rounded-xl border border-hairline bg-surface shadow-popover py-1.5">
                <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
                  Link to note
                </div>
                {filteredWikiNotes.map((note, idx) => (
                  <button
                    key={note.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyWikiLink(note);
                    }}
                    className={cn(
                      'w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition-colors',
                      idx === wikiState.activeIndex
                        ? 'bg-accent-soft text-ink'
                        : 'text-ink/85 hover:bg-sidebar',
                    )}
                  >
                    <span className="font-medium truncate">{note.title}</span>
                    {note.folder && (
                      <span className="text-[10px] text-muted shrink-0">
                        {note.folder}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {(mode === 'preview' || mode === 'split') && (
          <div
            style={{ minHeight }}
            className="px-4 py-3 overflow-y-auto bg-surface/50"
          >
            {value.trim() ? (
              <MarkdownRenderer
                content={value}
                editorial={editorial}
                onWikiLinkClick={onWikiLinkClick}
              />
            ) : (
              <p className="text-sm text-muted italic">Nothing to preview yet.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

const ToolbarBtn: React.FC<{
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ label, onClick, children }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    onMouseDown={(e) => {
      e.preventDefault();
      onClick();
    }}
    className="h-7 w-7 inline-flex items-center justify-center rounded-md text-muted hover:text-ink hover:bg-surface transition-colors"
  >
    {children}
  </button>
);

const ModePill: React.FC<{
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}> = ({ active, onClick, icon, label }) => (
  <button
    type="button"
    onClick={onClick}
    className={cn(
      'inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors',
      active
        ? 'bg-surface text-ink shadow-subtle'
        : 'text-muted hover:text-ink',
    )}
  >
    {icon}
    <span>{label}</span>
  </button>
);
