# Practice as cards

With a Question Bank loaded, Practice is a deck of cards (BUILD-PLAN D2). Code poses each card from the deck, so the first card and every **Next** and **Skip** come with no model call. The Practitioner only grades, through `grade_card`, and code turns its verdict and the try into the flip. The card screen shows the card alone, never the transcript.

`launch.sh --seed cards` copies the golden seed and runs `scripts/seed-cards.mjs` on the instance: three synthetic Accounting cards in `.run/instances/<port>/content/` (never real bank text) on three Ideas in three Subtopics, two at the easier Level and one at the harder, and no Practice Record. `scripts/model-scripts/practice-cards.json` holds the grades the run asks for (a right verdict on a wrong quoted number, which code refuses, then wrong with three hints, partly right with a misconception, and right) and the reply to the typed Practice draft.

## Sub-features

- `front`: Practice on the Accounting card opens a card tagged **Easy** and **From the bank · Accounting**, with **Type**, **Speak** and **Skip**, the progress bar at "0 / 3 cards" and **Done for now** in the header. No transcript, composer or model answer shows. The chat file opens with the `practice-cards` marker and the code-made pose, and holds no model call. Escape discards nothing: no dialog opens and the card stays.
- `numeric`: the first card is numeric. The scripted tutor first calls the answer "net income falls by $10" right, quoting "falls by $10". Code reads -10 against -7.5 and refuses ("Change in net income ($): wrong. "falls by $10" reads as -10"), so the card never shows right, and the script's next grade flips it to the retry.
- `retry`: a wrong answer flips to the tutor's line and the first hint, with one more try. **Another hint** opens the second and the third, then goes away. The record already holds the card's row, missed with one hint.
- `wrong-again`: a second wrong answer shows the model answer, the one saved when the card was posed, as plain text (no math), and the misconception. The card's row is replaced: missed, three hints, structural.
- `next`: **Next** shows a card on another Idea. The drive times it in the page, from the click to the first frame with the new card. It fails above 300 ms. A Skip sent for the card already left, as a second tab or a retry would, is refused with 409 and writes nothing.
- `ready`: after every **Next** and **Skip**, the new card is ready at once. A MutationObserver watches **Skip** and **Done for now** from the moment the card appears: Done for now is never disabled, and Skip, once enabled, stays enabled. The drive presses Escape right after the card shows, and no dialog opens. Before the fix, the card re-read the record and Escape showed "Abort this turn?".
- `keyboard`: the second card is answered by keyboard alone. Tab focuses **Type**, Enter opens the answer box with focus in it, and Enter sends the answer. On the last card, Tab walks **Type**, **Speak**, **Skip**, **Done for now** and the round summary's **Learn this**, then wraps to Type. Enter on Done for now, reached by Tab, ends the session.
- `right`: a right answer shows the check and the line. An answer then posted for that finished card, as a stale tab would send it, gets 400 "This card is already graded. Press Next for the next card." and costs no model call.
- `skip`: **Next** shows the harder card, tagged **Medium**. **Skip** shows another card and writes a skipped row. Both are timed against the same 300 ms bound.
- `practice-again`: Home, then **Practice** on Accounting again, reopens the same open session on the same card, at "2 / 3 cards". Its sidebar row reads "2 / 3 cards" and how long ago, never "Problem waiting". That Home open wrote the session's round summary, which shows above the card (see [round-summary](./round-summary.md)).
- `done-for-now`: **Done for now** ends the session in code: `endedAt` is set, the round summary replaces the card (Synthetic cash improved, Synthetic taxes to revisit with **Learn this**; the skipped card shows nothing) with "This session has ended.", and the header button is gone. A second end changes nothing. The session made exactly the script's four grading calls, and the record holds three rows: missed, right, skipped.
- `typed-draft`: a Practice draft with a typed question (`/chat/new?mode=practice&topic=accounting`) keeps it. Only Home's **Practice** opens on a card; this session sends the question to the Practitioner, whose scripted reply shows, and holds no card.

## How to get to it (user POV)

- Launch with `--seed cards --script .../practice-cards.json`, open `/`, click **Practice** on Accounting. Click **Type**, answer, and **Submit**. Open the hints with **Another hint**, answer again, then **Next**. Press Tab and Enter, type the answer and press Enter. Then **Next**, **Skip**, and Tab to **Done for now** and press Enter.
- Practice on the same Topic card again, before Done for now, reopens this session on its card. The sidebar row reads "0 / 3 cards" and how long ago.

## Driving it with scripts/drive.mjs

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed cards --script .claude/skills/verify-acumen/scripts/model-scripts/practice-cards.json
node .claude/skills/verify-acumen/scripts/drive.mjs practice-cards --port 3011
```

Screenshots: `1-card-front.png`, `2-flip-retry.png`, `2b-three-hints.png`, `3-flip-wrong-again.png`, `4-next-card.png`, `5-flip-right.png`, `6-after-skip.png`, `6b-practice-again.png`, `7-done-for-now.png`, `8-typed-practice-draft.png`. `result.json` holds the record's rows and the timings.

## Gotchas

- The feature uses up the script. Relaunch before you run it again.
- Speak needs a Deepgram key and a microphone, which no instance has, so the drive never records.
- The script makes the `grade_card` calls itself, so the feature proves the wiring (the pose, code's numeric grade, the flips, the rows, Next and Skip with no model call), not how a real Practitioner grades, which quote and sign it picks, or what hints it writes.
- The record file can hold two lines for one card: the first flip's row, then the retry's, which replaces it. The drive reads rows the way the plugin does, by ID, and skips the round summary's lines.
- `next dev` builds the card route's POST handler on its first call, which can take a second on a loaded machine (the server log splits it as `next.js` time, with about 50 ms of `application-code`). The drive sends one refused move first, outside the timing, so the bound applies to the card path itself. Measured: 64 to 134 ms for Next and Skip, against the 300 ms bound.
