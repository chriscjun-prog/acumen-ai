# Ways into Practice: Mixed review and Your question

Two ways into Practice on Home open the same card screen as a Topic card (BUILD-PLAN D4). **Mixed review** is every Topic together, starting with the student's weakest Ideas. **Paste your own question** turns the pasted text into a card tagged "Your question" in the student's deck, which comes back like any other card.

`launch.sh --seed ways-in` copies the golden seed and runs `scripts/seed-ways-in.mjs` on the instance: six synthetic cards in Accounting, DCF and LBO in `.run/instances/<port>/content/` (never real bank text), and a Practice Record with two Ideas due back. The LBO Idea was missed three times, two to four days ago, so it is the weakest, and its card is Hard. The Accounting one was missed once, five days ago, so it has been due longer, and its card is Easy. `scripts/model-scripts/ways-in.json` holds the two grades the pasted card asks for: wrong with three hints, then wrong again with a misconception and the tutor's worked answer.

## Sub-features

- `mixed-review`: Mixed review opens a card on the weakest Idea, the LBO one, tagged **Hard** and "You missed this on <weekday>", ahead of the Easy card on the Accounting Idea due longer. Weakness ranks ahead of the Level step here. The progress bar counts the whole bank. The chat file has no Topic, is titled `Mixed review`, and was posed by code with no model call. **Skip** shows the Accounting Idea, then an unseen DCF card tagged "Mixed review", from the Topic the session has not served.
- `your-question`: a DCF question pasted into **Paste your own question** and sent with Enter opens a new session on it: a card tagged **Easy** and "Your question", at "0 / 3 cards" in DCF's deck. The record holds it as an own card (`own:<chat id>`) in DCF on the terminal value Idea the matcher found. The chat file has `"topic": "dcf"`, and the sidebar lists it under DCF.
- `own-reveal`: a wrong answer flips to the tutor's line and first hint. A second wrong answer shows the tutor's worked answer where a bank card shows its model answer, because a pasted question has none, and the misconception. The record holds one missed row for the own card.
- `comes-back`: the next day, Practice on DCF opens on the missed Idea as another bank question on it, tagged "You missed this on <yesterday>". The drive stands in for the night by moving the pasted session's card and row back one day in the scratch record.
- `unplaced`: a paste that shares no word with the bank stays on Home with the reason under the box, and starts no session.
- `sidebar-practice`: with the deck loaded, the sidebar's **Practice** opens a draft that says "Paste your own question.", with no **Pick nodes** chip and no Idea named. A question pasted there opens the card screen on it, tagged "Your question", with no model call.

## How to get to it (user POV)

- Launch with `--seed ways-in --script .../ways-in.json`, open `/`, click **Practice** on Mixed review, then **Skip** twice and **Done for now**.
- On Home, paste a question into **Paste your own question** and press Enter. Answer it wrong twice, then **Done for now**. The next day, click **Practice** on DCF.

## Driving it with scripts/drive.mjs

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed ways-in --script .claude/skills/verify-acumen/scripts/model-scripts/ways-in.json
node .claude/skills/verify-acumen/scripts/drive.mjs ways-in --port 3011
```

Screenshots: `1-mixed-review-weakest.png`, `2-mixed-review-next-topic.png`, `3-paste-your-own-question.png`, `4-your-question-card.png`, `5-your-question-revealed.png`, `6-next-day-it-comes-back.png`, `7-unplaced-question.png`, `8-sidebar-practice-draft.png`, `9-sidebar-paste-card.png`.

## Gotchas

- The feature uses up the script and moves a session's rows back a day. Relaunch before you run it again.
- The refused paste is a 422 from `POST /api/chats`, which the drive prints as a NOTE line. That is the expected answer, not a failure.
- On a loaded machine **Skip** and **Done for now** can stay disabled for a moment after a card shows, so the drive waits for each to be enabled before it clicks.
- The record is rewritten through a new file because the plugin re-reads its log only when the file's inode changes or it grows.
- The matcher runs on the synthetic bank, so this proves the wiring (filing, tagging, the deck, the reveal, the return), not how well it matches real pastes. `scripts/match-questions.ts` measures that against the content checkout.
- The script makes the `grade_card` calls itself, so the worked answer is scripted text, not a real tutor's.
