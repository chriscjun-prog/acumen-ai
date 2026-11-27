# Back to a session

Browser Back to a session shows what its saved record holds. Next restores a page from Back or Forward with the payload of that page's last fresh visit, with no request to the server, so the session reads its record again when it opens. A Practice session started from Home shows the posed problem, not the empty "New session" state. A problem answered since the last fresh visit shows its conclude card, not the dock open again.

## How to get to it (user POV)

- Home → Practice on a Topic card → "+ Teaching" in the sidebar → browser Back.
- Open the session from the sidebar, answer the problem, "+ Teaching", browser Back.

## Driving it with scripts/drive.mjs

Preconditions: a `--script` instance on `scripts/model-scripts/practice-basic.json`. The feature uses up the script, so relaunch before repeating it.

- `node .claude/skills/verify-acumen/scripts/drive.mjs back-to-session --port 3010`
- Practice on the Accounting card and wait for the scripted problem (`1-problem-posed.png`).
- "+ Teaching", then Back. The session shows the problem in the Practice dock with YOUR THINKING open, and no "The teacher will open by probing" empty state (`2-back-from-teaching.png`).
- "+ Teaching", open the Accounting row in the sidebar, type an answer and submit it. The scripted conclude answers (`3-concluded.png`).
- "+ Teaching", then Back. The session shows the conclude card and the dock stays closed (`4-back-after-answering.png`). `GET /api/chats/<id>` holds the answer and no turn runs.

## Gotchas

- The first Back restores the payload from the Home push, taken before the tutor posed anything. The second Back restores the payload from the sidebar open, taken while the problem was still open. Each is a different stale seed.
- `tests/chat-stale-seed.test.tsx` also covers a turn still running when the student comes back: the session attaches to it and shows THINKING…. The scripted model replies at once, so this feature cannot hold a turn open.
