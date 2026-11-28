# Back to a session

Browser Back to a session shows what its saved record holds. Next restores a page from Back or Forward with the payload of that page's last fresh visit, with no request to the server, so the session reads its record again when it opens. A Practice session started from Home shows the posed problem, not the empty "New session" state. A problem answered since the last fresh visit shows its conclude card, not the dock open again. A session renamed since then, in the header or the sidebar, shows its new title in the header.

## How to get to it (user POV)

- Home → Practice on a Topic card → "+ Teaching" in the sidebar → browser Back.
- Open the session from the sidebar, answer the problem, "+ Teaching", browser Back.
- Rename the session in the header, "+ Teaching", browser Back. Or "+ Teaching", rename the session in the sidebar, browser Back.

## Driving it with scripts/drive.mjs

Preconditions: a `--script` instance on `scripts/model-scripts/practice-basic.json`. The feature uses up the script, so relaunch before repeating it.

- `node .claude/skills/verify-acumen/scripts/drive.mjs back-to-session --port 3010`
- Practice on the Accounting card and wait for the scripted problem (`1-problem-posed.png`).
- "+ Teaching", then Back. The session shows the problem in the Practice dock with YOUR THINKING open, and no "The teacher will open by probing" empty state (`2-back-from-teaching.png`).
- "+ Teaching", open the Accounting row in the sidebar, type an answer and submit it. The scripted conclude answers (`3-concluded.png`).
- "+ Teaching", then Back. The session shows the conclude card and the dock stays closed (`4-back-after-answering.png`). `GET /api/chats/<id>` holds the answer and no turn runs.
- Rename the session in the header, "+ Teaching", then Back. The header shows the new title (`5-back-after-header-rename.png`).
- "+ Teaching", rename the session from the sidebar's context menu, then Back. The header shows the sidebar's title (`6-back-after-sidebar-rename.png`). `GET /api/chats/<id>` has each title.

## Gotchas

- The first Back restores the payload from the Home push, taken before the tutor posed anything. The second Back restores the payload from the sidebar open, taken while the problem was still open. Each is a different stale seed. Both renames go Back to the seed from the sidebar open, which still holds "Accounting".
- `tests/chat-stale-seed.test.tsx` also covers a compaction that ended while the student was away (no COMPACTING CONTEXT… spinner), and a turn still running when the student comes back: the session attaches to it and shows THINKING…. The scripted model replies at once, so this feature cannot hold a turn open.
