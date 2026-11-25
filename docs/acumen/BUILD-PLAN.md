# Build plan: Phase 3 product features

Goal: get from the cleaned-up LearnHarness on `main` (`d151702`) to the launch features in [ROADMAP.md](ROADMAP.md) Phase 3. Every change must be verifiable in the running app, not just in tests.

Written 2026-11-24. This is a checklist. Each PR below is one change with its own evidence. Execution starts only on the owner's go. Terms are in [GLOSSARY.md](../../GLOSSARY.md).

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

| PR | Depends on | Lane | Files it may touch (expected, confirmed in its plan step) |
| --- | --- | --- | --- |
| F0 | none | foundation | tests only |
| F1 | F0 | foundation | `src/server/`, `src/agent/` engine wiring, `.claude/skills/verify-acumen/` |
| F2 | F0 | foundation | `plugins/ib/` (new), `core-plugins.json`, plugin host default-enable |
| T1 | F1, F2 | Home and Topics | `app/page.tsx`, home and sidebar components, session record (topic field), verify feature file |
| O1 | T1 | Home and Topics | `plugins/ib/` instructions only |
| K1 | T1 | Home and Topics | dictation client and the STT token route |
| G1 | F0 | Graph core | `src/agent/tools/graph.ts`, `src/core/session-clusters.ts`, graph tests |
| L1 | R1, G1 | Graph core | session start path (attached propositions), Recap button |
| R1 | F1, F2, T1 | Practice | `plugins/ib/` record and Recap tool, chat header (End session), verify feature file |
| P1 | R1 | Practice | `plugins/ib/` bank tool and numeric checker |
| H1 | T1, R1 | Practice | host API for a card line, `plugins/ib/` |
| A1 | R1 | Practice | `plugins/ib/` idle timer, server stop hook |
| M1 | G1 + Curriculum Graph | Practice | `plugins/ib/` matcher tool |
| S1 | F0 | Statement Flow | `plugins/ib-charts/` (new, separate from `plugins/ib/`) |
| S2 | S1 | Statement Flow | `plugins/ib-charts/` renderer, verify feature file |

