# A continuation that runs on open

A session whose record owes the tutor a turn, because the server stopped mid-turn or a grading call was refused, runs that turn when its page opens. The page shows the turn's result as soon as it is saved, with no reload. On a card, that is the new flip with its answer box and Skip, never "Checking your answer…" over a card that is already graded. In a Learn session, it is the tutor's reply after the answered question.

## How to get to it (user POV)

- A card answered just before the server stopped, between the refused grade and the next one: open the session by its address or reload it.
- A Learn session whose answer the tutor never replied to: open it by its address or reload it.

## Driving it with scripts/drive.mjs

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3010 --seed cards --script .claude/skills/verify-acumen/scripts/model-scripts/load-continuation.json
node .claude/skills/verify-acumen/scripts/drive.mjs load-continuation --port 3010
```

- Practice on Accounting, answer the numeric card. The scripted tutor's right claim is refused by code, and its next grade flips the card to the retry.
- The drive cuts that last grade from the record, so the record ends on the refused grade as a stop between the two calls leaves it. `GET /api/chats/<id>` ends on that result and no turn runs.
- It opens `/chat/<id>` cold. The continuation grades the card, and within 20 s the card shows the continuation's retry flip, Skip enabled and an answer box, with no "Checking your answer…" (`1-card-continued-on-open.png`). The record holds exactly one more grade.
- It writes a Learn record, the golden Learn session up to its first answered question, and opens it cold. Within 20 s the page shows the scripted reply (`2-learn-continued-on-open.png`), and the record holds exactly that one new message.

## Gotchas

- The feature uses up the script. Relaunch before you run it again.
- Opening from the sidebar does not prove this. The events channel is already open there, and its turn-started event attaches the view even when the view's own attach is lost. A cold open connects the channel after the scripted turn has settled.
- `next dev` runs React in StrictMode, which stops the view and connects it again while the continuation's POST is in flight. `tests/chat-load-continuation.test.tsx` covers the same race in both modes.
