# Build plan: Phase 3 product features

Goal: get from the cleaned-up LearnHarness on `main` (`d151702`) to the launch features in [ROADMAP.md](ROADMAP.md) Phase 3. Every change must be verifiable in the running app, not just in tests.

Written 2026-11-24. This is a checklist. Each PR below is one change with its own evidence. Execution starts only on the owner's go. Terms are in [GLOSSARY.md](../../GLOSSARY.md).

Updated 2026-11-27. The owner made Practice a deck of cards ([DECISIONS.md](DECISIONS.md), "Practice", decided 2026-11-27). Each first-plan PR below now has a **Status** line. The new phase, [Practice as cards](#practice-as-cards-planned-2026-11-27), follows S2.

Updated 2026-11-29. Every PR in both plans has landed or been superseded, and each **Status** line says which. The last one, R1 (#35), retired the legacy Practice paths. The owner closed #10 and #13 unmerged, so H1 stays superseded by D6 (#27).

## What changes

1. **Two foundation PRs come first.**
   - A scripted fake model for the dev server, so `verify-acumen` can drive real Learn and Practice turns without a paid key.
   - The IB core plugin, with the shared data types every later PR uses.
2. **Four code lanes then run in parallel**, each in its own worktree and its own files:
   - Home and Topics
   - Graph core
   - Practice
   - Statement Flow
3. **Three human lanes run alongside them.** Their results feed specific PRs. They are listed at the end.

## Landing order and dependency graph

```
F0 CI triage
├── F1 scripted model (lever) ─┐
├── F2 IB plugin + types ──────┼── T1 Topic home ── O1 off-topic Switch
│                              │        │      └── K1 dictation key terms   (needs term lists)
│                              │        └──────┐
│                              └── R1 End session + Recap + Practice Record
│                                       ├── P1 bank tool + numeric checks
│                                       ├── H1 progress line   (needs T1)
│                                       ├── A1 auto-Recap
│                                       └── L1 Learn these     (needs G1)
├── G1 taught-only graph filter ── M1 pasted-question matching   (needs Curriculum Graph)
└── S1 Accounting Event engine ── S2 Statement Flow renderer   (needs event library content)
```

| PR | Depends on | Lane | Files it may touch (expected, confirmed in its plan step) | Status (2026-11-29) |
| --- | --- | --- | --- | --- |
| F0 | none | foundation | tests only | done |
| F1 | F0 | foundation | `src/server/`, `src/agent/` engine wiring, `.claude/skills/verify-acumen/` | done |
| F2 | F0 | foundation | `plugins/ib/` (new), `core-plugins.json`, plugin host default-enable | done |
| T1 | F1, F2 | Home and Topics | `app/page.tsx`, home and sidebar components, session record (topic field), verify feature file | done, #6 |
| O1 | T1 | Home and Topics | `plugins/ib/` instructions only | done, #7 |
| K1 | T1 | Home and Topics | dictation client and the STT token route | done, #9 |
| G1 | F0 | Graph core | `src/agent/tools/graph.ts`, `src/core/session-clusters.ts`, graph tests | done, #2 |
| L1 | R1, G1 | Graph core | session start path (attached propositions), Recap button | done, #11 |
| R1 | F1, F2, T1 | Practice | `plugins/ib/` record and Recap tool, chat header (End session), verify feature file | done, #8, partly superseded |
| P1 | R1 | Practice | `plugins/ib/` bank tool and numeric checker | split: P1a #14, P1b #20; #10 closed unmerged, superseded |
| H1 | T1, R1 | Practice | host API for a card line, `plugins/ib/` | superseded by D6 (#27); #13 closed unmerged |
| A1 | R1 | Practice | `plugins/ib/` idle timer, server stop hook | done, #12, replaced by A2 (#18) |
| M1 | G1 + Curriculum Graph | Practice | `plugins/ib/` matcher tool | replaced by D4 (#29) |
| S1 | F0 | Statement Flow | `plugins/ib-charts/` (new, separate from `plugins/ib/`) | done, #1 |
| S2 | S1 | Statement Flow | `plugins/ib-charts/` renderer, verify feature file | done, #5 |

**Review-gated** (they change an interaction, so they wait for the owner's review before merge): T1, O1, R1, H1, A1, L1, S2.

**Shared files.**
- No PR edits `ROADMAP.md` or `DECISIONS.md`. The owner session updates them at each merge, so parallel lanes never collide on docs.
- Statement Flow gets its own plugin folder for the same reason.
- `verify-acumen` gets one new feature file per PR. `drive.mjs` stays shared, and each PR adds only its own feature function.

---

## F0. Triage the 3 local test failures

**Status:** Done 2026-11-25, merged as the F0 foundation branch (`91ba3035`).

- [ ] Depends on: none.
- [ ] Change: find out why 3 tests fail locally. CI on `d151702` decides it: if CI is green, the failures depend on this Mac's environment. Fix or document them.
- [ ] Result: a green local run, or a note in the test README naming each environment-only failure.
- [ ] Verification: unit, the full suite run locally plus CI on `main`. Live and perf: none, since nothing a user sees changes.

## F1. Scripted model for the dev server (the lever)

**Status:** Done 2026-11-25, merged as the F1 foundation branch (`5e871c86`).

Why first: `verify-acumen` cannot prove any Learn or Practice turn today, because those need a paid key. The tests already have a scripted fake engine (`createFauxCore` in `tests/practice-flow.test.ts`; `teacher-agent.ts` and `chat-handler.ts` accept an injected engine). Exposing it to the dev server means every Phase 3 PR can be proven live, for free and the same way every time.

- [ ] Depends on: F0.
- [ ] Change: `LH_SCRIPTED_MODEL=<script.json>` makes the dev server answer each turn from a script of text and tool calls. It is refused when `LH_HOSTED=1` or `NODE_ENV=production`. `launch.sh` gets `--script <file>`.
- [ ] Result: `verify-acumen` drives a Practice session that shows one problem, takes an answer and concludes, with no key.
- [ ] Verification:
  - Unit: the script loader rejects a malformed script, and the switch is refused in hosted mode.
  - Live: a new `practice-scripted` feature passes in `drive.mjs`.
  - Perf: none.

## F2. IB core plugin and shared types

**Status:** Done 2026-11-25, merged as the F2 foundation branch (`c5aba7ec`).

- [ ] Depends on: F0.
- [ ] Change: add `plugins/ib/`, bundled and enabled by default. It needs a small host change, because core plugins default to disabled. Define the shared types once:
  - `TopicId` and `Level`, parsed from `content/topics.json`.
  - `BankItem`, parsed at the boundary from the content repo's JSONL, invalid items rejected.
  - `IdeaId`: a proposition ID or a written label.
  - `PracticeRecordEntry`: Idea, Topic, outcome (solid, missed or careless), date, next return.
  - In dev the bank loads from `LH_CONTENT_DIR`, the local `Acumen AI/content` checkout. It is never bundled.
- [ ] Result: the plugin shows as enabled in Settings, and it loads all 1,877 bank items.
- [ ] Verification:
  - Unit: parse every item in the content repo. A broken item is rejected with its ID named.
  - Live: the `settings` feature asserts the IB plugin is listed and enabled.
  - Perf: bank load time at server start. Measure the baseline first. Fail above 500 ms.

## T1. Topic home (ROADMAP step 9, home part)

**Status:** Done 2026-11-26, PR #6. D4 (#29) renamed its Free for all entry to Mixed review, and D6 (#27) added the Level buttons for owner answer 7.

- [ ] Depends on: F1, F2.
- [ ] Change:
  - Nine Topic cards from `topics.json`, each with Learn and Practice.
  - A Free for all entry.
  - Sessions record their Topic, and the sidebar groups them by Topic.
  - Learn opens the existing goal box scoped to the Topic, and an empty goal is allowed.
- [ ] Result: clicking Accounting, then Practice, starts a Practice session tagged `accounting`, which appears under Accounting in the sidebar.
- [ ] Verification:
  - Unit: the session record round-trips the Topic, and an old session with no Topic shows as ungrouped.
  - Live: a new `topics` feature, using the scripted model. It checks the card click, the session file's `topic` field, and the sidebar group.
  - Perf: none.
- [ ] Owner review before merge.

## O1. Off-topic goals and Switch

**Status:** Done 2026-11-26, PR #7.

- [ ] Depends on: T1.
- [ ] Change: the Topic instruction for the Prober covers three cases:
  - An off-topic IB goal gets a Switch offer to the right Topic. The student can also Stay or mix.
  - A non-IB goal is declined.
- [ ] Result: in the Accounting Learn session, typing "teach me LBO returns" offers a Switch to LBO.
- [ ] Verification:
  - Unit: the instruction is registered for the prober target only.
  - Live: the scripted model is given the Switch tool call, and the Switch control renders and moves the session to LBO.
  - Real-model check: deferred to the model test (step 8), because a script cannot prove the model's judgment. Recorded as unproven.
- [ ] Owner review before merge.

## K1. Dictation key terms

**Status:** Done 2026-11-26, PR #9.

- [ ] Depends on: T1 and the term lists, which are drafted from the bank.
- [ ] Change: dictation sends the session Topic's key-term list to Deepgram. Free for all sends the combined list.
- [ ] Result: the dictation request includes the Topic's terms.
- [ ] Verification:
  - Unit: the term list is chosen by Topic, and each list stays under 100 terms.
  - Live: `drive.mjs` reads the outgoing STT request from the network log.
  - Accuracy: unproven until the alpha, since it needs a Deepgram key and real speech.

## G1. Taught-only graph reads (step 10a, ADR 0002)

**Status:** Done 2026-11-25, PR #2. Its filter checks `src_curriculum`, and CG2 delivers the curriculum under that id.

- [ ] Depends on: F0.
- [ ] Change: `list_sessions`, `list_propositions` and Practice's graph reads leave out propositions whose only provenance is the Curriculum Graph source.
- [ ] Result: a student who has only the curriculum shows zero taught propositions. After one teach session, the propositions that session touched show.
- [ ] Verification:
  - Unit: a fixture graph with a curriculum source plus one chat source, asserting what the tools return.
  - Live: a golden-seed variant with a curriculum source. The `graph` feature still shows every node in the graph view, because only the agents' reads are filtered.
  - Perf: `list_propositions` on the golden seed. Baseline first, fail if it is 20% slower.

## R1. End session, Recap and the Practice Record (steps 9, 10 and 14; ADR 0001)

**Status:** Done 2026-11-26, PR #8. Partly superseded: answer rows replace its Recap entries (D1, ADR 0004), and in card sessions the round summary replaces its Recap (D3b) and Done for now replaces End session (D2). The cards plan's R1 (#35) then removed the Recap everywhere. End session stays on Learn sessions and on Practice sessions without cards.

- [ ] Depends on: F1, F2, T1.
- [ ] Change:
  - An End session button on every session.
  - In Practice, it runs the Recap tool: Solid, Learn next and Careless, with miss-type routing (execution slips return in Practice and are not sent to Learn).
  - The Recap is the only writer of the Practice Record in plugin storage.
  - Returns follow the 1, 3, 7, 21-day schedule.
- [ ] Result: ending a scripted Practice session shows the Recap, and the record file holds one entry per Idea with its next return date.
- [ ] Verification:
  - Unit: the scheduling table (each outcome gives the right next date; solid twice in a row retires the Idea). Ending a session twice writes the record once.
  - Live: a new `recap` feature. It checks the Recap on screen and the record file in the scratch data dir.
  - Perf: none.
- [ ] Owner review before merge.

## P1. Bank tool and numeric checks (steps 11 and 14)

**Status:** Split (owner answer 5). P1a (#14) landed the bank tool without the checker. P1b (#20) rebuilt the checker so that the model quotes and code grades. D2 (#23) then retired both tools into `grade_card`. The owner closed PR #10 unmerged on 2026-11-29.

Step 11 (finance problem plugin with code grading) and step 14's numeric checks are the same checker. Build it once here and strike step 11 from the roadmap.

- [ ] Depends on: R1.
- [ ] Change:
  - A bank tool for the Practitioner: draw items by Topic and level, skip solid Ideas, include due returns.
  - Code checks numeric answers against `numeric`, using each value's tolerance.
  - The optional Pick ideas step, limited to taught Ideas in the Topic.
- [ ] Result: a scripted Practice turn draws a due item, and a numeric answer is graded by code.
- [ ] Verification:
  - Unit: the checker covers inside and outside tolerance, units, and every numeric item in the bank (tested against its own model answer).
  - Live: the `practice-scripted` feature extended to check a numeric item.
  - Perf: drawing from 1,877 items. Fail above 50 ms.

## H1. Progress line on Topic cards

**Status:** Superseded by D6 (#27), which carried over its host API and replaced its line with the card count. Owner answer 6 said H1 is to be merged. The owner closed PR #13 unmerged on 2026-11-29, which settles it.

- [ ] Depends on: T1, R1.
- [ ] Change: a small host API that lets a plugin supply one line per card. The IB plugin fills it from the Practice Record. The wording is still Open in DECISIONS, so the owner picks it at review.
- [ ] Result: after one Recap, the Accounting card shows its line.
- [ ] Verification:
  - Unit: the host API ignores a plugin that throws.
  - Live: the `topics` feature checks the card line after the `recap` feature runs.
- [ ] Owner review before merge.

## A1. Automatic Recap on idle or abandon

**Status:** Done 2026-11-26, PR #12. Replaced by A2 (#18), which removed the idle timer and the server stop hook.

- [ ] Depends on: R1.
- [ ] Change: a Practice session left idle gets a Recap, and the per-student server writes any pending Recap before it stops. The idle timeout is still Open; the owner picks it at review.
- [ ] Result: an idle scripted session has a Recap and a record entry.
- [ ] Verification:
  - Unit: running the auto-Recap twice converges to one Recap.
  - Live: a short test timeout via an environment variable, and the `recap` feature run with no click.
- [ ] Owner review before merge.

## L1. Learn these

**Status:** Done 2026-11-26, PR #11. Learn this (D3a, D3b and D5) reuses its attached-propositions path. The cards plan's R1 (#35) deleted Learn these.

- [ ] Depends on: R1, G1.
- [ ] Change: a small core change so a Learn session can start with attached propositions. The Recap's Learn these button uses it.
- [ ] Result: clicking Learn these opens a Learn session whose first Prober turn has the missed propositions attached.
- [ ] Verification:
  - Unit: the attached propositions reach the Prober's context.
  - Live: the `recap` feature clicks Learn these and asserts the new session file.
- [ ] Owner review before merge.

## M1. Pasted-question matching

**Status:** Replaced by D4 (#29), which matches a pasted question against the new Curriculum Graph. Never started.

- [ ] Depends on: G1 and a first Curriculum Graph.
- [ ] Change: a tool that matches a pasted question to a curriculum Idea, falling back to a written label. The matching method is still Open; settle it with a prototype on 50 real questions before building.
- [ ] Verification:
  - Unit: the fallback when nothing matches.
  - Accuracy: match rate on the 50-question prototype set, measured before and after.

## S1. Accounting Event engine (step 12, ADR 0003)

**Status:** Done 2026-11-27, PR #1, landed with S2.

- [ ] Depends on: F0. Event content comes from the human lane, so start with about 10 events and add the rest as they are reviewed.
- [ ] Change: in `plugins/ib-charts/`, the event library is data plus code rules. A Scenario is applied to the three statements, and unknown events are refused.
- [ ] Result: "D&A up $10 at a 25% tax rate" moves every line correctly, and the balance sheet balances.
- [ ] Verification:
  - Unit: every event leaves the balance sheet balanced, multi-year Scenarios work, and an unknown event is refused. Expected values come from the reviewed event library.
  - Live: none until S2.

## S2. Statement Flow renderer

**Status:** Done 2026-11-27, PR #5, with the section totals from owner answer 6.

- [ ] Depends on: S1.
- [ ] Change: the in-session visual steps one event at a time, hides unchanged lines, and shows side-by-side year columns. Only the tutor opens it.
- [ ] Result: a scripted Learn turn opens a two-event Scenario and steps through it.
- [ ] Verification:
  - Unit: the hidden-line rule.
  - Live: a new `statement-flow` feature, with screenshots of each step.
- [ ] Owner review before merge.

---

## Practice as cards (planned 2026-11-27)

Goal: build Practice as the deck of cards in [DECISIONS.md](DECISIONS.md) ("Practice", decided 2026-11-27), on a Curriculum Graph made from the Question Bank. Each PR is one landable change with its own live proof on the scripted model.

### Outside this plan

These ran alongside the plan and are not planned here:

- **A2.** Done, #18. A session left open gets its summary on the next Home open or session start, and stays open. A2 removed A1's idle timer and server stop hook.
- **S1 and S2.** Done, #1 and #5, landed together with the section totals from owner answer 6.
- **P1a.** Done, #14. `bank_questions` landed without the numeric checker. D2 retired it.
- **B1.** Done, #15. Loading `/chat/<id>` directly no longer logs a server-render 500.
- **B2.** Done, #17. While the tutor replies, Submit is disabled and the hint row reads "tutor is replying…", so no click is dropped.
- **B3.** Done, #22. Back to a session shows its saved record, not a stale page.
- **B4.** Done, #24. A half-typed answer survives leaving the session. D3a extended it to cards.
- **B5.** Done, #25. The `topics` and `dictation-key-terms` verify features script the left-open Recap that A2 added.
- **B6.** Done, #32. The `taught-graph` verify feature turns the IB plugin off to reach Practice's graph reads.
- **D2b.** Done, #30. A number is graded once per answer, and grading stops after 3 refused calls on one answer.
- **B7.** Done, #33. A turn that runs when a session opens shows on the open page without a reload.

### How the card screen is built

This is an implementation call. A PR owner may change it and give the reason in the PR.

- **A card is an IB plugin problem type** on the native Practice lifecycle (`registerProblemType`, see [the plugin problem contract](../plugin-problem-contract.md)). Practice keeps its sessions, sidebar groups, dictation, side questions and scripted-model proofs. A plugin view would have to rebuild each of them.
- **Code poses each card**, so **Next** shows the next card with no model call. The Practitioner first sees a card together with the student's answer, and solves and grades it in that turn.
- **A core Practice layout** shows the current card and its flip, not the transcript. Chat appears only on a flipped card.
- **The Practice Record and the deck live in the IB plugin** (ADR 0001 and ADR 0004). The graph page is an IB plugin view (`registerView`), because core can't read the record.

### Landing order and dependency graph

```
CG1 Curriculum Graph content (content repo)
└── CG2 Levels, Ideas, Subtopics and the dev loader   (lands with CG1)
    └── D1 answer rows and the deck scheduler
        └── D2 card screen                            (needs P1a, uses P1b once it lands)
            ├── D3a chat and Learn this on a flipped card
            │   └── D5 knowledge graph page
            ├── D3b round summary                     (needs A2)
            ├── D4 Mixed review and Your question
            └── D6 progress line and Levels           (reuses H1's host API)
P1a ── P1b numeric answers: the model quotes, code grades
D3b + D4 + D5 ── R1 retire the legacy Practice paths
```

| PR | Depends on | Repo | Files it may touch (expected, confirmed in its plan step) | Status (2026-11-29) |
| --- | --- | --- | --- | --- |
| CG1 | none | content | `curriculum/` (new), `bank/*.jsonl` (`level`, `ideas`), `scripts/validate_bank.py`, `README.md` | done, content #1 |
| CG2 | CG1 | app | `content/topics.json`, `plugins/ib/src/topics.ts`, `bank.ts`, `curriculum.ts` (new), a curriculum loader in `src/server/` (new), `src/core/session-clusters.ts` (export the constant), verify seed and feature | done, #21 |
| D1 | CG2 | app | `plugins/ib/src/practice-record.ts` (rewritten), `deck.ts` (new), `backend.ts` (one call op), tests, verify feature | done, #19 |
| P1b | P1a | app | `plugins/ib/src/numeric.ts`, the grading call's input, tests, the `bank-practice` feature | done, #20 |
| D2 | D1, P1a | app | `plugins/ib/` card problem type, grading tool, card renderer and card-mode instructions, the Practice layout in `components/chat.tsx` and `components/practice-dock.tsx`, verify feature and model script | done, #23 |
| D3a | D2, CG2 | app | `plugins/ib/` flipped-card chat and Learn this, `components/new-session.tsx` and `app/api/chats/route.ts` for the return link, verify feature | done, #26 |
| D3b | D2, A2 | app | `plugins/ib/` round summary, removal of `recap.ts` and of the model call in `auto-recap.ts`, the `recap` and `auto-recap` features | done, #28 |
| D4 | D2, CG2 | app | `components/home.tsx` (Mixed review, the paste box), `plugins/ib/` matcher tool and own cards, a prototype script, verify feature | done, #29 |
| D5 | D1, D2, D3a | app | `plugins/ib/` graph view, `components/home.tsx` (canvas off, the link), verify feature | done, #31 |
| D6 | D1, D2 | app | H1's host API from #13 (`src/core/plugins.ts`, `src/server/plugin-host.ts`), `components/home.tsx`, `plugins/ib/src/progress-line.ts`, the `topics` feature | done, #27 |
| R1 | D3b, D4, D5 | app | `plugins/ib/` `recap.ts`, `auto-recap.ts`, `learn-these.ts`, model-posed Practice entry points, graph routes the canvas left behind | done, #35 |

**Review-gated** (they change what a student sees, so they wait for the owner's review before merge): P1b, D2, D3a, D3b, D4, D5, D6.

**Shared files.**
- As in the first plan, no PR edits `ROADMAP.md`, `DECISIONS.md`, `GLOSSARY.md` or `docs/adr/`. The docs owner updates them.
- D4, D5 and D6 each edit `components/home.tsx`. Land them in that order, or rebase onto whichever landed first.
- D2 and D3a both edit the Practice layout, so D3a starts after D2 lands.
- Each PR adds one feature file to `verify-acumen`, and only its own feature function to `drive.mjs`.

## CG1. Curriculum Graph content (content repo)

**Status:** Done 2026-11-27, `chriscjun-prog/acumen-content#1`, landed with CG2. It built 54 Subtopics, 340 Ideas and 482 prerequisite edges, and gave all 1,877 items their Ideas and a Level. Banker review of the tags and Levels is still needed.

- [ ] Depends on: none.
- [ ] Change:
  - **Ideas**, built from the ideas the bank's questions share (owner follow-up 1). Each has a permanent ID, a short name, a statement and one Subtopic. There are far fewer Ideas than questions. Each Idea is specific enough that a question's Ideas list the steps a student must master to answer it.
  - **Subtopics**, a handful per Topic. Each has a permanent ID, its Topic and a student-facing label, such as "Working capital".
  - **Prerequisite edges** between Ideas.
  - **Every bank item** gets `ideas` (one or more Idea IDs) and a `level` of `easy`, `medium` or `hard`, by the owner's rubric (DECISIONS, Levels).
  - A curriculum version number, so that later revisions ship as numbered changelogs (ADR 0002).
  - The validator checks that every tag names an Idea and that every Level is valid. The content repo's README documents the file format. That format is the contract CG2 parses.
- [ ] Result: `python3 scripts/validate_bank.py` passes, with every item tagged and leveled.
- [ ] Verification:
  - Unit: the validator, over the full bank.
  - Live: none in the content repo. CG2 proves it in the app.
  - Human: banker review of the tags and Levels joins the bank review lane.

## CG2. Levels, Ideas and Subtopics in the app, and the dev curriculum loader

**Status:** Done 2026-11-27, PR #21, landed with CG1.

- [ ] Depends on: CG1's file format. Lands with CG1.
- [ ] Change:
  - `content/topics.json` lists the Levels `easy`, `medium` and `hard`. The bank parser accepts them. It requires one or more Ideas on every item, and each one must be an Idea in the curriculum.
  - The IB plugin parses the curriculum file from `LH_CONTENT_DIR` at the boundary: Subtopics, Ideas with their Subtopic, and edges. It rejects an unknown Topic, Subtopic or Idea and names its ID.
  - A core loader writes each Idea into the student's Knowledge Graph as a proposition whose only source is `src_curriculum`. A rerun adds nothing. An Idea already in the graph keeps its provenance, so taught marks survive. Plugins can't write the graph, so the loader is core (ADR 0002). Until the content server exists, it runs only when `LH_CONTENT_DIR` is set.
  - Idea IDs become the graph's proposition IDs. Check the store's ID rules first. `seed-curriculum.mjs` uses IDs such as `n_c0000000a001`.
  - The loader and the taught-only filter import one exported constant, so they can't drift.
- [ ] Result: on a fresh data dir with `LH_CONTENT_DIR` set, the graph holds every Idea, the agents' graph reads return zero taught propositions, and the bank loads every item with no rejects.
- [ ] Verification:
  - Unit: parse the real content checkout. A bad tag is rejected with its ID. Loading twice writes once. After one teach session on an Idea, the filter counts that Idea as taught.
  - Live: the `taught-graph` feature on a data dir loaded from the content checkout, instead of from `seed-curriculum.mjs`.
  - Perf: bank plus curriculum load at server start. Measure the baseline first. Fail above 500 ms, the bound from F2.

D5 (#31) took the canvas off Home and deleted it.

## D1. Answer rows and the deck scheduler (ADR 0004)

**Status:** Done 2026-11-27, PR #19. The rows live in `practice-record.jsonl`. Its working rules are in DECISIONS, marked for the owner to confirm.

- [ ] Depends on: CG2, for the parsed curriculum types. It can start earlier against CG1's contract, with fixtures.
- [ ] Change: name the data shape first. Write pure functions over plugin storage, with no UI.
  - The record holds:
    - one row per answer: the session, the card, its Ideas, its Topic, the day, the result (`right`, `hinted`, `missed` or `skipped`), the hints used (0 to 3), the miss class, and the Ideas a miss was on.
    - the student's own cards.
    - one round summary per session.
  - Each Idea's state comes from its rows: unseen, returning (due from the next day) or clear. The rules are in DECISIONS, "When cards come back".
  - `nextCard` applies the five groups in order, the Level step, the same-Idea rule, and a different bank question on the same Idea when one exists. Its scope is one Topic, one Topic at one Level, some Subtopics, or every Topic for Mixed review.
  - Pure functions give the Subtopic labels, the progress counts, and the round summary's Improved and To revisit lists.
  - One backend op, `deck-next`, reached through `/api/plugins/ib/call`, so that the card screen and the live proof can ask for the next card.
  - A one-time conversion of the version 1 `practice-record.json`.
- [ ] Result: on a seeded data dir, `deck-next` returns the due card first, then the skipped card, then a card on a just-taught Idea.
- [ ] Verification:
  - Unit: table tests, one per rule.
    - A miss makes its Idea come back daily. Two clean answers on two days in a row clear it. A day without Practice keeps the run. A later miss starts it again. A hinted right answer returns.
    - A skip changes no Idea, adds nothing to progress, and comes back next session.
    - Each order group, the Level step and the same-Idea rule.
    - Each Subtopic label, and the counts with and without skips.
    - The version 1 conversion.
  - Live: `drive.mjs` calls `deck-next` on a seeded data dir and checks the order.
  - Perf: `nextCard` over the 1,877 bank items and 36,500 rows, a year of 100 answers a day. Measure the baseline first. Fail above 50 ms.

## P1b. Numeric answers: the model quotes, code grades (owner answer 5)

**Status:** Done 2026-11-28, PR #20, after three fix rounds. The model gives a quote and a sign read against the value's label. Code checks the quote and grades each value once per answer, and reads no sign from the student's text.

- [ ] Depends on: P1a.
- [ ] Change: for each numeric value, the grading call carries a short quote of the student's final answer from their own message. Code checks that the quote is in that message word for word, parses the one number in it, and grades it against `numeric` within tolerance. A missing quote, or a quote with no number or with several numbers, is `unclear`.
- [ ] Result: a scripted turn that quotes "200" for an answer of 400 is graded wrong. A quote that isn't in the student's message is `unclear`.
- [ ] Verification:
  - Unit: every phrase from P1's three failed rounds (PR #10 comments), such as "200, not 400" and "20 bps", grades right, wrong or `unclear` as it should. Every numeric bank item grades right when its own model answer is quoted. Units cover `$`, `%`, `x`, and bps against a percent value.
  - Live: the `bank-practice` feature from P1a, extended with one quoted numeric answer.
  - Perf: none.

P1b lands on today's Practitioner first. D2's grading tool calls the same checker for numeric cards.

## D2. The card screen

**Status:** Done 2026-11-28, PR #23. D2b (#30) closed its grading follow-ups. Typed Practice drafts stayed model-posed until D4.

- [ ] Depends on: D1, P1a. Numeric cards use P1b once it lands.
- [ ] Change:
  - The card: the question, the Level tag, the tag that says why it is here, **Type**, **Speak** and **Skip**, and the progress bar.
  - Code poses each card from `deck-next`. If the lifecycle can't take a pose that code made, add the smallest host change that can, the way a dismissal already synthesizes a `conclude`.
  - A grading tool for the Practitioner. It takes the verdict, the feedback line, the hint rung, the misconception, the miss class and the Ideas a miss was on, and it writes the answer row. Code maps the verdict and the try count to the flip.
  - The flips:
    - Right: the line and **Next**.
    - Partly right or wrong on the first try: the line, the first hint, one retry and **Another hint**.
    - Wrong again: the model answer and the misconception.
  - **Skip** writes a skipped row and shows the next card.
  - **Done for now** ends the session in code. A second click does nothing. The round summary arrives in D3b.
  - Card-mode instructions for the Practitioner replace the arc rules that DECISIONS lists under "Doctrine rules the card format changes". The PR quotes their text for owner review.
  - Retire `bank_questions` from the Practitioner, because code picks the cards.
- [ ] Result: on the scripted model, Accounting then Practice shows an Easy card tagged "From the bank · Accounting". A wrong answer flips to a hint and a retry. A second wrong answer shows the model answer. **Next** shows a card on another Idea. **Done for now** ends the session.
- [ ] Verification:
  - Unit: the flip table, from verdict and try count to flip state. The grading tool refuses a card that isn't active. Skip writes one row. Done for now twice ends the session once.
  - Live: a new `practice-cards` feature, with a screenshot of each flip and the answer rows from the scratch data dir. Rerun `practice-scripted` and `topics`.
  - Perf: from **Next** to the next card on screen. Measure the baseline first. Fail above 300 ms.

## D3a. Chat and Learn this on a flipped card

**Status:** Done 2026-11-28, PR #26. It also keeps a half-typed card answer and its opened hints when the student leaves.

- [ ] Depends on: D2. Also CG2, because Learn can attach only Ideas that are in the graph.
- [ ] Change:
  - A flipped card opens a chat with the tutor. The chat is about this card. It never concludes the card or poses another.
  - **Learn this** opens a Learn session in the card's Topic with the card's Ideas attached, through L1's path. The new-session box names the card's Subtopic, not its Ideas.
  - That Learn session shows **Back to your card**. The link reopens the Practice session on the same card, still flipped.
- [ ] Result: answer a card wrong twice, send one chat message, press **Learn this**, send the goal, then press **Back to your card**. The same card shows, flipped.
- [ ] Verification:
  - Unit: the Learn draft carries the card's Idea IDs and the Practice session to return to. Only a session opened from a card shows the link.
  - Live: a new `learn-this` feature. Rerun `practice-cards` and `learn-these`.
  - Perf: none.

## D3b. The round summary

**Status:** Done 2026-11-28, PR #28. It kept `write_recap`, the Recap card, the model-called left-open Recap and the `learn-these` feature for Practice sessions without cards, because those sessions end only through the Recap. R1 (#35) removed them.

- [ ] Depends on: D2, A2.
- [ ] Change:
  - **Done for now** shows the round summary: the Subtopics that improved, and the Subtopics to revisit, each with **Learn this**. Code computes it from the session's rows (D1).
  - A2's trigger shows the same summary for a session left open, on the next Home open or session start, with no model call.
  - Remove the `write_recap` tool, its instructions, the Recap card and the automatic Recap's model call. Older development sessions then show their Recap as a plain tool row.
  - Retire the `learn-these` feature with the Recap, because `learn-this` covers the button.
- [ ] Result: **Done for now** after one right card and one missed card, on two Subtopics, shows one Subtopic improved and one to revisit with **Learn this**. A session left open shows the same summary after Home opens.
- [ ] Verification:
  - Unit: the summary from fixture rows. Writing it twice stores it once.
  - Live: the `recap` and `auto-recap` features, rewritten for the round summary.
  - Perf: none.

## D4. Mixed review and Your question

**Status:** Done 2026-11-29, PR #29. The matcher is lexical (BM25), with no model call. On 50 held-out bank questions, 72% get at least one right Idea, against 52% for the baseline. Pick ideas is gone.

- [ ] Depends on: D2. The matcher also needs CG2.
- [ ] Change:
  - **Free for all** becomes **Mixed review**: every Topic, weakest Ideas first. Its label and `data-testid` change, and dictation still sends the combined key-term list.
  - **Paste your own question** on Home. The pasted text becomes a card tagged "Your question" in the student's deck.
  - A matcher tool maps a pasted question to Curriculum Graph Ideas and a Level, with a written label when nothing matches. Settle the matching method with a prototype on 50 real questions before you build it. This replaces M1.
  - If P1a landed the Pick ideas step, remove it. Practice this on the graph page replaces it (D5).
- [ ] Result: **Mixed review** opens a card on the student's weakest Idea. A pasted DCF question shows as a card tagged "Your question", and after a miss it comes back the next day.
- [ ] Verification:
  - Unit: the matcher's fallback. An own card joins the deck and counts in its Topic's progress.
  - Accuracy: the match rate on the 50-question set, before and after.
  - Live: a new `ways-in` feature for Mixed review and Your question. Rerun `topics` and `dictation-key-terms`.

## D5. The knowledge graph page

**Status:** Done 2026-11-29, PR #31. The page is at `/plugins/ib/graph`. Its fix round made every plugin view reachable by Tab and deleted the canvas code. R1 (#35) then deleted the layout ledger, `/api/graph/positions` and `/api/graph/render-settings`, which had outlived the canvas.

- [ ] Depends on: D1, D2, D3a.
- [ ] Change:
  - An IB plugin view at its own route. It draws the whole curriculum by Subtopic, grouped by Topic, with edges from the Idea prerequisites. Subtopics with nothing taught and nothing answered are faint gray. The rest show their label.
  - Tapping a Subtopic shows its label, its history ("3 right, 1 missed · 2 days ago"), **Practice this** and **Learn this**. Selecting several Subtopics offers Practice this for all of them.
  - Home stops drawing the proposition canvas behind the Topic cards, because its nodes are Ideas. Home links to the graph page instead.
- [ ] Result: after one missed Accounting card, the graph page shows that card's Subtopic as Shaky, with "0 right, 1 missed · today". Untouched Subtopics are gray. **Practice this** on the Shaky Subtopic opens a card on it.
- [ ] Verification:
  - Unit: the page's data from fixture rows and a fixture graph, covering gray, each label and the history line.
  - Live: a new `graph-page` feature with screenshots. Move the `graph` and `knowledge-graph` features to the new page, or retire each one and give the reason.
  - Perf: page load with the full curriculum. Measure the baseline first. Fail above 500 ms.

## D6. The progress line and Levels on Topic cards

**Status:** Done 2026-11-28, PR #27. It also stopped the deck from serving a card again in the session that skipped it.

- [ ] Depends on: D1, D2.
- [ ] Change:
  - Bring H1's host API (`registerTopicLines`) over from PR #13, then close #13.
  - Each Topic card shows "142 / 380 cards · 12 to revisit" from D1's counts.
  - Each Topic card shows **Easy**, **Medium** and **Hard**. Each one opens the deck at that Level.
- [ ] Result: after one missed Accounting card with one Idea, the Accounting card reads "1 / N cards · 1 to revisit", where N is the number of Accounting cards. **Hard** opens a Hard card.
- [ ] Verification:
  - Unit: the host API ignores a plugin that throws (from H1). A Topic never practiced shows "0 / N cards".
  - Live: the `topics` feature checks the line and the **Hard** button.
  - Perf: none.

## R1. Retire the legacy Practice paths

**Status:** Done 2026-11-29, PR #35. This is not the first plan's R1 (#8).

- With a deck loaded, every way into Practice opens the card screen. The sidebar's Practice draft has no **Pick nodes**, so only a typed question starts it, as a Your question card.
- `write_recap`, the Recap card, the model-called left-open Recap and Learn these are gone. An older session's `write_recap` call shows as a collapsed plain tool row.
- Version 1 Recaps still turn into answer rows on every read. Nothing writes `practice-record.json` any more.
- Practice without cards (no bank, the IB plugin off, or a session from before the cards) is core LearnHarness Practice. Its End session runs a closing turn and leaves the session open (DECISIONS, Open).
- The canvas leftovers are gone: `DELETE /api/graph/nodes/:id`, `/api/graph/positions`, the layout ledger and `/api/graph/render-settings`.

- [ ] Depends on: D3b, D4, D5.
- [ ] Change: remove model-posed IB Practice and what only it uses: `write_recap`, the Recap card, the model-called left-open Recap, Learn these (whose context card shows Idea names), and the graph routes the canvas left behind.
- [ ] Why: students must never see Ideas, and D3b and D4 both kept this path alive.

## Follow-ups with no owner yet

- CG2: the app's curriculum parsers don't reject prerequisite cycles. A bad curriculum file turns off the whole IB plugin with no loud log line, while the core loader still writes Ideas.
- D3b: a card session whose every in-scope card was skipped gets no left-open summary, because the trigger keys on `cardProgress`.
- D4: the `listChats` cache key leaves out `ctimeNs`.
- D6: Home shows **Easy**, **Medium** and **Hard** on every Topic card, even for a Level with no cards in that Topic. With no first card, `startCardSession` adds no card marker, so the session falls back to model-posed Practice. The real content has cards at every Level of every Topic, so no student reaches it today (R1's verifier, #35).
- R1: `app/chat/new/page.tsx:26` awaits `getCardHost()` with no catch. If plugin startup fails, the Practice draft errors instead of falling back to **Pick nodes**. `getTopicLines` and the end route catch a failed startup.
- verify-acumen: every PR conflicted on the shared feature lists in `SKILL.md` and `drive.mjs`. Each feature should declare its own instance needs.

---

## Human lanes (not PRs)

| Lane | Feeds | Next action |
| --- | --- | --- |
| Banker review of the bank | P1b, the model test (step 8) | Review the 493 CHECK items first, then a 200-item set for the model test. Since 2026-11-27 the review also covers each item's Level and Idea tags from CG1. |
| Curriculum Graph | CG2 and every D PR | CG1 built it in the content repo (#1) from the ideas the bank's questions share. The human part is banker review of the Ideas, Subtopics and edges. |
| Accounting Event library (step 7a) | S1 | List the 40–60 events and their rules. The banker checks each one. |
| Decisions | Phase 4 | Product name (blocks the rebrand, step 3), auth provider, hosting provider. The Phase 4 backend is the longest lead, so decide these early. |

## What stays unproven by this plan

- **The real model's judgment.** Switch offers, card verdicts, hint quality, the misconception line, Your question matching on real pastes and walkthrough feedback can only be checked with a real model, so they wait for the model test (step 8) and the alpha. The scripted model proves the wiring, not the judgment.
- **Whether the Ideas are the right size.** The owner asked for Ideas that are shared across questions but specific enough to list the steps behind each one. Only banker review and the alpha can show whether CG1 got that balance.
- **Dictation accuracy with key terms:** this needs real speech and a Deepgram key.
- **Anything in Phase 4:** the per-student hosting, proxy and auth are not covered here.
