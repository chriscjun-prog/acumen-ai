# Submit while the tutor replies

While a turn still runs (the reply streams, or the page reads the saved session back after it), the answer docks would refuse a submission. Submit thinking and Submit answer are disabled then, and the hint row says `tutor is replying…` instead of `↵ submits · ⇧↵ newline`. The typed work stays in the field and the same Submit works once the turn settles.

## How to get to it (user POV)

- Start a Practice session and type into YOUR THINKING before the tutor has finished posing the problem.

## Driving it with scripts/drive.mjs

Preconditions: a `--script` instance on `scripts/model-scripts/practice-basic.json`. The feature uses up the script, so relaunch before repeating it.

- `node .claude/skills/verify-acumen/scripts/drive.mjs busy-submit --port 3010`
- Practice on the Accounting card. The feature holds every `GET /api/chats/<id>/stream` until it releases them. The page shows the problem from its read of the saved session, then waits on the stream, so the turn stays in its settling phase with the problem shown.
- Types an answer. `practice-send` is disabled and the hint row reads `tutor is replying…` (`1-busy-dock.png`). A click and Enter send no `POST /api/chat`, and the field keeps the answer.
- Releases the held reads. `practice-send` enables and the hint row is back (`2-dock-ready.png`). One click sends the answer and the scripted conclude answers it (`3-concluded.png`). `GET /api/chats/<id>` holds the answer.

## Gotchas

- The scripted model replies at once, so without the held stream the busy window is too short to click into. A real model's stream, or a slow first compile of the stream route, gives the same window on its own.
- With request interception on, the POST's own stream ends without `[DONE]`, so the page recovers by reading the saved session and attaching `/stream`. If a run never requests `/stream`, the first check fails rather than passing silently.
- `tests/dock-busy-submit.test.tsx` covers the Teach question dock's Submit answer the same way. No script poses a Teach question yet, so this feature drives Practice only.
