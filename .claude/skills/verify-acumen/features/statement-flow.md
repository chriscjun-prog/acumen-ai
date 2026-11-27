# Statement Flow on the scripted model

The Statement Flow is the IB charts core plugin's `statement-flow` code block: the tutor writes a Scenario as JSON, and plugin code computes and draws every line (ADR 0003). The checked-in script is `scripts/model-scripts/statement-flow.json`. It has five steps: the prober's `probe_done` and its closing line, then three teacher replies. The first two each open a Statement Flow and end on a check question, and the third wraps up.

## Sub-features

- `flow-plugin`: `GET /api/plugins` lists `ib-charts` as a core plugin, enabled and active on a fresh data dir, and **Settings → Core plugins** shows the **IB charts** row as Enabled.
- `flow-step-one`: **Learn** on the Accounting Topic card opens the goal box, and a typed goal opens a new session. After the probe hands off, the teacher's reply shows one Statement Flow on **Step 1 of 1** (**Debt issued: 100 in year 1**). Only the lines the event changed show, and each section closes on its subtotal: Pre-tax income and Net income; Cash from operations, investing and financing; Total assets, Total liabilities and Total equity. No other total shows. The changed cells are marked, the balance line says the balance sheet balances, and there are no step buttons. The check question follows the block.
- `flow-step-two`: an answer typed in the composer brings the next reply, which repeats the Scenario so far plus one new event and opens on **Step 2 of 2** (**Capex: 100 in year 1**). Unchanged lines such as Debt are hidden, and Total assets and Cash from financing show unmarked because capex did not move them. The first block still shows its one event.
- `flow-stepping`: **Previous** steps back to **Step 1 of 2** without showing capex lines, **Next** returns to step 2, and **Show all lines** shows all 30 lines, unchanged ones unmarked. Operating income, Net change in cash and Total liabilities and equity never show.
- `flow-record`: a second answer brings the wrap-up. `GET /api/chats/:id` serves the scripted model and the chat file saves none. The file holds two teacher texts with `statement-flow` fences, both after the `probe_done` result, with one and then two events.

## How to get to it (user POV)

- Launch with `--script`, open `/`, click **Learn** on the Accounting Topic card, type a goal and press Enter. Answer each check in the session composer. Use the buttons at the top right of the second Statement Flow.

## Driving it with scripts/drive.mjs

Preconditions: an instance launched with `scripts/launch.sh --port 3060 --script .claude/skills/verify-acumen/scripts/model-scripts/statement-flow.json` (golden or empty seed). `all` skips this feature, so run it by name:

```bash
node .claude/skills/verify-acumen/scripts/drive.mjs statement-flow --port 3060
```

Screenshots: `1-core-plugins-ib-charts.png`, `2-step-1-of-1.png`, `3-step-2-of-2.png`, `4-step-1-of-2.png`, `5-show-all-lines.png`, `6-wrap-up.png`.

## Gotchas

- The feature uses up the script. Relaunch before you run it again.
- The scripted model ignores the plugin's instructions to the teacher, so this proves the renderer and the step rhythm the script follows, not that a real model follows them.
- A block that fails to parse falls back to its raw JSON under a red `Plugin code block (statement-flow)` line. The feature fails if one appears.
