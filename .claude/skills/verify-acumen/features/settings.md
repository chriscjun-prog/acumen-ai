# Settings

A dialog with seven tabs (Providers, Agent, Appearance, Graph, Keyboard, General, Core plugins). There is no Community plugins tab (removed). It opens from the sidebar Settings entry or Ctrl/Cmd+, and closes on Esc.

## Sub-features

- `settings-open` opens the dialog by shortcut.
- `settings-tabs` renders content for each of the seven tabs. Core plugins lists Drawing Pad and Rich Code Blocks only (no Flashcards or Coding Questions), with no plugins directory or authoring download; `GET /api/plugins` has no `directory` and `POST /api/plugins` is 405. Providers has no External CLI (Claude Code) group. The Agent tab has no File access row and no `pdf` tool toggle (both removed); `tool-row-research` is still there.
- `settings-close` closes it with Esc.

## How to get to it (user POV)

- Press `Ctrl+,` (or `Cmd+,`).
- Click `SETTINGS` at the sidebar bottom (`settings-entry`).

## Driving it with scripts/drive.mjs

Preconditions: healthy instance.

- **Open.** `node .claude/skills/verify-acumen/scripts/drive.mjs settings --port 3010`. The script presses `Ctrl+,` and waits for `settings-dialog` (`1-settings-open.png`).
- **Each tab.** Clicks `settings-nav-keys|agent|appearance|graph|keyboard|general|core-plugins` and requires non-empty `settings-content` that is not still "Loading" (`2-tab-<name>.png`).
- **Close.** Esc removes `settings-dialog`.

## Gotchas

- The Next dev indicator covers `settings-entry`; real clicks open Next's menu. Use the shortcut or a DOM click.
- Providers shows "Loading keys…" briefly on first open; the script waits 500 ms per tab and requires more than a loading string.
- General is short (about 35 characters in dev) because the updater does not run in development.
