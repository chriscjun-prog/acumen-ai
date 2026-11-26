# Question Bank draws, numeric checks and Pick ideas

With a Question Bank loaded (`LH_CONTENT_DIR`), the IB plugin gives the Practitioner `bank_questions` and `check_numeric`. `bank_questions` draws up to three questions for the session's Topic: Ideas the Practice Record says are due come first, Ideas not due yet are skipped, and a question drawn earlier in the session never comes back. `check_numeric` grades the learner's latest answer against a numeric question in code. Each Topic card also has **Pick ideas**, which opens the Topic's Practice draft with the chain picker limited to ideas that Topic's own sessions taught.

`launch.sh --seed bank` copies the golden seed and runs `scripts/seed-bank.mjs` on the scratch instance: a synthetic four-item bank in `.run/instances/<port>/content/` (never real bank text), a Practice Record with `n_465398b5356a` due today and a solid Idea not due yet, and the golden teach session tagged `accounting` with two propositions (chain `arg_fa0cac1c36bd`) linked to it.

## Sub-features

- `bank-draw`: Practice on the Accounting card. The scripted `bank_questions` call (basic level) returns the due item `acc-0001` first, then `acc-0003`. The solid Idea's `acc-0002` and the advanced `acc-0004` are left out. The result opens with "Bank questions are starting points, not scripts." and lists the due return before the new questions, with the numeric answer.
- `numeric-check`: the learner answers "net income falls by $10" and the scripted `check_numeric` marks it wrong ("0 of 1 correct"). With the problem still open, the learner expands every tool row in the transcript, and none shows the expected value (-7.5), a tolerance or the model answer. After the hint, "10 - 2.50 = 7.50, so net income falls by $7.50" is marked correct (the 10 and 2.50 are inputs to a sum with a stated result, so they do not count against it), and the scripted conclude follows.
- `pick-ideas`: **Pick ideas** on the Accounting card opens "Practice Accounting". The picker reads "1 chain · 2 nodes" and lists only the source holding that chain. Picking it shows "2 ideas picked", and Enter starts an Accounting Practice session whose session context holds the two propositions.

## How to get to it (user POV)

- Launch with `--seed bank --script .../bank-practice.json`, open `/`, click **Practice** on Accounting, answer twice in **Your thinking**. Then go Home, click **Pick ideas** on Accounting, click **Pick ideas**, check the source, click **Done**, and press Enter.

## Driving it with scripts/drive.mjs

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed bank --script .claude/skills/verify-acumen/scripts/model-scripts/bank-practice.json
node .claude/skills/verify-acumen/scripts/drive.mjs bank-practice --port 3011
```

Screenshots: `1-home.png`, `2-due-item-posed.png`, `3-wrong-answer-checked.png`, `3b-tool-rows-opened.png`, `4-right-answer-concluded.png`, `5-pick-ideas-draft.png`, `6-picker-taught-only.png`, `7-ideas-picked.png`, `8-picked-session.png`.

## Gotchas

- The feature uses up the script's eight steps. Relaunch before you run it again.
- The script makes the tool calls itself, so the feature proves the draw, the grading and the picker filter, not a real Practitioner's choice of what to pose or how it explains a miss.
- The tool calls show as collapsed `BANK_QUESTIONS` and `CHECK_NUMERIC` rows in the transcript. An expanded row shows the tool's details, not its result text: the drawn ids and due Idea names, or each value's label and status. Only the result text, which the Practitioner reads, carries model answers and the numbers the learner gave. Keep it that way: the drive expands every row while the problem is open and fails on an expected value, a tolerance or a model answer.
