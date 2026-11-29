# Topic home

Home shows one card per Topic from `content/topics.json`, in that file's order, each with **Learn** and **Practice**, then a **Mixed review** entry with Practice only. Practice starts a session right away. Learn opens the goal box at `/chat/new?topic=<id>`, scoped to the Topic, and an empty goal is allowed. Each session records its Topic in the chat file's `topic` field, and the sidebar groups sessions under Topic headings, with sessions that have no Topic under **Other sessions** below them.

## Sub-features

- `topics-cards`: nine cards in `content/topics.json` order with its labels, each with Learn and Practice (Pick ideas retired with D4; the graph page's Practice this replaces it). Mixed review has Practice only. Paste your own question sits below it, its Practice waiting for a question (the `ways-in` feature drives it).
- `topics-keyboard`: Tab walks the card controls in order (Learn, then Practice, per card), and Enter activates the focused one.
- `topics-narrow`: at 700px wide with the sidebar open, each card becomes a row and no card clips its buttons. The layout follows the dock's width, not the viewport's.
- `topics-practice`: Practice on the Accounting card opens a Practice session. The script's problem renders. The chat file has `"topic": "accounting"`, `"kind": "practice"` and the title `Accounting`. The sidebar shows the row under **Accounting**, and the seeded sessions under **Other sessions** below it.
- `topics-learn`: Learn on the Accounting card opens `/chat/new?topic=accounting` titled "Learn Accounting", with Send enabled while the goal is empty. Enter starts a Learn session titled `Accounting` with `"topic": "accounting"` and no `kind`, and the script's Prober reply renders.
- `topics-mixed-review`: Practice on Mixed review opens a Practice session titled `Mixed review` with no `topic`. The sidebar lists it under **Other sessions**.
- `topics-filter`: the Practice filter leaves one row under Accounting.

## How to get to it (user POV)

- Open `/`. Click **Practice** or **Learn** on a Topic card, or **Practice** on Mixed review.

## Driving it with scripts/drive.mjs

Preconditions: an instance launched with `scripts/launch.sh --port 3010 --script .claude/skills/verify-acumen/scripts/model-scripts/topics.json` (golden seed). `all` skips this feature, so run it by name:

```bash
node .claude/skills/verify-acumen/scripts/drive.mjs topics --port 3010
```

Screenshots: `1-topic-home.png`, `1b-topic-home-700.png`, `2-accounting-practice.png`, `3-accounting-learn-goal-box.png`, `4-accounting-learn.png`, `5-sidebar-groups.png`, `6-practice-filter.png`.

## Gotchas

- The feature uses up the script's three steps (Practice pose, Prober reply, Mixed review reply). Opening Home with the Practice session left open writes no Recap and asks for no model call. Relaunch before you run it again.
- The golden seed's two sessions have no Topic, so they are the starting contents of **Other sessions**. The feature reads its expected counts from `GET /api/chats` before it starts.
- Headings are styled uppercase. Read them with `textContent`, not `innerText`, which applies the CSS transform.
- The script proves the wiring, not what a real Prober or Practitioner would say about a Topic.
