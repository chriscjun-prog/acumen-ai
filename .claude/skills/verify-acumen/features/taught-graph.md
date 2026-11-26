# Taught-only graph reads

The Prober and the Practitioner read the Knowledge Graph through `list_sessions` and `list_propositions`. Those tools list only taught propositions: ones a student's own session contributed to. A proposition whose only provenance is the Curriculum Graph source (`src_curriculum`) is left out ([ADR 0002](../../../../docs/adr/0002-curriculum-graph-never-counts-as-taught.md)). The graph view on Home still shows every node.

## Sub-features

- `taught-graph-view`: `GET /api/graph` lists all 9 seeded curriculum propositions, untaught ones included.
- `taught-graph-reads`: a scripted Practice turn calls `list_sessions`, then `list_propositions` for the teach session and for `src_curriculum`. The chat file holds the real tool results:
  - `list_sessions` lists 10 sessions (the golden seed's 9 plus the teach session) and no curriculum line.
  - The teach session lists the 3 curriculum propositions it touched.
  - `src_curriculum` lists nothing.
  - None of the 6 untaught curriculum propositions appears in any result.
  - Expanded, the session's tool cards show the same output on screen.

## How to get to it (user POV)

- The student sees no new control. The agents' map reads happen inside a turn. Open `/`, switch the composer to **Practice**, type a goal and press Enter.

## Driving it with scripts/drive.mjs

Preconditions: an instance launched with the curriculum seed and the taught-graph script. `all` skips this feature, so run it by name:

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --seed curriculum --script .claude/skills/verify-acumen/scripts/model-scripts/taught-graph.json
node .claude/skills/verify-acumen/scripts/drive.mjs taught-graph --port 3011
node .claude/skills/verify-acumen/scripts/drive.mjs graph --port 3011   # the graph view still renders with the curriculum seeded
```

Screenshots: `1-graph-with-curriculum.png` (the "IB curriculum" cluster on the canvas), `2-practice-after-map-reads.png`, `3-map-reads-expanded.png`.

## The curriculum seed

`--seed curriculum` copies the golden seed, then runs `scripts/seed-curriculum.mjs` on the scratch copy:

- `graph/sources.json` gains the `src_curriculum` source ("IB curriculum").
- `graph/nodes.jsonl` gains 9 curriculum create lines, as the content server would deliver them, then 3 link lines from the golden teach session (`chat_mv27rrra_feff23b6`), as its merge would append them.

The script exports the propositions, and `drive.mjs` reads its expected names from them. The golden fixtures are never edited.

## Gotchas

- The feature uses up the script. Relaunch before you run it again.
- The golden teach session contributed no propositions in the golden seed, so on a plain golden seed it is not in `list_sessions`. Here it is, with 3.
- Main's code fails this feature: there `list_sessions` shows "IB curriculum (file, 9 propositions)" and the teach session lists nothing.
