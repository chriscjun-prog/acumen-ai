# Acumen verification map

The maintained source for verifying user-facing behavior of the Acumen web app in a normal Chrome. Read this index, then use the feature file as the recipe. Harness: `scripts/drive.mjs` (see [../SKILL.md](../SKILL.md)).

## Baseline preconditions

- Launch with `.claude/skills/verify-acumen/scripts/launch.sh --port 3010` (golden seed) and require `scripts/doctor.sh --port 3010` to exit 0.
- Never drive an instance this run did not start. One instance per checkout.
- No provider key exists: `LH_IGNORE_ENV_KEYS=1`, empty `auth.json`.
- Golden seed = 2 sessions (one practice, one teach), 10 sources in the graph (4 notes sources, 6 chat sources; 204 chains and 278 nodes shown in Chains).

## Driving conventions

- Prefer `data-testid` and ARIA labels (listed in SKILL.md) over coordinates or DOM order.
- Use `Ctrl` for shortcuts and `domClick` where the Next dev indicator covers a control.
- Start each recipe from the baseline state. `sessions` mutates a title; relaunch before repeating.

## Proof and skip reporting

- Screenshot the action and the resulting state; assert DOM plus API plus scratch files where state changes.
- Evidence lands in `.claude/skills/verify-acumen/.run/evidence/<timestamp>/<feature>/`.
- Report a path you could not exercise with the unmet precondition. Do not report it as verified through another path.

## Features

- [Home and composer gate](./home-and-composer.md) covers the Teach/Practice switch and submitting with no key.
- [Settings](./settings.md) covers the dialog, every tab, and Esc to close.
- [Keyboard shortcuts](./keyboard-shortcuts.md) covers the cheat sheet and sidebar toggle.
- [Sessions sidebar](./sessions-sidebar.md) covers listing, search, kind filter, open, and rename.
- [Knowledge graph](./knowledge-graph.md) covers the graph home, Chains table, search, and Ctrl+G.
- [Hosted mode](./hosted-mode.md) covers `LH_HOSTED=1`: refused key/sign-in/provider/prompt routes, the unavailable notice and the trimmed Settings. Needs a `--hosted` instance; `all` skips it.

## Not covered (needs a provider key)

Teach turns, Practice problems and conclude/recap, Pick ideas, research/demo/visual jobs, dictation (Deepgram key). Notes import, file attachment, flashcards, coding questions, community plugins and Claude Code were removed in the security cleanup; their absence is asserted by `home`, `settings` and `graph`. Roadmap items such as Topic cards and End session are not built yet.
