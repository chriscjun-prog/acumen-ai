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

- [Home and setup gate](./home-and-composer.md) covers the Topic cards and Practice with no key.
- [Settings](./settings.md) covers the dialog, every tab, and Esc to close.
- [Keyboard shortcuts](./keyboard-shortcuts.md) covers the cheat sheet and sidebar toggle.
- [Sessions sidebar](./sessions-sidebar.md) covers listing, search, kind filter, open, and rename.
- [Cold session load](./chat-cold-load.md) covers typing `/chat/<id>` into the address bar: each seeded session answers 200 and the server log shows no render error.
- [Knowledge graph on Home](./knowledge-graph.md) covers Home with no canvas, the Chains table, search, and Ctrl+G.
- [The knowledge graph page](./graph-page.md) covers the whole curriculum by Subtopic in gray for a fresh student, Home's link to it with no canvas, Practice this on one Subtopic and on two together opening cards on them, a missed card turning its Subtopic Shaky with "0 right, 1 missed · today", Learn this naming the Subtopic and never an Idea, the four labels with their history lines after a seeded record and a lesson, and the page load against 500 ms, on the real content checkout. Needs a `--seed content --script graph-page.json` instance with `LH_CONTENT_DIR` set; `all` skips it.
- [Hosted mode](./hosted-mode.md) covers `LH_HOSTED=1`: refused key/sign-in/provider/prompt routes, the unavailable notice and the trimmed Settings. Needs a `--hosted` instance; `all` skips it.
- [Practice on the scripted model](./practice-scripted.md) covers a Practice session with no key: the scripted problem, an answer through the dock, the conclude card and recap, and the end of the script. Needs a `--script` instance; `all` skips it.
- [Submit while the tutor replies](./busy-submit.md) covers Submit thinking disabled with `tutor is replying…` while a turn settles, nothing sent by a click or Enter, and the same Submit working once it settles. Needs a `--script` instance on `practice-basic.json`; `all` skips it.
- [Back to a session](./back-to-session.md) covers browser Back to a Practice session started from Home showing the posed problem, not an empty New session, Back after answering showing the conclude card with the dock closed, and Back after a header or sidebar rename showing the new title. Needs a `--script` instance on `practice-basic.json`; `all` skips it.
- [A continuation that runs on open](./load-continuation.md) covers a card and a Learn session whose record owes the tutor a turn, opened by address: the continuation's flip, with Skip and an answer box and no "Checking your answer…", and the tutor's reply show with no reload, and the record holds exactly one new turn. Needs a `--seed cards --script load-continuation.json` instance; `all` skips it.
- [Taught-only graph reads](./taught-graph.md) covers server start delivering the content checkout's Curriculum Graph into the graph, and the agents' `list_sessions` and `list_propositions` leaving out untaught Ideas before and after a lesson, while `GET /api/graph` keeps them. Needs a `--seed content --script` instance with `LH_CONTENT_DIR` set; `all` skips it.
- [End session and the Recap](./recap.md) covers End session in Practice (the scripted Practitioner writes the Recap, the record file holds one entry per Idea with its next return, the session ends) and in Learn (ends at once, no Recap). Needs a `--script recap.json` instance; `all` skips it.
- [Practice as cards](./practice-cards.md) covers the card screen: the front with its Level, tag, Type, Speak, Skip and progress, the retry flip with Another hint, the wrong-again flip with the model answer saved at pose time and the misconception, the right flip, Next and Skip posing the next card with no model call (timed against 300 ms), the answer rows in the record, and Done for now with its round summary. Needs a `--seed cards --script practice-cards.json` instance; `all` skips it.
- [Ways into Practice](./ways-in.md) covers Mixed review, opening on the weakest Idea and taking Topics in turn, and Paste your own question: the card tagged Your question in its Topic's deck, the tutor's worked answer on its reveal, its Idea coming back the next day, and a paste the bank can't place. Needs a `--seed ways-in --script ways-in.json` instance; `all` skips it.
- [Chat and Learn this on a flipped card](./learn-this.md) covers the chat on a flipped card leaving the card where it was, Learn this opening the Learn draft named by the card's Subtopic with no Idea shown, the Learn session carrying the card's Idea and its Practice session, and Back to your card reopening the same flipped card with its chat and a half-typed message. Needs a `--seed cards --script learn-this.json` instance; `all` skips it.
- [The progress line and Levels](./progress-line.md) covers each Topic card's "N / M cards · K to revisit" line from a seeded record and from a missed card, a Topic never practiced, Easy, Medium and Hard narrowing the deck in their own session, and no line or Level with the IB plugin off. Needs a `--seed progress --script progress-line.json` instance; `all` skips it.
- [The round summary](./round-summary.md) covers Done for now showing the Subtopics a card session improved and the ones to revisit with Learn this, a session left open getting the same summary on the next Home open (a second window, browser Back, Mod+G) while it stays open on the same card, Learn this opening a Learn draft named by the Subtopic with the missed Idea attached and no Idea shown, Back to your card, the record holding a summary once and keeping the last one written, and the sidebar following Next. Needs a `--seed cards --script round-summary.json` instance; `all` skips it.
- [The due card](./bank-practice.md) covers a version 1 Recap's due Idea coming back as the first card, tagged with the miss, and no page text showing its answer. Needs a `--seed bank --script bank-practice.json` instance; `all` skips it.
- [Automatic Recap](./auto-recap.md) covers a Practice session left open getting its Recap with no click when the learner opens Home (a second window, browser Back, Mod+G) or starts another session, while the session stays open with its half-typed answer, the Recap rewritten once per new answer, End session still ending it, and a Learn session never getting one. Needs a `--script auto-recap.json` instance; `all` skips it.
- [Topic home](./topics.md) covers the nine Topic cards and Mixed review, a Practice and an empty-goal Learn session tagged `accounting`, and the sidebar's Topic groups. Needs a `--script topics.json` instance; `all` skips it.
- [Off-topic goals and Switch](./off-topic-switch.md) covers the Prober's Switch card for an LBO goal typed into Accounting, Stay, and Switch carrying the goal to a new LBO Learn session. Needs a `--script off-topic-switch.json` instance; `all` skips it.
- [Learn these](./learn-these.md) covers the Recap's Learn these: one button in a Topic session and one per Topic in Mixed review, the Learn draft with the propositions attached and labels in the goal, and the Learn session whose first message attaches them for the Prober, whose graph reads stay taught-only. Needs a `--seed curriculum --script learn-these.json` instance; `all` skips it.
- [The deck's next card](./deck-next.md) covers the IB plugin's `deck-next` call returning, in order, the due Idea on a different question, the card skipped in an earlier session, the card on an Idea just taught, then an unseen card. Needs a `--seed deck` instance; `all` skips it.
- [A half-typed answer survives leaving the session](./draft-survives-leave.md) covers YOUR THINKING kept through Mod+G and the sidebar, kept to its own session, and empty once submitted, and on a card the half-typed answer, the hints opened on the retry and the half-typed retry. Needs a `--script draft-survives.json` instance, or `--seed cards --script draft-survives-cards.json` for the card half; `all` skips it.
- [Dictation key terms](./dictation-key-terms.md) covers the Deepgram socket URL carrying the session Topic's key terms, or the combined list with no Topic, read from the network log. Needs a `--script dictation-key-terms.json` instance; `all` skips it.
- [Statement Flow on the scripted model](./statement-flow.md) covers a Learn session where the teacher opens the Statement Flow one Accounting Event per check: step labels, hidden lines, section subtotals, Previous and Next, Show all lines, and the IB charts core plugin row. Needs a `--script statement-flow.json` instance; `all` skips it.

## Not covered

A real model's judgment needs a provider key. The scripted model proves the wiring of a turn, not what a model would say. Not yet driven on the scripted model: Teach turns beyond the Statement Flow, and research, demo and visual jobs. Transcription needs a Deepgram key, so only the request dictation sends is covered. Notes import, file attachment, flashcards, coding questions, community plugins and Claude Code were removed in the security cleanup; their absence is asserted by `home`, `settings` and `graph`.
