# The Practice Record lives in the IB plugin's storage, not the core store

The Practice Record is each student's history of how each Idea went in Practice. Our IB plugin owns it in the plugin's own data folder, not a new store in `src/store/` next to sessions and the Knowledge Graph. The plugin reaches the Prober and the Practitioner through tools and instructions. Since Practice became cards (2026-11-27), the record is `practice-record.jsonl` ([ADR 0004](0004-practice-record-stores-card-answers.md)). The card grading tool and the Skip control append one row per answer. A question the student pastes or types appends their own card, and the round summary appends its summary line. Nothing else writes the file. Before that, the Recap tool wrote `practice-record.json`. Nothing has written that file since BUILD-PLAN R1 (#35). This keeps the fork mergeable with upstream LearnHarness, whose core store and Knowledge Graph we don't change.

## Consequences

- The Knowledge Graph still records only what was taught. Whether an Idea is solid or missed lives only in the Practice Record, so the two can disagree, and that's intended.
- Core features can't read the Practice Record directly. The progress line on each Topic card ("142 / 380 cards · 12 to revisit", decided 2026-11-27) therefore needs a small host API that lets the plugin supply a line for each card. It is not a core store read. The knowledge graph page is an IB plugin view for the same reason.
- Moving the record into core later means migrating student data on every student's server.
