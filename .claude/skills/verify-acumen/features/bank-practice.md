# Question Bank draws and Pick ideas

With a Question Bank loaded (`LH_CONTENT_DIR`), the IB plugin gives the Practitioner `bank_questions`. It draws up to three questions for the session's Topic: Ideas the Practice Record says are due come first, Ideas not due yet are skipped, and no question or due Idea from an earlier draw in the session comes back. Each Topic card also has **Pick ideas**, which opens the Topic's Practice draft with the chain picker limited to ideas that Topic's own sessions taught.

`launch.sh --seed bank` copies the golden seed and runs `scripts/seed-bank.mjs` on the scratch instance: a synthetic three-Idea curriculum and four-item bank in `.run/instances/<port>/content/` (never real bank text), every item tagged with a seeded Idea; a Practice Record with the Idea `seed-tax-shield` due today and a solid Idea not due yet; and the golden teach session tagged `accounting` with two propositions (chain `arg_fa0cac1c36bd`) linked to it. Server start delivers the three seeded Ideas into the graph, untaught.

## Sub-features

- `bank-draw`: Practice on the Accounting card. The scripted `bank_questions` call (easy level) returns the due item `acc-0001` first, then `acc-0003`. The solid Idea's `acc-0002` and the hard `acc-0004` are left out. The result opens with "Bank questions are starting points, not scripts.", lists the due return before the new questions, and carries the model answer and numeric answer for the Practitioner.
- `answer-leak`: the learner answers "net income falls by $10" and the scripted hint follows. With the problem still open, the learner expands every tool row in the transcript. No row shows the expected value (-7.5), a tolerance or the model answer, and nothing on the page shows the answer. "net income falls by $7.50" then gets the scripted conclude.
- `pick-ideas`: **Pick ideas** on the Accounting card opens "Practice Accounting". The picker reads "1 chain · 2 nodes" and lists only the source holding that chain. Picking it shows "2 ideas picked", and Enter starts an Accounting Practice session whose session context holds the two propositions.

## How to get to it (user POV)

- Launch with `--seed bank --script .../bank-practice.json`, open `/`, click **Practice** on Accounting, answer twice in **Your thinking**. Then go Home, click **Pick ideas** on Accounting, click **Pick ideas**, check the source, click **Done**, and press Enter.

## Driving it with scripts/drive.mjs

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed bank --script .claude/skills/verify-acumen/scripts/model-scripts/bank-practice.json
node .claude/skills/verify-acumen/scripts/drive.mjs bank-practice --port 3011
```

Screenshots: `1-home.png`, `2-due-item-posed.png`, `3-wrong-answer-hinted.png`, `3b-tool-rows-opened.png`, `4-right-answer-concluded.png`, `5-pick-ideas-draft.png`, `6-picker-taught-only.png`, `7-ideas-picked.png`, `8-picked-session.png`.

## Gotchas

- The feature uses up the script's six steps. Relaunch before you run it again.
- The script makes the tool calls and gives the hint itself, so the feature proves the draw, the leak guard and the picker filter, not how a real Practitioner grades or explains a miss. No code grades numeric answers yet.
- The draw shows as a collapsed `BANK_QUESTIONS` row in the transcript. An expanded row shows the tool's details, not its result text: the drawn question ids and the due Ideas' keys. Only the result text, which the Practitioner reads, carries model answers. Keep it that way: the drive expands every row while the problem is open and fails on an expected value, a tolerance or a model answer.
