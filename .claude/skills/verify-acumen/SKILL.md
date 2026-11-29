---
name: verify-acumen
description: Launch and drive the Acumen AI web app (this repo, package name learnharness, Next.js) in browser-only mode in a normal Chrome, not Electron, and capture screenshot and file evidence. Use when you must prove a UI change, shortcut, settings, sidebar, knowledge-graph, scripted Practice turn, or Statement Flow works in the real running app.
---

# Verify Acumen (browser-only, plain Chrome)

Acumen ships as a **web app**. Verify it as a user would: `next dev` on localhost, opened in Chrome. Never use `desktop:dev` or Electron here. Browser-only mode switches on by itself when Electron did not start the server. It has no login.

All paths are relative to the repo root (`/Users/chrisjun/Acumen AI/app`). Helpers live in `.claude/skills/verify-acumen/scripts/`. Run commands from the repo root.

## What you can and cannot prove

- **Provable with no model key:** home (Topic cards) and its setup gate, settings, keyboard shortcuts, sidebar sessions (search, filter, open, rename), the Chains table, and hosted mode (`LH_HOSTED=1`). See [features/README.md](features/README.md).
- **Provable on the scripted model:** Practice as cards (the card screen, each flip, Next and Skip, the answer rows, Done for now, the chat on a flipped card, and Learn this with Back to your card), Mixed review and a pasted question as a Your question card, the knowledge graph page on the real content (gray for a fresh student, each label, the history line, Practice this on one or several Subtopics, Learn this, and every control by keyboard), a Practice turn end to end (pose, answer, conclude, recap), Topic cards starting Practice and Learn sessions that the sidebar groups by Topic, End session with the Recap and the Practice Record file, the automatic Recap of a Practice session left open, on the next Home open or session start, with the session staying open, the Prober's Switch card moving an off-topic goal to another Topic, the Recap's Learn these opening a Learn session with the missed propositions attached, a card session's round summary on Done for now and on the next Home open, a card or Learn session whose record owes the tutor a turn showing that turn's result when it opens, and a Learn session that opens the Statement Flow, with `launch.sh --script`. The server answers every model call from a JSON script (`LH_SCRIPTED_MODEL`), free and the same every run. Write a new script under `scripts/model-scripts/` for another turn shape. See [features/practice-scripted.md](features/practice-scripted.md) and [features/statement-flow.md](features/statement-flow.md).
- **Not provable here:** a real model's judgment, such as what it poses or how it grades. That needs a provider key and spends money. The launcher hides all env keys (`LH_IGNORE_ENV_KEYS=1`). Report such behavior as unverified. Do not fake a key.
- The product is mid-rebrand from LearnHarness. The page title and UI still say "Learning Harness".

