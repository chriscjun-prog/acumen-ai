# The Practice Record lives in the IB plugin's storage, not the core store

The Practice Record is each student's history of how each Idea went in Practice. Our IB plugin owns it in the plugin's own data folder, not a new store in `src/store/` next to sessions and the Knowledge Graph. The plugin reaches the Prober and the Practitioner through tools and instructions, and the Recap tool is the only thing that writes to the record. This keeps the fork mergeable with upstream LearnHarness, whose core store and Knowledge Graph we don't change.

## Consequences

- The Knowledge Graph still records only what was taught. Whether an Idea is solid or missed lives only in the Practice Record, so the two can disagree, and that's intended.
- Core features can't read the Practice Record directly. The launch progress line on each Topic card (decided 2026-11-24) therefore needs a small host API that lets the plugin supply a line for each card. It is not a core store read.
- Moving the record into core later means migrating student data on every student's server.
