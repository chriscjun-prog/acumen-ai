# Progress line on Topic cards

Each Topic card on Home shows one line from the Practice Record, supplied by the IB plugin through the host's `registerTopicLines`. A Topic never practiced says "Not practiced yet". A practiced Topic says how many of its Ideas are due back and when it was last practiced: "4 Ideas to revisit · last practiced 3 days ago", "1 Idea to revisit", "Nothing to revisit" when none is due, and "today" or "yesterday" for 0 and 1 days. Free for all has no line. Home reads the record on every visit.

## Sub-features

- `progress-line-empty`: with no `practice-record.json`, all nine cards say "Not practiced yet" and Free for all has no line.
- `progress-line-recap`: the whole `recap` feature runs (Practice on Accounting, End session, the Recap). Back on Home the Accounting card says "Nothing to revisit · last practiced today", because the next returns are 1 and 3 days away. The other cards still say "Not practiced yet".
- `progress-line-due`: the feature opens a session from the sidebar, a day passes, and browser Back returns to Home. The card shows the two misses due, "2 Ideas to revisit · last practiced yesterday", not the line Home showed before. Three days later all four are due: "4 Ideas to revisit · last practiced 3 days ago".
- `progress-line-narrow`: at 700px wide with the sidebar open, every card shows its line, and no card clips its line or its buttons.

## How to get to it (user POV)

- Open `/` and read the line under each Topic name. Practice a Topic to the Recap, then go Home.

## Driving it with scripts/drive.mjs

Preconditions: an instance launched with `scripts/launch.sh --port 3011 --script .claude/skills/verify-acumen/scripts/model-scripts/recap.json` (golden seed), on which `recap` has not run. `all` skips this feature, so run it by name:

```bash
node .claude/skills/verify-acumen/scripts/drive.mjs progress-line --port 3011
```

Screenshots: `1-not-practiced.png`, the `recap` feature's four, `2-after-recap.png`, `3-three-days-later.png`, `4-narrow.png`.

## Gotchas

- The feature runs the `recap` feature inside it and uses up the recap script. Relaunch before you run either again.
- Days passing is simulated: the feature moves every date in the scratch `practice-record.json` back by one day, then two more. `write_recap` stays the only writer in the app; only the verify harness edits the scratch copy.
- The count is every Idea whose latest entry's return date has arrived. A retired Idea and a miss whose return date is still ahead are left out. `tests/ib-progress-line.test.ts` covers those cases and the singular.
