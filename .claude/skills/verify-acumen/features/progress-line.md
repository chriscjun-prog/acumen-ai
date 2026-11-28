# The progress line and Levels on Topic cards

With a Question Bank loaded, each Topic card on Home reads its deck's progress, such as "142 / 380 cards · 12 to revisit", and offers **Easy**, **Medium** and **Hard** (BUILD-PLAN D6). The first number counts the Topic's cards answered at least once (skips don't count), the second counts all its cards, and "to revisit" counts the Ideas on them that are coming back. With nothing to revisit the line stops after "cards". The IB plugin supplies the line through the host's `registerTopicLines`. A Level opens the Topic's deck narrowed to that Level, in its own session; **Practice** still opens the full deck. With the IB plugin off, the cards show no line and no Levels.

`launch.sh --seed progress` copies the golden seed and runs `scripts/seed-progress.mjs` on the instance: synthetic cards in every Topic in `.run/instances/<port>/content/` (never real bank text), with Accounting on every Level, and a Practice Record from yesterday: a DCF miss on one Idea, a right DCF card, a skipped DCF card and a right Valuation card. `scripts/model-scripts/progress-line.json` holds two wrong grades for one card, then one right grade.

## Sub-features

- `lines`: each of the nine Topic cards reads the line its seeded record gives: "2 / 3 cards · 1 to revisit" on DCF (the skip doesn't count), "1 / 2 cards" on Valuation, "0 / N cards" on every Topic never practiced.
- `levels`: every Topic card offers Easy, Medium and Hard, in that order. Tab walks from Pick ideas to Easy on the same card. At 700px wide with the sidebar open, no card clips its line or buttons.
- `hard`: **Hard** on Accounting opens a card tagged **Hard** and **From the bank · Accounting**, its bar at "0 / 2 cards" (the Topic's Hard cards). The chat file has `"level": "hard"`, `"topic": "accounting"` and the title `Accounting · Hard`. **Skip** serves the other Hard card, never an easier one.
- `miss-line`: two wrong answers miss that card. Browser Back to Home reads "1 / 5 cards · 1 to revisit" on Accounting, and every other card keeps its line.
- `full-deck`: **Practice** on Accounting opens a new session with no `level`, its bar at "1 / 5 cards". Its first card is the one skipped in the Hard session, tagged "You skipped this".
- `live-line`: with Home open, that card is answered right in a second tab. Home's Accounting line turns to "2 / 5 cards · 1 to revisit" with no reload.
- `one-card-level`: **Medium** on Accounting opens its only Medium card ("0 / 1 cards"). **Skip** shows "There are no more cards here for now." instead of the same card again, and writes one skipped row. **Hard** again reopens the open Hard session on its missed card.
- `ib-off`: with the IB plugin turned off in Settings, Core plugins, over Home, every card drops its line and its Levels with no reload, and Practice stays. Turned back on, the lines and Levels return, again with no reload.

## How to get to it (user POV)

- Launch with `--seed progress --script .../progress-line.json` and open `/`. Read the line under each Topic name. Click **Hard** on Accounting, **Skip**, then answer wrong twice. Press Back. Click **Practice** on Accounting, go Home, and answer that card right in another tab. Click **Medium** and **Skip**, then Home and **Hard** again. On Home, turn IB technicals off and on in Settings, Core plugins.

## Driving it with scripts/drive.mjs

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed progress --script .claude/skills/verify-acumen/scripts/model-scripts/progress-line.json
node .claude/skills/verify-acumen/scripts/drive.mjs progress-line --port 3011
```

Screenshots: `1-lines.png`, `1b-lines-700.png`, `2-hard-card.png`, `3-after-skip.png`, `4-missed-twice.png`, `5-back-home.png`, `6-full-deck.png`, `6b-home-after-a-grade-elsewhere.png`, `6c-only-medium-skipped.png`, `7-ib-off.png`, `8-ib-on.png`.

## Gotchas

- The feature uses up the script and writes to the record. Relaunch before you run it again.
- The record's rows are dated by the server's local day, and the seed's rows are from yesterday, so "to revisit" counts the DCF miss whatever the time of day.
- A card's bar is fixed when the card is posed, so the reopened Hard session still shows its card's bar from before the miss. Home's line is read on each visit.
- Browser Back reuses Home's earlier render, so Home refreshes once on Back. While open, it refreshes when a turn settles or the plugins change. The drive waits for each refresh.