## Launch

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3010          # seeded with golden fixtures (default)
.claude/skills/verify-acumen/scripts/launch.sh --port 3010 --seed none   # empty data dir
.claude/skills/verify-acumen/scripts/launch.sh --port 3010 --seed curriculum   # golden plus a Curriculum Graph source (scripts/seed-curriculum.mjs)
.claude/skills/verify-acumen/scripts/launch.sh --port 3010 --seed deck   # golden plus a synthetic curriculum, bank and Practice Record, for the deck-next feature (scripts/seed-deck.mjs)
LH_CONTENT_DIR=/path/to/content .claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed content --script .claude/skills/verify-acumen/scripts/model-scripts/taught-graph.json   # golden served with a content checkout, for the taught-graph feature
LH_CONTENT_DIR=/path/to/content .claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed content --script .claude/skills/verify-acumen/scripts/model-scripts/graph-page.json   # the same, for the graph-page feature
.claude/skills/verify-acumen/scripts/launch.sh --port 3010 --seed cards --script .claude/skills/verify-acumen/scripts/model-scripts/practice-cards.json   # three synthetic cards on a synthetic curriculum and no record, for the practice-cards feature (scripts/seed-cards.mjs)
.claude/skills/verify-acumen/scripts/launch.sh --port 3010 --seed ways-in --script .claude/skills/verify-acumen/scripts/model-scripts/ways-in.json   # six synthetic cards in three Topics and two Ideas due back, for the ways-in feature (scripts/seed-ways-in.mjs)
.claude/skills/verify-acumen/scripts/launch.sh --port 3010 --seed cards --script .claude/skills/verify-acumen/scripts/model-scripts/round-summary.json   # the same seed, for the round-summary feature
.claude/skills/verify-acumen/scripts/launch.sh --port 3010 --seed progress --script .claude/skills/verify-acumen/scripts/model-scripts/progress-line.json   # synthetic cards in every Topic and a Practice Record from yesterday, for the progress-line feature (scripts/seed-progress.mjs)
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --hosted      # LH_HOSTED=1 (Acumen hosted mode)
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --script .claude/skills/verify-acumen/scripts/model-scripts/practice-basic.json   # LH_SCRIPTED_MODEL
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --script .claude/skills/verify-acumen/scripts/model-scripts/topics.json   # for the topics feature
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --script .claude/skills/verify-acumen/scripts/model-scripts/recap.json    # for the recap feature
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed bank --script .claude/skills/verify-acumen/scripts/model-scripts/bank-practice.json   # for the bank-practice feature
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --script .claude/skills/verify-acumen/scripts/model-scripts/auto-recap.json   # for the auto-recap feature
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --script .claude/skills/verify-acumen/scripts/model-scripts/off-topic-switch.json   # for the off-topic-switch feature
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --script .claude/skills/verify-acumen/scripts/model-scripts/dictation-key-terms.json   # for the dictation-key-terms feature
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed curriculum --script .claude/skills/verify-acumen/scripts/model-scripts/learn-these.json   # for the learn-these feature
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --script .claude/skills/verify-acumen/scripts/model-scripts/draft-survives.json   # for the draft-survives-leave feature
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed cards --script .claude/skills/verify-acumen/scripts/model-scripts/draft-survives-cards.json   # for its card half
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed cards --script .claude/skills/verify-acumen/scripts/model-scripts/learn-this.json   # for the learn-this feature
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed cards --script .claude/skills/verify-acumen/scripts/model-scripts/load-continuation.json   # for the load-continuation feature
```

What it does:
- Refuses ports 3000-3004 (the owner's standing assignments), an occupied port, and any other `next dev` in this checkout (Next 16 allows one dev server per checkout). It never touches an instance it did not start.
- Runs `npm run plugins:setup` once if any `plugins/*/` folder with a `package.json` has no `node_modules` (needs network, about 15 seconds). This is verification scaffolding that stays on disk, ignored by git.
- Creates a scratch data dir and an empty `auth.json` under `.claude/skills/verify-acumen/.run/instances/<port>/`, copies `tests/fixtures/golden-data/` in when seeded, and starts `npm run dev` with `LH_DATA_DIR`, `LH_AUTH_FILE`, `LH_IGNORE_ENV_KEYS=1`, `PORT`.
- With `--script FILE`, copies FILE to `.run/instances/<port>/script.json` and sets `LH_SCRIPTED_MODEL` to that copy. The server stops at startup if the script is malformed or the instance is also `--hosted`, and the launcher prints the log tail.
- First `next dev` may print a one-time upgrade notice and exit. The launcher retries once by itself.
- Waits until `GET /` and `GET /api/chats` both return 200, then compiles every route under `app/` at once (`OPTIONS` for each route handler and `GET` for each page; Next answers `OPTIONS` itself, and the one route that defines it only checks access and returns 204), and only then prints `READY http://localhost:<port>`. `next dev` compiles a route on its first request in each server process, so without this a cold first drive spends its waits on compiles. Expect 75 to 110 seconds after `rm -rf .next`, less with a warm `.next`. A `warning:` line means some routes did not answer within 300 seconds, so the first drive can still wait on a compile.

Teardown is `scripts/cleanup.sh` (see Cleanup).

## Doctor

```bash
.claude/skills/verify-acumen/scripts/doctor.sh --port 3010
```

Read-only. Exit 0 means: the recorded wrapper is alive, the port is owned by a process whose cwd is this checkout and whose pid matches the one recorded at launch, `/` and `/api/chats` answer 200, the session count is visible (golden seed = 2), Chrome and `puppeteer-core` exist. Run it first whenever anything looks off. If it fails, run cleanup and relaunch instead of driving.

## Drive

Harness: `puppeteer-core` (already a dependency) driving `/Applications/Google Chrome.app` headless. Override with `CHROME_PATH`. One script covers every mapped feature:

```bash
node .claude/skills/verify-acumen/scripts/drive.mjs <home|settings|shortcuts|sessions|chat-cold-load|graph|hosted|practice-scripted|busy-submit|back-to-session|load-continuation|recap|auto-recap|taught-graph|topics|off-topic-switch|dictation-key-terms|bank-practice|learn-these|statement-flow|deck-next|draft-survives-leave|practice-cards|ways-in|progress-line|learn-this|round-summary|graph-page|all> --port 3010 [--out DIR]
```

`all` runs every feature except `hosted`, `practice-scripted`, `busy-submit`, `back-to-session`, `load-continuation`, `recap`, `auto-recap`, `taught-graph`, `topics`, `off-topic-switch`, `dictation-key-terms`, `bank-practice`, `learn-these`, `statement-flow`, `deck-next`, `draft-survives-leave`, `practice-cards`, `ways-in`, `progress-line`, `learn-this`, `round-summary` and `graph-page`. `hosted` needs an instance launched with `--hosted`, `practice-scripted`, `busy-submit` and `back-to-session` need one launched with `--script`, `topics` needs `--script .../topics.json`, `recap` needs `--script .../recap.json`, `auto-recap` needs `--script .../auto-recap.json`, `off-topic-switch` needs `--script .../off-topic-switch.json`, `dictation-key-terms` needs `--script .../dictation-key-terms.json`, `taught-graph` needs `--seed content --script .../taught-graph.json` with `LH_CONTENT_DIR` set to a content checkout, `bank-practice` needs `--seed bank --script .../bank-practice.json`, `learn-these` needs `--seed curriculum --script .../learn-these.json`, `statement-flow` needs `--script .../statement-flow.json`, `deck-next` needs `--seed deck`, `draft-survives-leave` needs `--script .../draft-survives.json`, or `--seed cards --script .../draft-survives-cards.json` for its card half, `practice-cards` needs `--seed cards --script .../practice-cards.json`, `ways-in` needs `--seed ways-in --script .../ways-in.json`, `progress-line` needs `--seed progress --script .../progress-line.json`, `learn-this` needs `--seed cards --script .../learn-this.json`, `load-continuation` needs `--seed cards --script .../load-continuation.json`, `round-summary` needs `--seed cards --script .../round-summary.json`, and `graph-page` needs `--seed content --script .../graph-page.json` with `LH_CONTENT_DIR` set to a content checkout. There is one instance per checkout, so run them one after the other. Each feature takes screenshots of the action and the result, asserts end state (DOM, `/api/*`, and files in the scratch data dir), prints `PASS`/`FAIL` lines, writes `result.json`, and exits 1 on any failure. The `sessions` feature renames a seeded chat, so relaunch (fresh seed) before repeating a full run.

For ad-hoc checks write a throwaway script outside the repo that imports the helpers:

```js
import { open, chord, domClick, rowTitles, text, ids, W } from "/Users/chrisjun/Acumen AI/app/.claude/skills/verify-acumen/scripts/drive.mjs";
const { page, goHome, browser } = await open({ port: 3010 });
await goHome();
```

Stable handles (all real, from the source):
- `data-testid`: `new-session`, `new-session-practice`, `session-search`, `session-row`, `session-group` (a sidebar Topic heading), `kind-filter-teach|practice|all`, `settings-entry`, `settings-dialog`, `settings-nav-<keys|agent|appearance|graph|keyboard|general|core-plugins>`, `settings-content`, `topic-cards`, `topic-card-<id>`, `topic-learn-<id>`, `topic-practice-<id>`, `topic-line-<id>` (the card's progress line), `topic-level-<id>-<level id>` (Easy, Medium or Hard; only while a deck is loaded), `mixed-review`, `mixed-review-practice`, `paste-question`, `paste-question-input`, `paste-question-practice`, `paste-question-error` (Paste your own question), `graph-page-entry` and `graph-page-link` (Home's Knowledge graph row and its Open link; only while a deck names a graph page), `plugin-graph-actions` (Home's rail of plugin actions placed on the graph; only while a plugin places one), `setup-cta-keys`, `open-chain-table`, `chain-table`, `chain-table-search`, `chain-table-close`, `chain-practice-done`, `cluster-checkbox-<source>`, `cheat-sheet`, `ctx-rename`, `ctx-delete`, `ctx-export-md`, `session-rename-input`, `problem-card`, `user-message`, `practice-dock`, `practice-thinking-field`, `practice-send`, `conclude-card`, `next-problem-button`, `end-session` (the session header's End session), `practice-end-line`, `session-ended` (the notice in place of an ended session's composer), `recap`, `recap-solid`, `recap-learn-next`, `recap-careless`, `topic-switch` (the IB plugin's Switch card), `topic-switch-go`, `topic-switch-stay` (each wraps a host button), `learn-these-<topic id>` (wraps the Recap's Learn these host button), `practice-props-chip` (the draft's Pick nodes chip, showing its attached or picked node count), `graph-context-card`, `graph-context-toggle`, `graph-context-body` (a session's attached propositions in the transcript), `composer` (the session composer), `plugin-ib-charts`, `statement-flow`, `statement-flow-step`, `statement-flow-event`, `statement-flow-previous`, `statement-flow-next`, `statement-flow-show-all`, `statement-flow-balance`, and the card screen's `practice-card` (with `data-phase` front, grading, retry, right or wrong-again, and `data-card`, the problem ID), `card-tag`, `card-question`, `card-type`, `card-speak`, `card-skip`, `card-answer`, `card-submit`, `card-your-answer`, `card-checking`, `card-flip-right`, `card-flip-retry`, `card-flip-wrong-again`, `card-flip-line`, `card-hint`, `card-another-hint`, `card-model-answer`, `card-misconception`, `card-next`, `card-progress`, `card-deck-empty`, `card-learn-this` (Learn this on a flipped card), `card-chat`, `card-chat-line` (with `data-from` learner or tutor), `card-chat-input`, `card-chat-send`, `back-to-card` (the header's Back to your card in a Learn session that Learn this opened) and `done-for-now` (the header's Done for now in a card session, in place of `end-session`), and the round summary's `round-summary`, `round-summary-improved`, `round-summary-revisit`, `round-summary-item`, `round-summary-label` (a Subtopic's label) and `round-summary-learn` (its Learn this button), and the knowledge graph page's `graph-page` (with `data-ready` once drawn), `graph-subtopic` (with `data-subtopic`, the Subtopic ID, and `data-state`: new, taught, shaky, holding or solid), `graph-open` (tap to show its detail), `graph-select` (its checkbox), `graph-detail`, `graph-detail-label`, `graph-detail-history`, `graph-practice` and `graph-learn` (each wraps a host button), `graph-selection`, `graph-practice-selected`, `graph-clear` and `graph-error`.
- ARIA: `input[aria-label="Search sessions"]`, `div[aria-label="What do you want to learn?"]` (the `/chat/new` composer; `Paste your own question` in Practice mode), `[aria-label="Open sidebar"]` (its `aria-hidden` is `"false"` only when the sidebar is collapsed).
- Routes: `/` (Home: the Topic cards, with no canvas), `/plugins/ib/graph` (the knowledge graph page), `/chat/new`, `/chat/new?topic=<id>` (a Topic's Learn), `/chat/new?topic=<id>&draft=<id>` (the same with the goal box filled in from this tab's session storage, where Switch goes), `/chat/new?topic=<id>&attach=<proposition id>` (repeatable; the draft starts with those propositions attached, where Learn these goes), `/chat/new?cardSession=<Practice session id>` (the Learn draft for that session's card, where Learn this goes), `/chat/new?cardSession=<Practice session id>&revisit=<Subtopic label>` (the Learn draft for a Subtopic the round summary says to revisit, where its Learn this goes), `/chat/new?topic=<id>&attach=<Idea id>&label=<Subtopic name>` (the Learn draft named by a Subtopic, where the graph page's Learn this goes), `/chat/<id>`, `/settings`. Session open is a client navigation: wait for `location.pathname` to start with `/chat/`. The launcher compiles every route before `READY`, but browser code that loads on demand still compiles on its first use, so the first visit to a screen can take a few seconds longer.
- Keys: `Ctrl+,` settings, `Ctrl+B` sidebar, `Ctrl+G` Home, `?` cheat sheet (outside a text field). The app accepts Ctrl or Cmd on every platform.

Traps:
- The Next dev indicator (orange "Insight" pill, bottom-left) covers the Settings entry. A real mouse click there opens Next's own menu. Use `Ctrl+,` or `domClick`.
- Expected console noise with no keys: `404 /favicon.ico` and `503 /api/stt/token` (no Deepgram key). Anything else is a finding.
- Do not use `chrome-devtools-axi` here: in this environment `open` left the tab on `about:blank` and `snapshot` failed on a missing page id. `puppeteer-core` is the tested path.

## Evidence

Everything goes to `.claude/skills/verify-acumen/.run/evidence/<timestamp>/<feature>/` (git-ignored): numbered screenshots plus `result.json` with each check and any unexpected HTTP errors. Cleanup never deletes this folder. Name that path in your report.

Proof standards:
- Drive the real user path: keyboard shortcuts, typing, right-click menus. Do not call internal setters or test-only endpoints.
- Capture the action and the resulting state, not only the final screen (every feature screenshots both).
- Check side effects next to what is visible. Example: the rename is confirmed in the sidebar, in `GET /api/chats`, and in a file under the scratch `data/chats/`. "No session created" is confirmed against `/api/chats`.
- The scratch data dir is the only mutable state. `LH_DATA_DIR` isolates app records, not every external effect. Ambient env keys are hidden, but never point the launcher at a personal profile.
- If a precondition is missing (seed absent, no key), the feature fails or is reported unverified with the reason. Do not weaken the assertion.

## Cleanup

```bash
.claude/skills/verify-acumen/scripts/cleanup.sh --port 3010
```

Stops only the pids recorded at launch (`.run/instances/<port>/pids`), waits for them to exit (SIGKILL only on those pids), refuses to finish if an unrecorded listener still holds the port, then deletes that instance's scratch data. Never kill by process name. Run it after every failed attempt too, so no `next` process or port 3010 is stranded.

## Isolation

One instance per checkout, because Next dev locks the checkout. The launcher refuses to start beside another `next dev` here and never drives a server it did not start. `plugins:build-core` and `public/plugin-authoring` are generated, git-ignored, and shared by the checkout.
