# Sessions sidebar

The sidebar lists saved sessions with a search box and a Teaching / Practice / All filter. Rows sit under Topic headings in home-page order, then **Other sessions** for sessions with no Topic (the golden seed's two). A row opens the session at `/chat/<id>`; the context menu renames, exports, or deletes it.

## Sub-features

- `sessions-list` shows every saved session.
- `sessions-search` narrows rows by title text.
- `sessions-filter` filters by kind.
- `sessions-open` opens a saved session and renders its messages.
- `sessions-rename` renames through the context menu and persists to disk.
- `sessions-groups`: Topic headings and Other sessions. The `topics` feature drives them, since only a new session has a Topic.

## How to get to it (user POV)

- Sidebar rows under `SESSIONS`; `Ctrl+Shift+F` focuses search.
- Right-click a row for Rename, Export Markdown, Delete.

## Driving it with scripts/drive.mjs

Preconditions: **golden seed** (2 sessions: a practice "test session. ask a few questions" and a teach "test session, no probing or teaching required…"). With `--seed none` the feature fails by design.

- **List.** `node .claude/skills/verify-acumen/scripts/drive.mjs sessions --port 3010`. Rows equal `GET /api/chats` count (`1-sidebar.png`).
- **Search.** Types `no probing` into `input[aria-label="Search sessions"]`; one row remains (`2-search.png`).
- **Filter.** `kind-filter-practice` shows only practice rows; `kind-filter-all` restores.
- **Open.** Click `session-row`; wait for `/chat/<id>`; `problem-card` or `user-message` renders (`3-session-open.png`) and `data/chats/<id>.json` exists in the scratch dir.
- **Rename.** Right-click the first row, choose `ctx-rename`, type a new title in `session-rename-input`, Enter (`4-context-menu.png`, `5-after-rename.png`). The title shows in the sidebar, in `GET /api/chats`, and inside a scratch chat file.

## Gotchas

- Rename mutates the seed. Relaunch for a clean repeat, since the search needle is an unrenamed title.
- Opening a session compiles the route on first use; allow 90 seconds.
- `F2` rename did not open the inline editor in a headless run; the context menu is the tested path.
- Delete (`ctx-delete`) is mapped but not yet driven by the script.
