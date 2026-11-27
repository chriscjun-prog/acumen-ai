# Practice as cards

With a Question Bank loaded, Practice is a deck of cards (BUILD-PLAN D2). Code poses each card from the deck, so the first card and every **Next** and **Skip** come with no model call. The Practitioner only grades, through `grade_card`, and code turns its verdict and the try into the flip. The card screen shows the card alone, never the transcript.

`launch.sh --seed cards` copies the golden seed and runs `scripts/seed-cards.mjs` on the instance: three synthetic Accounting cards in `.run/instances/<port>/content/` (never real bank text) on three Ideas, two at the easier Level and one at the harder, and no Practice Record. `scripts/model-scripts/practice-cards.json` holds the three grades the run asks for: wrong with three hints, partly right with a misconception, and right.

## Sub-features

- `front`: Practice on the Accounting card opens a card tagged **Easy** and **From the bank · Accounting**, with **Type**, **Speak** and **Skip**, the progress bar at "0 / 3 cards" and **Done for now** in the header. No transcript, composer or model answer shows. The chat file opens with the `practice-cards` marker and the code-made pose, and holds no model call.
- `retry`: a wrong answer flips to the tutor's line and the first hint, with one more try. **Another hint** opens the second and the third, then goes away. The record already holds the card's row, missed with one hint.
- `wrong-again`: a second wrong answer shows the model answer, the one saved when the card was posed, as plain text (no math), and the misconception. The card's row is replaced: missed, three hints, structural.
- `next`: **Next** shows a card on another Idea. The drive times it in the page, from the click to the first frame with the new card. It fails above 300 ms.
- `right`: a right answer shows the check and the line.
- `skip`: **Next** shows the harder card, tagged **Medium**. **Skip** shows another card and writes a skipped row. Both are timed against the same 300 ms bound.
- `done-for-now`: **Done for now** ends the session in code: `endedAt` is set, the card shows "This session has ended.", and the header button is gone. A second end changes nothing. The session made exactly the script's three model calls, and the record holds three rows: missed, right, skipped.

## How to get to it (user POV)

- Launch with `--seed cards --script .../practice-cards.json`, open `/`, click **Practice** on Accounting. Click **Type**, answer, and **Submit**. Open the hints with **Another hint**, answer again, then **Next**, answer, **Next**, **Skip**, and **Done for now**.

## Driving it with scripts/drive.mjs

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed cards --script .claude/skills/verify-acumen/scripts/model-scripts/practice-cards.json
node .claude/skills/verify-acumen/scripts/drive.mjs practice-cards --port 3011
```

Screenshots: `1-card-front.png`, `2-flip-retry.png`, `2b-three-hints.png`, `3-flip-wrong-again.png`, `4-next-card.png`, `5-flip-right.png`, `6-after-skip.png`, `7-done-for-now.png`. `result.json` holds the record's rows and the timings.

## Gotchas

- The feature uses up the script. Relaunch before you run it again.
- The script makes the `grade_card` calls itself, so the feature proves the wiring (the pose, the flips, the rows, Next and Skip with no model call), not how a real Practitioner grades or what hints it writes.
- The record file can hold two lines for one card: the first flip's row, then the retry's, which replaces it. The drive reads rows the way the plugin does, by ID.
- `next dev` builds the card route's POST handler on its first call, which can take a second on a loaded machine (the server log splits it as `next.js` time, with about 50 ms of `application-code`). The drive sends one refused move first, outside the timing, so the bound applies to the card path itself. Measured: 64 to 134 ms for Next and Skip, against the 300 ms bound.
