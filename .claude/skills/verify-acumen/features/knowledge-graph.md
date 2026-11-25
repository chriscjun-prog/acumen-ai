# Knowledge graph

Home shows the learner's knowledge graph: propositions and reasoning chains grouped by source. The Chains table lists sources with chain and node counts and a search box. Ctrl/Cmd+G returns to the graph from a session.

## Sub-features

- `graph-render` draws the seeded graph on Home, with no notes-import control.
- `graph-chains` opens the Chains table with counts.
- `graph-chains-search` narrows sources by text.
- `graph-shortcut` returns to the graph from a session with Mod+G.

## How to get to it (user POV)

- Open `/`, click `Chains`, or press `Ctrl+G` from anywhere.

## Driving it with scripts/drive.mjs

Preconditions: **golden seed**. An empty seed shows "Knowledge graph — Start a session to begin learning" instead.

- **Render.** `node .claude/skills/verify-acumen/scripts/drive.mjs graph --port 3010`. `GET /api/graph` returns more than 100 nodes and a canvas or svg is mounted (`1-graph-home.png`).
- **Chains.** Click `open-chain-table`; header matches `204 chains · 278 nodes` and lists `learn database` (`2-chains-table.png`).
- **Search.** Type `database` in `chain-table-search`; `learning libertarianism` disappears (`3-chains-search.png`). Close with `chain-table-close`.
- **Shortcut.** Open a session, press `Ctrl+G`; `location.pathname` is `/` (`4-back-on-graph.png`).

## Gotchas

- The API node count (371) differs from the Chains header (278); assert each against its own source.
- Counts come from the golden fixtures. A fixture change updates the numbers in this file and in `drive.mjs`.
- The graph is a canvas; assert through the API and the Chains table, not canvas pixels.
- Notes import (`Extract files…`, `POST /api/graph/import`) was removed. The `graph` feature asserts the control is absent and the route returns 404. Imported notes already in the golden seed still render.
