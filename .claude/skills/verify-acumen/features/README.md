# Acumen verification map

The maintained source for verifying user-facing behavior of the Acumen web app in a normal Chrome. Read this index, then use the feature file as the recipe. Harness: `scripts/drive.mjs` (see [../SKILL.md](../SKILL.md)).

## Baseline preconditions

- Launch with `.claude/skills/verify-acumen/scripts/launch.sh --port 3010` (golden seed) and require `scripts/doctor.sh --port 3010` to exit 0.
- Never drive an instance this run did not start. One instance per checkout.
- No provider key exists: `LH_IGNORE_ENV_KEYS=1`, empty `auth.json`. A `--script` instance answers model calls from a script instead (see [Practice on the scripted model](./practice-scripted.md)).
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
- [Practice on the scripted model](./practice-scripted.md) covers a Practice session with no key: the scripted problem, an answer through the dock, the conclude card and recap, and the end of the script. Needs a `--script` instance; `all` skips it.
- [Taught-only graph reads](./taught-graph.md) covers the agents' `list_sessions` and `list_propositions` leaving out untaught Curriculum Graph propositions, while the graph view keeps them. Needs a `--seed curriculum --script` instance; `all` skips it.
- [Statement Flow on the scripted model](./statement-flow.md) covers a Learn session where the teacher opens the Statement Flow one Accounting Event per check: step labels, hidden lines, Previous and Next, Show all lines, and the IB charts core plugin row. Needs a `--script` instance; `all` skips it.

## Not covered

A real model's judgment needs a provider key. The scripted model proves the wiring of a turn, not what a model would say. Not yet driven on the scripted model: Teach turns beyond the Statement Flow, Pick ideas, and research, demo and visual jobs. Dictation needs a Deepgram key. Notes import, file attachment, flashcards, coding questions, community plugins and Claude Code were removed in the security cleanup; their absence is asserted by `home`, `settings` and `graph`. Roadmap items such as Topic cards and End session are not built yet.