**Review-gated** (they change an interaction, so they wait for the owner's review before merge): T1, O1, R1, H1, A1, L1, S2.

**Shared files.**
- No PR edits `ROADMAP.md` or `DECISIONS.md`. The owner session updates them at each merge, so parallel lanes never collide on docs.
- Statement Flow gets its own plugin folder for the same reason.
- `verify-acumen` gets one new feature file per PR. `drive.mjs` stays shared, and each PR adds only its own feature function.

---

## F0. Triage the 3 local test failures

- [ ] Depends on: none.
- [ ] Change: find out why 3 tests fail locally. CI on `d151702` decides it: if CI is green, the failures depend on this Mac's environment. Fix or document them.
- [ ] Result: a green local run, or a note in the test README naming each environment-only failure.
- [ ] Verification: unit, the full suite run locally plus CI on `main`. Live and perf: none, since nothing a user sees changes.

## F1. Scripted model for the dev server (the lever)

Why first: `verify-acumen` cannot prove any Learn or Practice turn today, because those need a paid key. The tests already have a scripted fake engine (`createFauxCore` in `tests/practice-flow.test.ts`; `teacher-agent.ts` and `chat-handler.ts` accept an injected engine). Exposing it to the dev server means every Phase 3 PR can be proven live, for free and the same way every time.

- [ ] Depends on: F0.
- [ ] Change: `LH_SCRIPTED_MODEL=<script.json>` makes the dev server answer each turn from a script of text and tool calls. It is refused when `LH_HOSTED=1` or `NODE_ENV=production`. `launch.sh` gets `--script <file>`.
- [ ] Result: `verify-acumen` drives a Practice session that shows one problem, takes an answer and concludes, with no key.
- [ ] Verification:
  - Unit: the script loader rejects a malformed script, and the switch is refused in hosted mode.
  - Live: a new `practice-scripted` feature passes in `drive.mjs`.
  - Perf: none.

## F2. IB core plugin and shared types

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

- [ ] Depends on: T1 and the term lists, which are drafted from the bank.
- [ ] Change: dictation sends the session Topic's key-term list to Deepgram. Free for all sends the combined list.
- [ ] Result: the dictation request includes the Topic's terms.
- [ ] Verification:
  - Unit: the term list is chosen by Topic, and each list stays under 100 terms.
  - Live: `drive.mjs` reads the outgoing STT request from the network log.
  - Accuracy: unproven until the alpha, since it needs a Deepgram key and real speech.

## G1. Taught-only graph reads (step 10a, ADR 0002)

- [ ] Depends on: F0.
- [ ] Change: `list_sessions`, `list_propositions` and Practice's graph reads leave out propositions whose only provenance is the Curriculum Graph source.
- [ ] Result: a student who has only the curriculum shows zero taught propositions. After one teach session, the propositions that session touched show.
- [ ] Verification:
  - Unit: a fixture graph with a curriculum source plus one chat source, asserting what the tools return.
  - Live: a golden-seed variant with a curriculum source. The `graph` feature still shows every node in the graph view, because only the agents' reads are filtered.
  - Perf: `list_propositions` on the golden seed. Baseline first, fail if it is 20% slower.

## R1. End session, Recap and the Practice Record (steps 9, 10 and 14; ADR 0001)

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

- [ ] Depends on: T1, R1.
- [ ] Change: a small host API that lets a plugin supply one line per card. The IB plugin fills it from the Practice Record. The wording is still Open in DECISIONS, so the owner picks it at review.
- [ ] Result: after one Recap, the Accounting card shows its line.
- [ ] Verification:
  - Unit: the host API ignores a plugin that throws.
  - Live: the `topics` feature checks the card line after the `recap` feature runs.
- [ ] Owner review before merge.

## A1. Automatic Recap on idle or abandon

- [ ] Depends on: R1.
- [ ] Change: a Practice session left idle gets a Recap, and the per-student server writes any pending Recap before it stops. The idle timeout is still Open; the owner picks it at review.
- [ ] Result: an idle scripted session has a Recap and a record entry.
- [ ] Verification:
  - Unit: running the auto-Recap twice converges to one Recap.
  - Live: a short test timeout via an environment variable, and the `recap` feature run with no click.
- [ ] Owner review before merge.

## L1. Learn these

- [ ] Depends on: R1, G1.
- [ ] Change: a small core change so a Learn session can start with attached propositions. The Recap's Learn these button uses it.
- [ ] Result: clicking Learn these opens a Learn session whose first Prober turn has the missed propositions attached.
- [ ] Verification:
  - Unit: the attached propositions reach the Prober's context.
  - Live: the `recap` feature clicks Learn these and asserts the new session file.
- [ ] Owner review before merge.

## M1. Pasted-question matching

- [ ] Depends on: G1 and a first Curriculum Graph.
- [ ] Change: a tool that matches a pasted question to a curriculum Idea, falling back to a written label. The matching method is still Open; settle it with a prototype on 50 real questions before building.
- [ ] Verification:
  - Unit: the fallback when nothing matches.
  - Accuracy: match rate on the 50-question prototype set, measured before and after.

## S1. Accounting Event engine (step 12, ADR 0003)

- [ ] Depends on: F0. Event content comes from the human lane, so start with about 10 events and add the rest as they are reviewed.
- [ ] Change: in `plugins/ib-charts/`, the event library is data plus code rules. A Scenario is applied to the three statements, and unknown events are refused.
- [ ] Result: "D&A up $10 at a 25% tax rate" moves every line correctly, and the balance sheet balances.
- [ ] Verification:
  - Unit: every event leaves the balance sheet balanced, multi-year Scenarios work, and an unknown event is refused. Expected values come from the reviewed event library.
  - Live: none until S2.

## S2. Statement Flow renderer

- [ ] Depends on: S1.
- [ ] Change: the in-session visual steps one event at a time, hides unchanged lines, and shows side-by-side year columns. Only the tutor opens it.
- [ ] Result: a scripted Learn turn opens a two-event Scenario and steps through it.
- [ ] Verification:
  - Unit: the hidden-line rule.
  - Live: a new `statement-flow` feature, with screenshots of each step.
- [ ] Owner review before merge.

---

## Human lanes (not PRs)

| Lane | Feeds | Next action |
| --- | --- | --- |
| Banker review of the bank | P1, the model test (step 8) | Review the 493 CHECK items first, then a 200-item set for the model test. |
| Curriculum Graph | G1's real data, M1, bank `ideas` tags, L1's value | Write source notes per Topic. Inferred lever: draft them from the bank's model answers, then run `scripts/import-notes.ts`, then tag bank items. |
| Accounting Event library (step 7a) | S1 | List the 40–60 events and their rules. The banker checks each one. |
| Decisions | Phase 4 | Product name (blocks the rebrand, step 3), auth provider, hosting provider. The Phase 4 backend is the longest lead, so decide these early. |

## What stays unproven by this plan

- **The real model's judgment.** Switch offers, Recap sorting quality and walkthrough feedback can only be checked with a real model, so they wait for the model test (step 8) and the alpha. The scripted model proves the wiring, not the judgment.
- **Dictation accuracy with key terms:** this needs real speech and a Deepgram key.
- **Anything in Phase 4:** the per-student hosting, proxy and auth are not covered here.
