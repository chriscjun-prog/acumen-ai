# Taught-only graph reads, on the delivered Curriculum Graph

With `LH_CONTENT_DIR` set, server start writes every Curriculum Graph Idea from the content checkout into the student's Knowledge Graph, as a proposition whose only source is `src_curriculum` and whose ID is the Idea ID (`src/server/curriculum.ts`). The Prober and the Practitioner read the graph through `list_sessions` and `list_propositions`, and those tools list only taught propositions: ones a student's own session contributed to ([ADR 0002](../../../../docs/adr/0002-curriculum-graph-never-counts-as-taught.md)). `GET /api/graph` still lists every node. Home no longer draws them (D5): the knowledge graph page draws the curriculum by Subtopic, see [graph-page](./graph-page.md).

## Sub-features

- `curriculum-delivered`: the server log shows every Idea in the checkout added at start, the IB plugin loading the bank with no rejects, and the delivery plus the curriculum and bank load under 500 ms. `nodes.jsonl` holds one line per Idea with `src_curriculum` as its only source, and `GET /api/graph` lists every Idea.
- `taught-graph-reads`: with the IB plugin turned off in Settings, a scripted Practice turn on Accounting calls `list_sessions`, then `list_propositions` for the golden teach session and for `src_curriculum`. Before any lesson, `list_sessions` lists only the golden seed's 9 sessions, both `list_propositions` calls list nothing, and no Idea appears.
- `taught-after-lesson`: the drive appends the link lines a teach session's merge would write for the curriculum's first three Ideas, then answers the problem. The second scripted turn repeats the reads: `list_sessions` lists 10 sessions, the teach session with those 3 Ideas; the teach session lists exactly their names; `src_curriculum` still lists nothing; no untaught Idea appears in any result or in the expanded tool cards.

## How to get to it (user POV)

- The student sees no new control. The agents' map reads happen inside a turn. Press `Ctrl+,`, open **Core plugins** and turn **IB technicals** off. Open `/`, click **Practice** on the Accounting card, then answer in **Your thinking**.
- With the IB plugin on, Practice never reaches these reads: it opens a card session, and code poses each card with no model call. A typed question in the Practice draft becomes a Your question card the same way. With the plugin off there is no Question Bank, so the Practitioner poses the problem and reads the map. A Practice draft with picked nodes also reaches the Practitioner, but its picks would put nodes in front of it outside the reads under test. The curriculum and the taught-only filter are core, not the plugin's, so turning it off changes nothing the feature checks.

## Driving it with scripts/drive.mjs

Preconditions: an instance launched with the content seed and the taught-graph script. `all` skips this feature, so run it by name:

```bash
LH_CONTENT_DIR="/path/to/content" .claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed content --script .claude/skills/verify-acumen/scripts/model-scripts/taught-graph.json
node .claude/skills/verify-acumen/scripts/drive.mjs taught-graph --port 3011
node .claude/skills/verify-acumen/scripts/drive.mjs graph --port 3011   # Home and the Chains table still work with the curriculum delivered
```

Screenshots: `1-home-with-curriculum.png`, `2-practice-after-map-reads.png`, `3-practice-after-lesson-reads.png`, `4-map-reads-expanded.png`.

## The content seed

`--seed content` copies the golden seed and serves it with the content checkout in `LH_CONTENT_DIR`, which must hold `curriculum/curriculum.json`. The launcher writes that path to `.run/instances/<port>/content-dir`, and the drive reads its expected Ideas from the same file, so it hard-codes no Idea ID, name or count. The golden fixtures and the content checkout are never edited.

## Gotchas

- The feature uses up the script. Relaunch before you run it again.
- The lesson is three link lines appended to the scratch `nodes.jsonl` mid-run, because a link line written before server start would define the node ahead of the curriculum's line. It stands in for a teach session's extraction merge, which needs a real model.
- The golden teach session contributed no propositions in the golden seed, so before the lesson it is not in `list_sessions`. After it, it is, with 3.
- Main before CG2 fails this feature: nothing delivers the curriculum, so there is no `[curriculum]` line and no Idea in the graph.
