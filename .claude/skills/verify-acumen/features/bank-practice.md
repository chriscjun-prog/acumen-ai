# The due card and Pick ideas

With a Question Bank loaded (`LH_CONTENT_DIR`), Practice is a deck of cards (see [Practice as cards](./practice-cards.md)), and the deck reads the Practice Record. This feature checks that a version 1 Recap's due Idea comes back as the first card, that the card's front never shows its answer, and that **Pick ideas** still opens a Practice draft whose chain picker is limited to ideas that Topic's own sessions taught. A Pick ideas session has picked propositions, so the Practitioner poses its problems as before.

`launch.sh --seed bank` copies the golden seed and runs `scripts/seed-bank.mjs` on the scratch instance: a synthetic three-Idea curriculum and four-item bank in `.run/instances/<port>/content/` (never real bank text), every item tagged with a seeded Idea; a version 1 Practice Record with the Idea `seed-tax-shield` due today and a solid Idea not due yet; and the golden teach session tagged `accounting` with two propositions (chain `arg_fa0cac1c36bd`) linked to it. Server start delivers the three seeded Ideas into the graph, untaught.

## Sub-features

- `due-card`: Practice on the Accounting card opens a card session on `acc-0001`, the due Idea's question, tagged **Easy** and "You missed this on" yesterday's weekday. The card's pose carries the bank's model answer for the tutor, and no model call posed it.
- `answer-leak`: nothing on the page shows the expected value (-7.5), the tax saving or the model answer before the learner answers.
- `pick-ideas`: **Pick ideas** on the Accounting card opens "Practice Accounting". The picker reads "1 chain · 2 nodes" and lists only the source holding that chain. Picking it shows "2 ideas picked", and Enter starts an Accounting Practice session whose session context holds the two propositions.

## How to get to it (user POV)

- Launch with `--seed bank --script .../bank-practice.json`, open `/`, click **Practice** on Accounting. Then go Home, click **Pick ideas** on Accounting, click **Pick ideas**, check the source, click **Done**, and press Enter.

## Driving it with scripts/drive.mjs

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed bank --script .claude/skills/verify-acumen/scripts/model-scripts/bank-practice.json
node .claude/skills/verify-acumen/scripts/drive.mjs bank-practice --port 3011
```

Screenshots: `1-home.png`, `2-due-card.png`, `5-pick-ideas-draft.png`, `6-picker-taught-only.png`, `7-ideas-picked.png`, `8-picked-session.png`.

## Gotchas

- The script's one step answers the Pick ideas session. Relaunch before you run the feature again.
- `bank_questions` retired with D2: code picks every card, so no tool draws from the bank any more.
