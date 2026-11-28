# A half-typed answer survives leaving the session

In one window, a half-typed answer stays with its session while the student is away: leave through Home, Mod+G or the sidebar, come back, and the field still holds it. Each session keeps its own. Once the answer is submitted and accepted, the field is empty and stays empty on the next visit. The drafts live in the page's memory, so a reload clears them. This covers YOUR THINKING in Practice, a plugin problem's answer and thinking, a card's answer and the hints opened on its retry, and in Learn the question dock's answer and thinking and the reading-thinking field above a check.

## How to get to it (user POV)

- Start a Practice session, type into YOUR THINKING, press Mod+G (or open another session in the sidebar), then open the session again from the sidebar.

## Driving it with scripts/drive.mjs

Preconditions: an instance launched with `--script .claude/skills/verify-acumen/scripts/model-scripts/draft-survives.json` (golden seed). The feature uses up the script, so relaunch before repeating it.

- `node .claude/skills/verify-acumen/scripts/drive.mjs draft-survives-leave --port 3010`
- Practice on the Accounting card, wait for the scripted problem, type a half answer into YOUR THINKING (`1-half-typed.png`).
- Mod+G to Home, then the Accounting row. The field holds the half answer (`2-back-after-mod-g.png`). Home wrote the left-open Recap for the session (the script's `write_recap` step), and the session is still open.
- Type more, open "test session. ask a few questions" in the sidebar (`3-other-session.png`); the draft shows nowhere there. Back on the Accounting row, the field holds the whole draft (`4-back-after-sidebar.png`).
- Submit. The script's hint leaves the problem open and the field is empty (`5-submitted.png`). `GET /api/chats/<id>` holds the submitted thinking. Another session and back: the field is still empty (`6-back-after-submitting.png`).

## The card half

With a Question Bank loaded, Practice is a deck of cards, so the card's drafts need their own instance: `--seed cards --script .claude/skills/verify-acumen/scripts/model-scripts/draft-survives-cards.json`. The same command runs them, because the feature sees the cards seed.

- Practice on the Accounting card, **Type**, and type half an answer (`c1-card-half-typed.png`). Mod+G to Home, then the Accounting row: the answer box is open with the half answer (`c2-card-back-after-mod-g.png`). "test session. ask a few questions" shows no card, and back on Accounting the half answer is still there.
- Finish and submit it. The script's wrong grade flips to the retry. **Another hint** opens the second hint, and **Type** takes half a retry (`c3-retry-two-hints-half-typed.png`). Mod+G and back: both hints are open and the half retry is in the box (`c4-retry-back-after-mod-g.png`).
- Finish and submit the retry. The chat file holds both answers, the retry with `hints: 2`, and the card's row in `practice-record.jsonl` counts two hints. Another session and back shows the same card wrong again, with its model answer and no answer box (`c5-back-after-the-last-try.png`).

## Gotchas

- A Practice session counts as left open once the tutor has replied, so the first Home open after the pose writes its Recap. The script's second step answers that call. Without it, the Recap takes the hint step and the script runs out.
- The Learn docks are not driven here, because no script poses a Learn question. `tests/draft-survives-leave.test.tsx` covers the question dock's answer and the reading-thinking field.
