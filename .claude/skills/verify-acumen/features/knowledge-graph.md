# Knowledge graph on Home

Home no longer draws the proposition canvas (D5): its nodes are Ideas, which students never see, and the knowledge graph has its own page, covered by [graph-page](./graph-page.md). Home keeps the Chains table, which lists sources with chain and node counts and a search box, and Ctrl/Cmd+G returns Home from a session.

## Sub-features

- `home-no-canvas` shows Home with no canvas and no proposition count, and no notes-import control. The graph API still returns the seeded nodes.
- `graph-chains` opens the Chains table with counts.
- `graph-chains-search` narrows sources by text.
- `graph-shortcut` returns Home from a session with Mod+G.

## How to get to it (user POV)

- Open `/`, click `Chains`, or press `Ctrl+G` from anywhere.

## Driving it with scripts/drive.mjs

Preconditions: **golden seed**. An empty seed shows "Knowledge graph — Start a session to begin learning" instead.

- **Home.** `node .claude/skills/verify-acumen/scripts/drive.mjs graph --port 3010`. Home has no `canvas` and no `knowledge-summary`, and `GET /api/graph` returns more than 100 nodes (`1-home-no-canvas.png`). The golden seed has no Question Bank, so Home shows no knowledge graph link.
- **Chains.** Click `open-chain-table`; header matches `204 chains · 278 nodes` and lists `learn database` (`2-chains-table.png`).
- **Search.** Type `database` in `chain-table-search`; `learning libertarianism` disappears (`3-chains-search.png`). Close with `chain-table-close`.
- **Shortcut.** Open a session, press `Ctrl+G`; `location.pathname` is `/` (`4-back-home.png`).

## Gotchas

- The API node count (371) differs from the Chains header (278); assert each against its own source.
- Counts come from the golden fixtures. A fixture change updates the numbers in this file and in `drive.mjs`.
- Notes import (`Extract files…`, `POST /api/graph/import`) was removed. The `graph` feature asserts the control is absent and the route returns 404. Imported notes already in the golden seed still render.
