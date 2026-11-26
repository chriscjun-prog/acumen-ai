# Keyboard shortcuts

The `?` key opens a cheat sheet of every shortcut; Esc closes it. Ctrl/Cmd+B toggles the sessions sidebar.

## Sub-features

- `cheat-open` opens the cheat sheet with `?` outside a text field.
- `cheat-contents` lists the global shortcuts.
- `sidebar-toggle` collapses and restores the sidebar with Mod+B.

## How to get to it (user POV)

- Press `?` with focus outside a field.
- Press `Ctrl+B` / `Cmd+B`.

## Driving it with scripts/drive.mjs

Preconditions: healthy instance.

- **Cheat sheet.** `node .claude/skills/verify-acumen/scripts/drive.mjs shortcuts --port 3010`. The script blurs the focused element, presses `?`, waits for `cheat-sheet` (`1-cheat-sheet.png`) and requires "Open settings", "Graph view", "New session", "Search sessions", "Shortcut cheat sheet".
- **Close.** Esc removes `cheat-sheet`.
- **Sidebar.** `Ctrl+B`: the `[aria-label="Open sidebar"]` button's `aria-hidden` goes `"true"` to `"false"` (`2-sidebar-collapsed.png`); `Ctrl+B` again restores `"true"`.

## Gotchas

- A bare `?` typed into a text field does not open the sheet. Blur first.
- Sidebar geometry is not a collapse signal (it slides out of clip); use `aria-hidden`.
- The toggle persists in localStorage (`lh:` keys); each drive uses a fresh browser profile, so no carry-over.
- Bare shortcuts do not fire while typing.
