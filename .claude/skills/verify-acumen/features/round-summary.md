# The round summary

A Practice card session ends with a short round summary (BUILD-PLAN D3b): the Subtopics this session's answers improved, and the Subtopics to revisit, each with **Learn this**. Code writes it from the session's answer rows in the Practice Record, with no model call. **Done for now** shows it in place of the card. A card session left open gets the same summary the next time the learner opens Home or starts a session, and stays open: its card, and a half-typed answer in another window, are untouched, and only Done for now ends it. The session then shows the summary above its card until the card moves on. The record keeps the last summary written for a session, in D1's line format, until the session answers again: a summary that still holds is not written again, and one the session has answered past shows nowhere until it is rewritten.

`launch.sh --seed cards` gives each of its three synthetic cards an Idea in its own Subtopic: Synthetic taxes, Synthetic cash and Synthetic tax timing (no Subtopic label repeats an Idea's name, so the run can check that no Idea shows). `scripts/model-scripts/round-summary.json` holds the six steps the run asks for: wrong then partly on the tax-shield card, right on the inventory card, the Prober's reply in the Learn session that Learn this opens, then right on the deferred-tax card and the tax-shield card.

## Sub-features

- `sidebar-follows-next`: after **Next**, the sidebar row reads the new card's progress ("1 / 3 cards") with no turn, because the card move's `record-changed` now refreshes the sidebar. Before, it lagged one Next behind.
- `left-open`: one missed card (taxes) and one right card (cash), then **Next** and a half-typed answer on the third card. Nothing is summarized while the learner stays. Home opened in a second window writes one summary line for the session, dated today: cash improved, taxes to revisit. No model call runs. After 3 s the first window still has the same card, the half-typed answer and Done for now, nothing pops in, and the chat file has no `endedAt`. Reloading Home rewrites nothing (the record is byte-identical).
- `back`: Mod+G to Home, then browser Back. The session, restored from the page cache, reads its saved summary and shows it above the same card: Improved "Accounting · Synthetic cash", To revisit "Accounting · Synthetic taxes" with one **Learn this**. No Idea name or ID shows.
- `learn-this`: **Learn this** opens `/chat/new?cardSession=<the session>&revisit=Accounting · Synthetic taxes`, the Learn draft in Accounting that says it starts on that Subtopic, with no Pick nodes chip and no Idea name or ID. Enter starts the Learn session: its first message attaches the missed Idea for the Prober and names the Practice session, its context card shows the Subtopic and no Idea, and **Back to your card** returns to the session, which still shows its summary above the same card.
- `done-for-now`: **Done for now** shows the summary in place of the card with "This session has ended.". The record still holds one summary line for the session, since Done for now's equals the left-open one. A second end answers the same summary and writes nothing. The sidebar row drops the deck's progress, and a reload still shows the summary.
- `rewritten`: **Practice** on Accounting starts a new session on the unseen deferred-tax card. A right answer, then Mod+G, writes its summary (tax timing improved). Back through the sidebar it shows above the card, and **Next** closes it and brings back the missed tax-shield card. A right answer, then a reload, shows no summary, since the session answered past it. Mod+G writes a second summary line (taxes and tax timing improved), and the session shows that last one. It stays open. The two Practice sessions made exactly the script's five grading calls.

## How to get to it (user POV)

- Launch with `--seed cards --script .../round-summary.json`, open `/`, click **Practice** on Accounting. Answer the first card wrong twice, press **Next**, answer the second right, press **Next**, and start typing. Open Home in another window, or leave and come back. Then press **Done for now**.

## Driving it with scripts/drive.mjs

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed cards --script .claude/skills/verify-acumen/scripts/model-scripts/round-summary.json
node .claude/skills/verify-acumen/scripts/drive.mjs round-summary --port 3011
.claude/skills/verify-acumen/scripts/cleanup.sh --port 3011
```

`all` skips this feature.

Screenshots: `1-half-typed-card.png`, `2-first-window-after-home.png`, `3-back-shows-summary.png`, `4-learn-this.png`, `4b-learn-session.png`, `5-done-for-now.png`, `6-rewritten-summary.png`.

## Gotchas

- The feature uses up the script. Relaunch before you run it again.
- `next dev` builds a route's POST handler on its first call, which took 16 s under load. The drive first sends one refused card move and one end for an unknown session, so both routes are built before the checks; the server log shows a 400 and a 404 for them.
- The script makes the `grade_card` calls itself, so the run proves the rows, the summary rules, the triggers and the screen, not a real Practitioner's grading.
- Practice sessions without cards (a typed Practice draft, Pick ideas) still end with the model's Recap; the `recap` and `auto-recap` features cover them until D4 retires those sessions.
- A half-typed card answer lives in the card view, so in one window it goes when the learner leaves the session. Only the second-window path keeps it.
