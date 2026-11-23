import type { DatabaseSync } from 'node:sqlite';
import type { CollectionColumn, KeyResult } from '../../shared/types';
import { addDaysIso, newId, nowIso, saveSettings, todayIso, withTransaction } from './index';
import { DEFAULT_SETTINGS } from './schema';
import { rebuildSearchIndex } from './search';

function countWords(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length;
}

/**
 * Deletes all user-generated content across all entity tables and FTS5 index,
 * resetting daily intention while preserving basic appearance preferences.
 */
export function clearAllData(db: DatabaseSync): void {
  withTransaction(db, () => {
    db.exec(`
      DELETE FROM search_fts;
      DELETE FROM note_links;
      DELETE FROM collection_rows;
      DELETE FROM collections;
      DELETE FROM habit_logs;
      DELETE FROM habits;
      DELETE FROM focus_sessions;
      DELETE FROM calendar_events;
      DELETE FROM inbox_items;
      DELETE FROM files;
      DELETE FROM bookmarks;
      DELETE FROM snippets;
      DELETE FROM notes;
      DELETE FROM diary_entries;
      DELETE FROM goals;
      DELETE FROM tasks;
      DELETE FROM milestones;
      DELETE FROM projects;
    `);
    saveSettings(db, {
      dailyIntention: '',
      dailyIntentionDate: todayIso(),
    });
  });
}

const DEMO_DAILY_INTENTION = 'Ship meaningful work with calm, unhurried focus.';

