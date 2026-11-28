# Question Bank draws, numeric checks and Pick ideas

With a Question Bank loaded (`LH_CONTENT_DIR`), the IB plugin gives the Practitioner `bank_questions` and `check_numeric`. `bank_questions` draws up to three questions for the session's Topic: Ideas the Practice Record says are due come first, Ideas not due yet are skipped, and no question or due Idea from an earlier draw in the session comes back. `check_numeric` grades a numeric question in code from the Practitioner's quote of the learner's final answer and its sign, read against the value's label: the quote must be in the learner's latest answer word for word and hold one number. Code then reads the number's unit and scale and grades it with the Practitioner's sign within tolerance as right or wrong; anything else is unclear. Code reads no sign from the learner's text. Each value gets one grade per learner answer: a second check of it on the same answer is refused. Each Topic card also has **Pick ideas**, which opens the Topic's Practice draft with the chain picker limited to ideas that Topic's own sessions taught.

`launch.sh --seed bank` copies the golden seed and runs `scripts/seed-bank.mjs` on the scratch instance: a synthetic three-Idea curriculum and four-item bank in `.run/instances/<port>/content/` (never real bank text), every item tagged with a seeded Idea; a Practice Record with the Idea `seed-tax-shield` due today and a solid Idea not due yet; and the golden teach session tagged `accounting` with two propositions (chain `arg_fa0cac1c36bd`) linked to it. Server start delivers the three seeded Ideas into the graph, untaught.

## Sub-features

- `bank-draw`: Practice on the Accounting card. The scripted `bank_questions` call (easy level) returns the due item `acc-0001` first, then `acc-0003`. The solid Idea's `acc-0002` and the hard `acc-0004` are left out. The result opens with "Bank questions are starting points, not scripts.", lists the due return before the new questions, and carries the model answer and numeric answer for the Practitioner.
- `numeric-check`: the learner answers "net income falls by $10". The script quotes "falls by $10" with a negative sign, and code grades it wrong, read as -10, recording the id of the answer it graded. The script then checks the same answer again, quoting the expected "falls by $7.50". Code refuses it ("already graded; ask the learner instead") and grades nothing, and the script gives the hint. The learner then answers "net income ends up $7.50 lower". The script quotes "$7.50 lower" with a negative sign, which code grades right on that new answer, read as -7.5, and concludes. The opened check rows show wrong, then right. Going Home then writes the left-open session's Recap from the script's `write_recap` step, before Pick ideas starts the next session.
- `answer-leak`: after the wrong answer, with the problem still open, the learner expands every tool row: the draw and the graded check. A check row (`data-testid="numeric-check"`, the IB plugin's renderer) shows only each value's grade, never the Practitioner's input. The refused check shows only as the host's "Retrying…" line (`data-testid="tool-retry"`), so the quoted "falls by $7.50" stays hidden. No row shows the expected value (-7.5), a tolerance or the model answer, and nothing on the page shows the answer.
- `pick-ideas`: **Pick ideas** on the Accounting card opens "Practice Accounting". The picker reads "1 chain · 2 nodes" and lists only the source holding that chain. Picking it shows "2 ideas picked", and Enter starts an Accounting Practice session whose session context holds the two propositions.

## How to get to it (user POV)

- Launch with `--seed bank --script .../bank-practice.json`, open `/`, click **Practice** on Accounting, answer twice in **Your thinking**. Then go Home, click **Pick ideas** on Accounting, click **Pick ideas**, check the source, click **Done**, and press Enter.

## Driving it with scripts/drive.mjs

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed bank --script .claude/skills/verify-acumen/scripts/model-scripts/bank-practice.json
node .claude/skills/verify-acumen/scripts/drive.mjs bank-practice --port 3011
```

Screenshots: `1-home.png`, `2-due-item-posed.png`, `3-wrong-answer-hinted.png`, `3b-tool-rows-opened.png`, `4-right-answer-concluded.png`, `4b-check-rows-opened.png`, `5-pick-ideas-draft.png`, `6-picker-taught-only.png`, `7-ideas-picked.png`, `8-picked-session.png`.

## Gotchas

- The feature uses up the script's ten steps, one of them the automatic Recap that opening Home asks for. Relaunch before you run it again.
- The script makes the tool calls, picks the quotes and signs and gives the hint itself. So the feature proves the draw, code's grade of each quote, the leak guard and the picker filter. It does not prove that a real Practitioner picks the right quote, reads the right sign against the label or explains a miss well. Code cannot check the sign: it grades with whatever sign the Practitioner passes.
- The draw shows as a collapsed `BANK_QUESTIONS` host row, which expands to the tool's input and details. Its details are the drawn question ids and the due Ideas' keys. Each graded check shows as a collapsed `CHECK_NUMERIC` row from the IB plugin, which expands to its details only: each value's label, grade, and the learner's own number or the reason it is unclear. A refused check shows as the host's one-line `Retrying…`, as every refused tool call does. The Practitioner's quote can hold words the learner never wrote, such as the model answer, so the check row never shows its input. Only the result text, which the Practitioner reads, carries model answers. Keep it that way: the drive expands every row while the problem is open, scrolling each clear of the Practice dock, and fails on an expected value, a tolerance or a model answer.
