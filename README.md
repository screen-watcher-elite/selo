<p>
  <img src="public/logo.svg" width="56" alt="Selo logo" />
</p>

# Selo

Minimalist, local-first personal workspace for projects, tasks, daily diary, knowledge graph, habits, focus sessions, and personal data vault.

Built with React 19, TypeScript, Tailwind CSS, Express, and Node 24's built-in `node:sqlite` + FTS5 — zero cloud accounts, zero telemetry, and your data stays on your own disk.

## Features

- **Today Command Center** — Time-aware greeting, editable daily intention, inline multi-target quick capture (`Task` / `Inbox` / `Note`), overdue & due tasks, active project pulse bars, habit check-ins, and focus summary.
- **Inbox & Quick Scratchpad (`Alt+S`)** — Frictionless thought capture from anywhere with one-click promotion into a Task, Note, Bookmark, or Today's Diary entry.
- **Projects & Milestones** — Progress tracking, Markdown specs, milestone checklists, scoped tasks, and linked notes, bookmarks, and files.
- **Tasks Workspace** — Switchable **List**, **5-column Kanban Board**, and **Eisenhower 2×2 Matrix**, plus subtasks, tags, time tracking, and `daily` / `weekly` / `monthly` recurrence.
- **Unified Calendar** — Month, Week, and Day views combining time blocks, task due dates, milestones, and diary mood indicators.
- **Editorial Diary & Year-in-Pixels** — Distraction-free serif Markdown editor with `/` slash commands, mood & energy tracking, gratitude & highlights, automatic daily activity rollups, **On This Day** flashbacks, and a 365-day mood heatmap.
- **Habits & Goals (OKRs)** — Boolean & numeric daily habits, streak counters, 90-day consistency heatmap, and goals with weighted Key Results.
- **Focus Studio & Web Audio Soundscapes** — Pomodoro, Deep Work, and Stopwatch timer linked to tasks/projects, persistent floating mini-timer, and procedural Web Audio ambient noise (*Soft Rain*, *Brown Noise*, *Fireplace Crackle*, *Calm Hum*).
- **Knowledge Base & Interactive Graph** — Nested folders, starter templates, `[[wiki-link]]` autocomplete & backlinks, and an interactive SVG Knowledge Graph.
- **Personal Data Vault** — Custom typed spreadsheet-like Collections (with RFC-4180 CSV import/export), Bookmarks locker, Code Snippets with 1-click copy, and disk-backed File Vault with in-app preview.
- **Analytics & Weekly Review Wizard** — 4 SVG charts plus a guided 4-step end-of-week review that publishes directly to your Diary.
- **Settings & Data Sovereignty** — Warm Paper Light & Obsidian Dark themes, 5 accent palettes, local PIN lock, full JSON Backup & Restore, and Markdown export.

## Requirements

- **Node.js 24+** (uses built-in `node:sqlite` and FTS5 — no native C++ build tools required)

## Quick Start

```bash
git clone https://github.com/screen-watcher-elite/selo.git
cd selo
npm install
npm run build
npm start
```

Open **http://localhost:3001** in your browser.

For development with Vite HMR:

```bash
npm run dev
```

Open **http://localhost:5173** (API runs on `:3001`).

### Windows Desktop App Shortcut (Optional)

Run `scripts/launch-selo.vbs` (or create a shortcut to it using `assets/selo.ico`) to silently launch the local server and open Selo in a standalone Chrome/Edge app window. Stop the background server anytime with `scripts/stop-selo.ps1`.

## Keyboard Shortcuts

- `Ctrl / Cmd + K` — Global FTS5 Search & Command Palette
- `Alt + S` — Quick Scratchpad Drawer
- `Ctrl + \` — Zen Mode (hide sidebar)
- `?` — Show all keyboard shortcuts

## Local-First Privacy

All workspace data is stored locally in `data/self-manage.db` (SQLite WAL + `synchronous = FULL`), uploaded files in `data/uploads/`, and rolling 7-day SQLite snapshots in `data/backups/`. The `data/` directory is gitignored so personal data is never committed.

## Scripts

- `npm run dev` — Run Express API (`tsx watch`) + Vite dev server
- `npm run build` — Build frontend (`dist/`) and server bundle (`dist-server/index.mjs`)
- `npm start` — Run the production server (`http://localhost:3001`)
- `npm run typecheck` — Strict TypeScript check for client and server
- `npm test` — Run backend Vitest integration suite
