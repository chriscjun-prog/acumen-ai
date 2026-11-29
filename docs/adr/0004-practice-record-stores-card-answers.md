# The Practice Record stores one row per card answer, and code derives the rest

Practice became a deck of cards on 2026-11-27. Until then the Practice Record held one Recap per session. The model wrote it through `write_recap` when the session ended, marking each Idea solid, missed or careless. The record now holds one row for every card answer. The IB plugin's grading tool and the Skip control write each row when the card flips. Code derives each Idea's state, the next card, the Subtopic labels, the progress line and the round summary from the rows, with no model call. The record stays in the IB plugin's storage ([ADR 0001](0001-practice-record-in-plugin-storage.md)).

## Considered options

- **Keep the session Recap and add card rows next to it.** Rejected: two writers would keep one history, and they disagree whenever a session ends without a Recap.
- **Keep the session Recap and add no card rows.** Rejected: the returning rule, the Subtopic labels and "142 / 380 cards" all need per-card results. A session left open would also need a later model call to recover what happened, as A1 and A2 did.
- **Store only each Idea's current state.** Rejected: the graph page's history ("3 right, 1 missed · 2 days ago"), the round summary and the rule "a different bank question on the same Idea" all need to know which card was answered and when. Code can rebuild state from rows, but not rows from state.

## Consequences

- Leaving a session loses no answer, because each one is stored when its card flips. A session left open only needs its round summary, which code computes on the next Home open or session start.
- Card sessions stopped using the `write_recap` tool, the Recap card and the automatic Recap's model call (BUILD-PLAN D3b). BUILD-PLAN R1 (#35) removed all three. An older session's `write_recap` call shows as a collapsed plain tool row.
- A scheduling rule can change in code without migrating data, because every rule reads the same rows.
- The version 1 file, `practice-record.json`, is never converted. Nothing has written it since BUILD-PLAN R1 (#35). Every read turns its Recaps into rows and merges them with the log's rows. A solid entry becomes a right answer and a missed or careless entry becomes a miss, on the Recap's date. A converted row names no card, because version 1 never stored one.
- The record grows by one row per answer. A student who answers 100 cards a day for a year writes about 36,500 rows, so BUILD-PLAN D1 measured the deck's speed at that size and picked JSONL, in `practice-record.jsonl`. Appending a row costs about 0.1 ms, against 49 ms to rewrite one JSON file.
- Moving the record into core later still means migrating student data on every student's server (ADR 0001).