function seedCoreDemoData(db: DatabaseSync): void {
  const now = nowIso();
  const today = todayIso();

  withTransaction(db, () => {
    // Ensure default settings are initialized
    const existingSettingsCount = (
      db.prepare('SELECT COUNT(*) AS cnt FROM settings').get() as { cnt: number }
    ).cnt;
    if (existingSettingsCount === 0) {
      saveSettings(db, {
        ...DEFAULT_SETTINGS,
        dailyIntention: DEMO_DAILY_INTENTION,
        dailyIntentionDate: today,
      });
    } else {
      saveSettings(db, {
        dailyIntention: DEMO_DAILY_INTENTION,
        dailyIntentionDate: today,
      });
    }

    // -----------------------------------------------------------------------
    // 1. Projects (2) + Milestones (5)
    // -----------------------------------------------------------------------
    const projOsId = newId();
    const projReadingId = newId();

    const insertProject = db.prepare(`
      INSERT INTO projects (
        id, title, description, status, color, icon, area,
        target_date, progress, is_pinned, position, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertProject.run(
      projOsId,
      'Personal OS v1 Launch',
      'Local-first personal productivity workspace combining tasks, journaling, knowledge graph, and focus rituals.',
      'active',
      '#3B6E52',
      'layers',
      'Engineering',
      addDaysIso(today, 21),
      45,
      1,
      0,
      now,
      now,
    );

    insertProject.run(
      projReadingId,
      'Autumn Reading & Research',
      'Curated deep reading on software craft, calm interfaces, and evergreen note-taking workflows.',
      'active',
      '#2D5DA8',
      'book-open',
      'Learning',
      addDaysIso(today, 45),
      35,
      0,
      1,
      now,
      now,
    );

    const ms1Id = newId();
    const ms2Id = newId();
    const ms3Id = newId();
    const ms4Id = newId();
    const ms5Id = newId();

    const insertMilestone = db.prepare(`
      INSERT INTO milestones (
        id, project_id, title, description, due_date, completed, completed_at, position, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertMilestone.run(
      ms1Id,
      projOsId,
      'Core data model & local persistence',
      'Finalize SQLite schema, FTS5 search index, and TypeScript wire contracts.',
      addDaysIso(today, -2),
      1,
      addDaysIso(today, -2) + 'T17:30:00.000Z',
      0,
      now,
      now,
    );
    insertMilestone.run(
      ms2Id,
      projOsId,
      'Daily reflection & knowledge graph polish',
      'Connect diary activity insights and interactive wiki-link graph view.',
      addDaysIso(today, 7),
      0,
      null,
      1,
      now,
      now,
    );
    insertMilestone.run(
      ms3Id,
      projOsId,
      'Offline export & backup workflow',
      'One-click JSON workspace export and vault file verification.',
      addDaysIso(today, 21),
      0,
      null,
      2,
      now,
      now,
    );
    insertMilestone.run(
      ms4Id,
      projReadingId,
      'Curate systems & architecture essays',
      'Assemble foundational reading list on local-first software and editorial UI.',
      addDaysIso(today, -1),
      1,
      addDaysIso(today, -1) + 'T19:00:00.000Z',
      0,
      now,
      now,
    );
    insertMilestone.run(
      ms5Id,
      projReadingId,
      'Synthesize 5 evergreen literature notes',
      'Turn highlights into interlinked atomic notes in the Knowledge Base.',
      addDaysIso(today, 18),
      0,
      null,
      1,
      now,
      now,
    );

    // -----------------------------------------------------------------------
    // 2. Tasks (8 primary tasks across statuses/quadrants + 2 subtasks)
    // -----------------------------------------------------------------------
    const task1Id = newId();
    const task2Id = newId();
    const task3Id = newId();
    const task4Id = newId();
    const task5Id = newId();
    const task6Id = newId();
    const task7Id = newId();
    const task8Id = newId();

    const insertTask = db.prepare(`
      INSERT INTO tasks (
        id, title, description, status, priority, quadrant,
        project_id, milestone_id, parent_task_id,
        due_date, scheduled_start, estimated_minutes, actual_minutes,
        recurrence, tags, position, completed_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertTask.run(
      task1Id,
      'Finalize command palette & keyboard shortcuts',
      'Ensure Cmd/Ctrl+K opens anywhere and supports creating tasks, notes, and navigating views.',
      'in_progress',
      'high',
      'do',
      projOsId,
      ms2Id,
      null,
      today,
      `${today}T09:30`,
      60,
      25,
      'none',
      JSON.stringify(['ux', 'shortcuts']),
      0,
      null,
      now,
      now,
    );

    // 2 Subtasks under task1Id
    insertTask.run(
      newId(),
      'Verify modal focus trap and Escape handling',
      'Check keyboard accessibility across command palette and quick capture.',
      'done',
      'medium',
      'do',
      projOsId,
      ms2Id,
      task1Id,
      today,
      null,
      20,
      20,
      'none',
      JSON.stringify(['a11y']),
      0,
      now,
      now,
      now,
    );
    insertTask.run(
      newId(),
      'Add quick-capture trigger from command bar',
      'Allow saving an inbox thought directly without switching pages.',
      'todo',
      'medium',
      'do',
      projOsId,
      ms2Id,
      task1Id,
      today,
      null,
      25,
      0,
      'none',
      JSON.stringify(['inbox']),
      1,
      null,
      now,
      now,
    );

    insertTask.run(
      task2Id,
      'Audit SQLite FTS5 query escaping edge cases',
      'Test hyphenated queries, unclosed quotes, colons, and wildcards against search endpoint.',
      'done',
      'urgent',
      'do',
      projOsId,
      ms1Id,
      null,
      addDaysIso(today, -2),
      null,
      45,
      40,
      'none',
      JSON.stringify(['sqlite', 'search']),
      1,
      addDaysIso(today, -2) + 'T16:15:00.000Z',
      now,
      now,
    );

    insertTask.run(
      task3Id,
      'Write weekly review & set next week priorities',
      'Review completed tasks, habit consistency, and mood trends before planning Monday.',
      'todo',
      'medium',
      'schedule',
      null,
      null,
      null,
      today,
      `${today}T15:00`,
      30,
      0,
      'weekly',
      JSON.stringify(['ritual', 'planning']),
      2,
      null,
      now,
      now,
    );

    insertTask.run(
      task4Id,
      'Draft evergreen note on local-first sync patterns',
      'Summarize CRDT tradeoffs and single-file SQLite ergonomics from Ink & Switch.',
      'todo',
      'medium',
      'schedule',
      projReadingId,
      ms5Id,
      null,
      addDaysIso(today, 2),
      null,
      50,
      0,
      'none',
      JSON.stringify(['writing', 'local-first']),
      3,
      null,
      now,
      now,
    );

    insertTask.run(
      task5Id,
      'Review Warm Paper & Obsidian Dark contrast ratios',
      'Confirm muted text and hairline borders remain crisp in both density modes.',
      'review',
      'high',
      'do',
      projOsId,
      ms2Id,
      null,
      addDaysIso(today, 1),
      `${addDaysIso(today, 1)}T10:00`,
      35,
      30,
      'none',
      JSON.stringify(['design', 'theme']),
      4,
      null,
      now,
      now,
    );

    insertTask.run(
      task6Id,
      'Reconcile monthly software subscriptions in Vault',
      'Check annual renewals and archive unused tools from the Subscriptions table.',
      'todo',
      'low',
      'delegate',
      null,
      null,
      null,
      addDaysIso(today, 4),
      null,
      15,
      0,
      'monthly',
      JSON.stringify(['finance', 'admin']),
      5,
      null,
      now,
      now,
    );

    insertTask.run(
      task7Id,
      'Design subtle WebAudio completion bell for focus timer',
      'Generate a soft harmonic tone without external audio asset dependencies.',
      'backlog',
      'low',
      'schedule',
      projOsId,
      ms3Id,
      null,
      addDaysIso(today, 10),
      null,
      40,
      0,
      'none',
      JSON.stringify(['focus', 'audio']),
      6,
      null,
      now,
      now,
    );

    insertTask.run(
      task8Id,
      'Prune miscellaneous browser tabs into bookmarks',
      'Save only high-signal references to Data Vault and close old windows.',
      'backlog',
      'low',
      'eliminate',
      projReadingId,
      null,
      null,
      addDaysIso(today, 6),
      null,
      20,
      0,
      'none',
      JSON.stringify(['cleanup']),
      7,
      null,
      now,
      now,
    );

    // -----------------------------------------------------------------------
    // 3. Diary Entries (4)
    // -----------------------------------------------------------------------
    const insertDiary = db.prepare(`
      INSERT INTO diary_entries (
        id, entry_date, title, content, mood, energy, weather,
        gratitude, highlights, tags, word_count, is_pinned, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const diaryEntries = [
      {
        date: addDaysIso(today, -4),
        title: 'Quiet Monday Reset',
        content:
          'Started the week with an unhurried twenty-minute reading block before opening any inbox. Keeping the morning free of reactive work made the rest of the day noticeably calmer.\n\nClarified the two main milestones for the workspace launch and trimmed three low-value backlog tasks.',
        mood: 'good',
        energy: 4,
        weather: 'Crisp & Sunny',
        gratitude: ['Slow morning coffee', 'Clear desk before starting', 'Long evening walk'],
        highlights: ['Defined clean Warm Paper palette', '20m uninterrupted reading'],
        tags: ['reflection', 'routine'],
        pinned: 0,
      },
      {
        date: addDaysIso(today, -2),
        title: 'Deep Focus on Local Persistence',
        content:
          'Locked in for two back-to-back deep work sessions on SQLite WAL mode and FTS5 search safety. Having everything stored in a single local file feels remarkably fast and dependable.\n\nAlso finished reading the essay on calm software tools—reaffirmed the choice to keep the interface whisper-quiet.',
        mood: 'great',
        energy: 5,
        weather: 'Overcast',
        gratitude: ['Zero-latency local builds', 'Supportive creative momentum'],
        highlights: ['Completed core schema milestone', '50m deep work streak'],
        tags: ['engineering', 'flow'],
        pinned: 1,
      },
      {
        date: addDaysIso(today, -1),
        title: 'Midweek Energy Dip & Recovery',
        content:
          'Felt slightly scattered after lunch, so I stepped away for a short walk without headphones. Coming back with fresh eyes helped simplify the note backlinks query.\n\nReminder to protect sleep tonight rather than pushing late.',
        mood: 'okay',
        energy: 3,
        weather: 'Light Rain',
        gratitude: ['Rainy afternoon air', 'Giving myself permission to pause'],
        highlights: ['Took a screen-free walk', 'Curated systems reading list'],
        tags: ['balance', 'energy'],
        pinned: 0,
      },
      {
        date: today,
        title: 'Steady Morning Momentum',
        content:
          'Woke up feeling rested and aligned on today’s intention. Planning one focused block on keyboard shortcuts and a calm afternoon review.\n\nSmall steady steps compound faster than frantic sprints.',
        mood: 'good',
        energy: 4,
        weather: 'Clear Morning',
        gratitude: ['Quiet early hours', 'Clean checklist for the day'],
        highlights: ['Started morning reading habit', 'Focused 25m sprint'],
        tags: ['intention', 'mindset'],
        pinned: 0,
      },
    ];

    for (const d of diaryEntries) {
      insertDiary.run(
        newId(),
        d.date,
        d.title,
        d.content,
        d.mood,
        d.energy,
        d.weather,
        JSON.stringify(d.gratitude),
        JSON.stringify(d.highlights),
        JSON.stringify(d.tags),
        countWords(d.content),
        d.pinned,
        now,
        now,
      );
    }

    // -----------------------------------------------------------------------
    // 4. Knowledge Base Notes (4 interlinked) + Templates (2)
    // -----------------------------------------------------------------------
    const noteArchId = newId();
    const noteFtsId = newId();
    const noteDesignId = newId();
    const noteEvergreenId = newId();

    const insertNote = db.prepare(`
      INSERT INTO notes (
        id, title, content, folder, project_id, tags, is_pinned, is_template, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertNote.run(
      noteArchId,
      'Local-First Workspace Architecture',
      `# Local-First Workspace Architecture

A personal workspace should feel instantaneous, private, and durable. By pairing React with an embedded SQLite database on localhost, every keystroke persists without cloud round-trips.

## Key Pillars
- **Single source of truth**: Shared TypeScript contracts in \`shared/types.ts\`.
- **Fast full-text indexing**: See [[SQLite FTS5 Search Patterns]] for safe tokenization.
- **Quiet visual craft**: Guided by [[Calm Typography & Design Tokens]].

> Software we rely on daily should respect attention as much as data.`,
      'Engineering',
      projOsId,
      JSON.stringify(['architecture', 'local-first', 'sqlite']),
      1,
      0,
      now,
      now,
    );

    insertNote.run(
      noteFtsId,
      'SQLite FTS5 Search Patterns',
      `# SQLite FTS5 Search Patterns

SQLite FTS5 provides sub-millisecond ranking across notes, tasks, diary entries, and snippets when queries are sanitized cleanly.

## Safe Query Rule
1. Extract Unicode word tokens instead of forwarding raw punctuation like \`-\`, \`:\`, or \`*\`.
2. Wrap each token in double quotes with a trailing prefix wildcard (\`"token"*\`).
3. Fall back to \`LIKE\` if FTS5 returns zero substring hits.

Part of [[Local-First Workspace Architecture]].`,
      'Engineering',
      projOsId,
      JSON.stringify(['sqlite', 'fts5', 'search']),
      0,
      0,
      now,
      now,
    );

    insertNote.run(
      noteDesignId,
      'Calm Typography & Design Tokens',
      `# Calm Typography & Design Tokens

Warm Paper (\`#FAF9F6\`) and Obsidian Dark (\`#0F0F10\`) reduce harsh contrast glare during long writing and planning sessions.

## Typographic Pairing
- **UI & Structure**: Inter with \`tabular-nums\` on durations and counts.
- **Long-form Journal**: Newsreader serif for reflective prose.
- **Code & Shortcuts**: JetBrains Mono.

Connects to [[Local-First Workspace Architecture]] and [[Evergreen Note-Taking Ritual]].`,
      'Design',
      projOsId,
      JSON.stringify(['typography', 'design-system', 'tokens']),
      1,
      0,
      now,
      now,
    );

    insertNote.run(
      noteEvergreenId,
      'Evergreen Note-Taking Ritual',
      `# Evergreen Note-Taking Ritual

Atomic notes become valuable when they are linked by concept rather than buried in deep folder trees.

## Practices
- Keep each note focused on one clear idea.
- Link generously using \`[[Wiki Links]]\` so backlinks emerge naturally.
- Revisit weekly during reflection to connect new reading with [[Calm Typography & Design Tokens]] and [[Local-First Workspace Architecture]].`,
      'Thinking',
      projReadingId,
      JSON.stringify(['pkm', 'writing', 'evergreen']),
      0,
      0,
      now,
      now,
    );

    // 2 Note Templates
    insertNote.run(
      newId(),
      'Weekly Review Template',
      `# Weekly Review

## Wins & Completed Work
- 

## What Felt Heavy or Unfinished?
- 

## Key Priorities for Next Week
1. 
2. 
3. 

## Habit & Energy Adjustment
- `,
      'Templates',
      null,
      JSON.stringify(['template', 'review']),
      0,
      1,
      now,
      now,
    );

    insertNote.run(
      newId(),
      'Book & Essay Synthesis Template',
      `# Source Title

**Author:** 
**Topic:** 

## Core Thesis in 3 Sentences
- 

## Notable Passages
> 

## Connections & Open Questions
- Related to `,
      'Templates',
      null,
      JSON.stringify(['template', 'reading']),
      0,
      1,
      now,
      now,
    );

    const insertNoteLink = db.prepare(
      'INSERT OR IGNORE INTO note_links (source_note_id, target_note_id) VALUES (?, ?)',
    );
    const links: Array<[string, string]> = [
      [noteArchId, noteFtsId],
      [noteArchId, noteDesignId],
      [noteFtsId, noteArchId],
      [noteDesignId, noteArchId],
      [noteDesignId, noteEvergreenId],
      [noteEvergreenId, noteDesignId],
      [noteEvergreenId, noteArchId],
    ];
    for (const [src, dst] of links) {
      insertNoteLink.run(src, dst);
    }

    // -----------------------------------------------------------------------
    // 5. Data Vault: 2 Collections + Rows, 4 Bookmarks, 3 Snippets
    // -----------------------------------------------------------------------
    const colReadingId = newId();
    const colExpensesId = newId();

    const readingColumns: CollectionColumn[] = [
      { id: 'title', name: 'Title', type: 'text' },
      { id: 'author', name: 'Author', type: 'text' },
      {
        id: 'status',
        name: 'Status',
        type: 'select',
        options: ['Want to Read', 'Reading', 'Finished'],
      },
      { id: 'rating', name: 'Rating', type: 'rating' },
      { id: 'url', name: 'Link', type: 'url' },
      { id: 'done', name: 'Synthesized', type: 'checkbox' },
    ];

    const expenseColumns: CollectionColumn[] = [
      { id: 'service', name: 'Service', type: 'text' },
      {
        id: 'category',
        name: 'Category',
        type: 'select',
        options: ['Software', 'Cloud', 'Reading', 'Utility'],
      },
      { id: 'cost', name: 'Monthly ($)', type: 'number' },
      { id: 'renewal', name: 'Renewal Date', type: 'date' },
      { id: 'active', name: 'Active', type: 'checkbox' },
      { id: 'notes', name: 'Notes', type: 'text' },
    ];

    const insertCollection = db.prepare(`
      INSERT INTO collections (id, title, description, icon, columns, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    insertCollection.run(
      colReadingId,
      'Reading List',
      'Books, essays, and technical papers curated for deep study.',
      'book-marked',
      JSON.stringify(readingColumns),
      now,
      now,
    );
    insertCollection.run(
      colExpensesId,
      'Subscriptions & Expenses',
      'Recurring personal tools, hosting, and memberships.',
      'receipt',
      JSON.stringify(expenseColumns),
      now,
      now,
    );

    const insertRow = db.prepare(`
      INSERT INTO collection_rows (id, collection_id, data, position, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const readingRows = [
      {
        title: 'Local-First Software: You Own Your Data',
        author: 'Kleppmann et al.',
        status: 'Finished',
        rating: 5,
        url: 'https://www.inkandswitch.com/local-first/',
        done: true,
      },
      {
        title: 'Designing Data-Intensive Applications',
        author: 'Martin Kleppmann',
        status: 'Reading',
        rating: 5,
        url: 'https://dataintensive.net/',
        done: false,
      },
      {
        title: 'How to Take Smart Notes',
        author: 'Sönke Ahrens',
        status: 'Finished',
        rating: 4,
        url: 'https://www.soenkeahrens.de/',
        done: true,
      },
      {
        title: 'The Timeless Way of Building',
        author: 'Christopher Alexander',
        status: 'Want to Read',
        rating: 0,
        url: 'https://en.wikipedia.org/wiki/The_Timeless_Way_of_Building',
        done: false,
      },
    ];
    readingRows.forEach((row, idx) => {
      insertRow.run(newId(), colReadingId, JSON.stringify(row), idx, now, now);
    });

    const expenseRows = [
      {
        service: 'Fastmail Personal',
        category: 'Utility',
        cost: 5,
        renewal: addDaysIso(today, 12),
        active: true,
        notes: 'Custom domain email',
      },
      {
        service: 'Backblaze B2 Backup',
        category: 'Cloud',
        cost: 6,
        renewal: addDaysIso(today, 19),
        active: true,
        notes: 'Encrypted off-site archive',
      },
      {
        service: 'LWN.net Subscription',
        category: 'Reading',
        cost: 9,
        renewal: addDaysIso(today, 25),
        active: true,
        notes: 'Weekly systems journalism',
      },
      {
        service: 'Cloud Sandbox VM',
        category: 'Software',
        cost: 12,
        renewal: addDaysIso(today, 8),
        active: false,
        notes: 'Candidate to cancel this month',
      },
    ];
    expenseRows.forEach((row, idx) => {
      insertRow.run(newId(), colExpensesId, JSON.stringify(row), idx, now, now);
    });

    const insertBookmark = db.prepare(`
      INSERT INTO bookmarks (
        id, title, url, description, category, tags, project_id, is_pinned, is_read, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertBookmark.run(
      newId(),
      'Ink & Switch: Local-First Software',
      'https://www.inkandswitch.com/local-first/',
      'Foundational essay on data ownership, offline resilience, and fast local apps.',
      'Architecture',
      JSON.stringify(['local-first', 'essay']),
      projReadingId,
      1,
      1,
      now,
      now,
    );
    insertBookmark.run(
      newId(),
      'SQLite FTS5 Extension Documentation',
      'https://www.sqlite.org/fts5.html',
      'Complete reference for FTS5 tokenizers, bm25 ranking, and snippet extraction.',
      'Documentation',
      JSON.stringify(['sqlite', 'search']),
      projOsId,
      1,
      1,
      now,
      now,
    );
    insertBookmark.run(
      newId(),
      'Butterick’s Practical Typography',
      'https://practicaltypography.com/',
      'Timeless rules for line length, hierarchy, and calm editorial reading.',
      'Design',
      JSON.stringify(['typography', 'design']),
      projOsId,
      0,
      0,
      now,
      now,
    );
    insertBookmark.run(
      newId(),
      'Node.js Built-in SQLite Module Docs',
      'https://nodejs.org/api/sqlite.html',
      'Official API documentation for node:sqlite DatabaseSync and StatementSync.',
      'Documentation',
      JSON.stringify(['nodejs', 'sqlite']),
      projOsId,
      0,
      1,
      now,
      now,
    );

    const insertSnippet = db.prepare(`
      INSERT INTO snippets (
        id, title, language, code, description, tags, is_pinned, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertSnippet.run(
      newId(),
      'SQLite Safe Transaction Wrapper',
      'typescript',
      `export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}`,
      'Atomic transaction wrapper for node:sqlite synchronous operations.',
      JSON.stringify(['sqlite', 'typescript']),
      1,
      now,
      now,
    );
    insertSnippet.run(
      newId(),
      'FTS5 Prefix Query Sanitizer',
      'typescript',
      `export function toSafeFtsQuery(input: string): string | null {
  const tokens = input.match(/[\\p{L}\\p{N}_]+/gu);
  if (!tokens?.length) return null;
  return Array.from(new Set(tokens))
    .slice(0, 12)
    .map((t) => \`"\${t.replace(/"/g, '""')}"*\`)
    .join(' ');
}`,
      'Prevents FTS5 syntax errors on hyphens, colons, quotes, and wildcards.',
      JSON.stringify(['fts5', 'search']),
      1,
      now,
      now,
    );
    insertSnippet.run(
      newId(),
      'Warm Paper Design Tokens',
      'css',
      `:root[data-theme="light"] {
  --canvas: #FAF9F6;
  --surface: #FFFFFF;
  --sidebar: #F4F3EF;
  --hairline: #E8E6DF;
  --ink: #191918;
  --muted: #6B6A65;
}`,
      'Minimalist daylight palette inspired by editorial stationery.',
      JSON.stringify(['css', 'tokens']),
      0,
      now,
      now,
    );

    // -----------------------------------------------------------------------
    // 6. Habits (4) with 14 Days of Log History
    // -----------------------------------------------------------------------
    const habitDefs = [
      {
        id: newId(),
        title: 'Morning Deep Reading',
        description: 'Read 20 minutes of books or long-form essays before checking messages.',
        frequency: 'daily',
        targetPerDay: 20,
        unit: 'min',
        color: '#3B6E52',
        icon: 'book-open',
        // Pattern across 14 days (offset -13 to 0)
        counts: [20, 20, 0, 25, 20, 20, 15, 20, 20, 25, 0, 20, 20, 20],
      },
      {
        id: newId(),
        title: 'Daily Walk / Movement',
        description: 'Step outside for fresh air and at least 25 minutes of movement.',
        frequency: 'daily',
        targetPerDay: 1,
        unit: 'session',
        color: '#2D5DA8',
        icon: 'footprints',
        counts: [1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0],
      },
      {
        id: newId(),
        title: 'Evening Journal Check-in',
        description: 'Capture one highlight, mood rating, and three lines of gratitude.',
        frequency: 'daily',
        targetPerDay: 1,
        unit: 'entry',
        color: '#B85A3A',
        icon: 'pen-line',
        counts: [1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1],
      },
      {
        id: newId(),
        title: 'Zero Inbox Triage',
        description: 'Process quick-capture inbox items into tasks, notes, or archive.',
        frequency: 'weekdays',
        targetPerDay: 1,
        unit: 'pass',
        color: '#A8711A',
        icon: 'inbox',
        counts: [1, 1, 1, 1, 0, 0, 1, 1, 1, 0, 1, 1, 1, 0],
      },
    ];

    const insertHabit = db.prepare(`
      INSERT INTO habits (
        id, title, description, frequency, target_per_day, unit, color, icon,
        is_archived, position, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertHabitLog = db.prepare(`
      INSERT INTO habit_logs (id, habit_id, log_date, count, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    habitDefs.forEach((h, idx) => {
      insertHabit.run(
        h.id,
        h.title,
        h.description,
        h.frequency,
        h.targetPerDay,
        h.unit,
        h.color,
        h.icon,
        0,
        idx,
        now,
        now,
      );

      for (let i = 0; i < 14; i++) {
        const offset = i - 13; // -13 .. 0
        const logDate = addDaysIso(today, offset);
        const count = h.counts[i] ?? 0;
        if (count > 0) {
          insertHabitLog.run(newId(), h.id, logDate, count, '', now);
        }
      }
    });

    // -----------------------------------------------------------------------
    // 7. Quarterly Goals (2) with Key Results
    // -----------------------------------------------------------------------
    const insertGoal = db.prepare(`
      INSERT INTO goals (
        id, title, description, timeframe, progress, status, project_id, key_results, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const goal1KRs: KeyResult[] = [
      { id: newId(), title: 'Complete core feature modules', current: 8, target: 12, unit: 'modules' },
      { id: newId(), title: 'Pass automated integration tests', current: 18, target: 30, unit: 'specs' },
      { id: newId(), title: 'Log uninterrupted build sessions', current: 11, target: 20, unit: 'sessions' },
    ];
    insertGoal.run(
      newId(),
      'Ship calm, zero-friction personal workspace v1',
      'Deliver a cohesive daily driver for tasks, journal, notes, habits, and focus without cloud lock-in.',
      'Q4 2026',
      61,
      'active',
      projOsId,
      JSON.stringify(goal1KRs),
      now,
      now,
    );

    const goal2KRs: KeyResult[] = [
      { id: newId(), title: 'Synthesize evergreen notes', current: 4, target: 10, unit: 'notes' },
      { id: newId(), title: 'Maintain 85%+ reading habit', current: 11, target: 14, unit: 'days' },
      { id: newId(), title: 'Complete weekly reviews', current: 3, target: 6, unit: 'reviews' },
    ];
    insertGoal.run(
      newId(),
      'Sustain deep reading & reflective cadence',
      'Balance daily shipping with deliberate reading, movement, and weekly reflection.',
      'Q4 2026',
      56,
      'active',
      projReadingId,
      JSON.stringify(goal2KRs),
      now,
      now,
    );

    // -----------------------------------------------------------------------
    // 8. Focus Sessions (4)
    // -----------------------------------------------------------------------
    const insertFocus = db.prepare(`
      INSERT INTO focus_sessions (
        id, mode, label, task_id, project_id, started_at, ended_at,
        duration_minutes, completed, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const focusDefs = [
      {
        mode: 'pomodoro',
        label: 'Command palette & keyboard navigation',
        taskId: task1Id,
        projectId: projOsId,
        date: today,
        startHour: '09:30:00',
        endHour: '09:55:00',
        minutes: 25,
        notes: 'Wired global keyboard listener and navigation hooks.',
      },
      {
        mode: 'deep_work',
        label: 'SQLite FTS5 query sanitizer',
        taskId: task2Id,
        projectId: projOsId,
        date: addDaysIso(today, -2),
        startHour: '14:00:00',
        endHour: '14:50:00',
        minutes: 50,
        notes: 'Handled hyphenated tokens and LIKE fallback cleanly.',
      },
      {
        mode: 'pomodoro',
        label: 'Warm Paper contrast verification',
        taskId: task5Id,
        projectId: projOsId,
        date: addDaysIso(today, -1),
        startHour: '10:15:00',
        endHour: '10:45:00',
        minutes: 30,
        notes: 'Tuned hairline and muted ink tokens for dark mode.',
      },
      {
        mode: 'deep_work',
        label: 'Local-first architecture reading',
        taskId: task4Id,
        projectId: projReadingId,
        date: addDaysIso(today, -3),
        startHour: '08:00:00',
        endHour: '08:45:00',
        minutes: 45,
        notes: 'Captured key insights into Knowledge Base.',
      },
    ];

    for (const f of focusDefs) {
      insertFocus.run(
        newId(),
        f.mode,
        f.label,
        f.taskId,
        f.projectId,
        `${f.date}T${f.startHour}`,
        `${f.date}T${f.endHour}`,
        f.minutes,
        1,
        f.notes,
        now,
      );
    }

    // -----------------------------------------------------------------------
    // 9. Calendar Time Blocks (3)
    // -----------------------------------------------------------------------
    const insertEvent = db.prepare(`
      INSERT INTO calendar_events (
        id, title, description, event_date, start_time, end_time, all_day,
        color, category, project_id, task_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertEvent.run(
      newId(),
      'Deep Work: Keyboard Shortcuts & UX Polish',
      'Protected morning block — notifications off.',
      today,
      '09:30',
      '11:00',
      0,
      '#3B6E52',
      'Deep Work',
      projOsId,
      task1Id,
      now,
      now,
    );
    insertEvent.run(
      newId(),
      'Weekly Review & Next Week Planning',
      'Review completed tasks, inbox, and habits.',
      today,
      '15:00',
      '15:45',
      0,
      '#A8711A',
      'Planning',
      null,
      task3Id,
      now,
      now,
    );
    insertEvent.run(
      newId(),
      'Design Token & Theme Audit',
      'Check Warm Paper and Obsidian Calm parity.',
      addDaysIso(today, 1),
      '10:00',
      '11:15',
      0,
      '#2D5DA8',
      'Review',
      projOsId,
      task5Id,
      now,
      now,
    );

    // -----------------------------------------------------------------------
    // 10. Inbox Items (3 unprocessed)
    // -----------------------------------------------------------------------
    const insertInbox = db.prepare(`
      INSERT INTO inbox_items (id, content, source, processed, processed_type, processed_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    insertInbox.run(
      newId(),
      'Look up WebAudio oscillator envelopes for a gentle Pomodoro chime',
      'quick_capture',
      0,
      null,
      null,
      now,
    );
    insertInbox.run(
      newId(),
      'Idea: add a one-click "Convert to Evergreen Note" action from daily diary highlights',
      'scratchpad',
      0,
      null,
      null,
      now,
    );
    insertInbox.run(
      newId(),
      'Read: "The Architecture of Calm Tools" — save link to Reading List',
      'quick_capture',
      0,
      null,
      null,
      now,
    );

    // Rebuild full FTS5 index
    rebuildSearchIndex(db);
  });
}

/**
 * Initializes default settings when the settings table is empty, without inserting demo items.
 */
export function ensureDefaultSettings(db: DatabaseSync): void {
  const settingsCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM settings').get() as { cnt: number }
  ).cnt;
  if (settingsCount === 0) {
    saveSettings(db, { ...DEFAULT_SETTINGS, dailyIntentionDate: todayIso() });
  }
}

/**
 * Seeds starter demo data only if the primary content tables are empty.
 */
export function seedIfEmpty(db: DatabaseSync): void {
  const row = db
    .prepare(
      `
      SELECT
        (SELECT COUNT(*) FROM projects) +
        (SELECT COUNT(*) FROM tasks) +
        (SELECT COUNT(*) FROM notes) +
        (SELECT COUNT(*) FROM diary_entries) +
        (SELECT COUNT(*) FROM habits) AS total
    `,
    )
    .get() as { total: number };

  if (row.total === 0) {
    seedCoreDemoData(db);
  } else {
    ensureDefaultSettings(db);
  }
}

/**
 * Clears all existing data and re-seeds the realistic starter dataset.
 */
export function resetDemoData(db: DatabaseSync): void {
  withTransaction(db, () => {
    clearAllData(db);
    seedCoreDemoData(db);
  });
}
