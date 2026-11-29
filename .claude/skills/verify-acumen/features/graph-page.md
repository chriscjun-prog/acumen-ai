# The knowledge graph page

The IB plugin's `graph` view, at `/plugins/ib/graph`, draws the whole curriculum by Subtopic, grouped by Topic in Home's order, with an edge wherever an Idea in one Subtopic is a prerequisite of an Idea in another (BUILD-PLAN D5). A Subtopic with nothing taught and nothing answered is gray. The rest show their label: Taught, Shaky, Holding or Solid. Tapping one shows its label, its history ("3 right, 1 missed · 2 days ago"), **Practice this** and **Learn this**. Checking several offers Practice for all of them. Home draws no canvas behind the Topic cards and links to the page. Students never see an Idea on it.

The feature runs on the real content checkout, so it hard-codes no Subtopic, Idea or count. It reads the curriculum and the bank from the path in `.run/instances/<port>/content-dir`, and picks its Subtopics by Topic.

## Sub-features

- `home`: Home draws no `canvas` and no proposition count behind the Topic cards, and its **Knowledge graph** row links to `/plugins/ib/graph` (`graph-page-link`).
- `fresh-gray`: the link opens the page titled "Knowledge graph". A fresh student sees every Subtopic in the curriculum file, each `data-state="new"`, under one heading per Topic in Home's order. The page draws one edge per pair of Subtopics the curriculum's prerequisites join, and no Idea name or ID appears in its text or markup.
- `practice-this`: tapping the first Accounting Subtopic shows "Not started" and "No cards answered yet". **Practice this** opens a card session whose chat file holds `subtopics: [that Subtopic]` and `topic: "accounting"`. Its card carries one of the Subtopic's Ideas, is tagged "From the bank · Accounting", and its progress counts the Subtopic's bank cards.
- `shaky-after-a-miss`: after two scripted wrong grades, the Practice Record's last row is a miss, and the page shows that Subtopic as Shaky with "0 right, 1 missed · today". The card's Subtopics are the only ones lit.
- `keyboard`: with nothing focused, the first Tab lands on the first Subtopic's checkbox. Tab reaches the Shaky Subtopic, Enter opens its detail with focus on **Practice this**, Tab moves to **Learn this**, and Escape closes the detail and puts focus back on the Subtopic. Enter twice then reopens the same session.
- `practice-these`: by keyboard, Tab to a Valuation and a DCF Subtopic's checkbox and Space on each. That shows "2 Subtopics selected" and **Practice these**, which Tab reaches and Enter opens: a new session with both in `subtopics`, no Topic, a card on one of them, and progress over both Subtopics' cards.
- `learn-this`: by keyboard, Tab to an Accounting Subtopic, Enter, then Tab to **Learn this** and Enter. It opens `/chat/new` with the Topic, all the Subtopic's Ideas as `attach`, and its name as `label`. The draft says "press Enter to start on Accounting · …", with no Pick nodes chip and no Idea. Enter starts a Learn session whose first message attaches those Ideas with `card: { label }`, whose context card reads "From your knowledge graph" and the Subtopic, and which has no **Back to your card**.
- `four-labels`: the drive appends a right answer from yesterday on one LBO Subtopic, right answers two and three days ago on every Idea of one Merger model Subtopic, and the lesson's link line for one Idea of the Learn this Subtopic. The page then shows Shaky, Taught ("No cards answered yet"), Holding ("1 right, 0 missed · yesterday") and Solid ("N right, 0 missed · 2 days ago") on those Subtopics, every other one gray, and exactly what the `graph-page` call returns.
- `perf`: the page's own work against the 500 ms bound: the median `graph-page` call on a settled page, plus the median time from the call's answer to the drawn page over seven loads from the Home link. The line also reports the whole load from the click and three full reloads, both under `next dev`.

## How to get to it (user POV)

- Open `/` and click **Open** on the Knowledge graph row under the Topic cards. Tap a Subtopic, or check several.
- By keyboard: Tab moves through the checkboxes and Subtopics in page order, then the detail's and the selection's buttons. Enter on a Subtopic jumps to its **Practice this**. Space checks a checkbox.

## Driving it with scripts/drive.mjs

```bash
LH_CONTENT_DIR="/path/to/content" .claude/skills/verify-acumen/scripts/launch.sh --port 3250 --seed content --script .claude/skills/verify-acumen/scripts/model-scripts/graph-page.json
node .claude/skills/verify-acumen/scripts/drive.mjs graph-page --port 3250
```

Screenshots: `1-home-no-canvas.png`, `2-graph-fresh-gray.png`, `3-detail-not-started.png`, `4-practice-this-card.png`, `5-shaky-after-a-miss.png`, `5b-keyboard-learn-this-focused.png`, `6-two-selected.png`, `7-practice-these-card.png`, `8-learn-this-draft.png`, `9-learn-session.png`, `10-four-labels.png`, `11-detail-solid.png`.

## Gotchas

- The feature uses up the script's three steps and writes the Practice Record. Relaunch before you run it again; it refuses an instance that already has a record.
- The seeded rows stand in for answers on earlier days, which the card screen cannot write today. The lesson is one link line appended to the scratch `nodes.jsonl`, as in [taught-graph](./taught-graph.md), standing in for a teach session's extraction merge.
- The detail panel sticks to the bottom of the page, so the drive scrolls a Subtopic to the middle before it taps it.
- Measure the load from a settled Home. Clicking while Home's own requests are in flight measures them too. Under `next dev` every request slows when other work loads the machine, so the whole load from the click swings with it and is reported, not bounded. A production build measures it fairly (`npm run build`, then `next start` on a scratch data dir).
