# Learn these

The Recap's Learn next section has a **Learn these** button. It opens the Learn draft in the session's Topic with the Learn next Ideas: each proposition rides the URL as `attach=<id>` and is attached to the session, and a written label, which has no proposition, goes into the goal box (from this tab's session storage, like Switch). The student sends the draft. The new Learn session's first message is a graph-context marker listing the attached propositions for the Prober, then the goal. In Free for all, Learn next is grouped by Topic with one button each. The Prober's graph tools still list only taught propositions, so attaching an untaught one does not widen them. That the marker reaches the Prober's model call is covered by `tests/learn-these.test.ts`, because the scripted model ignores its context.

## Sub-features

- `learn-these-topic`: Practice on Accounting, then **End session**. The scripted `write_recap` puts two curriculum propositions (one untaught, one taught) and a written label under Learn next. The section has one **Learn these** (`learn-these-accounting`) and no Topic heading.
- `learn-these-draft`: the button opens `/chat/new?topic=accounting&attach=n_c0000000a001&attach=n_c0000000b001&draft=<id>`, with no goal text in the URL. The draft reads "Learn Accounting", the goal box holds the label, the chip says "2 nodes selected", and the description says "press Enter to start with the 2 attached ideas". No session exists yet. **+ New session** opens an empty draft with no attachment or goal, and Back restores the Learn these draft.
- `learn-these-session`: Enter starts a Learn session in Accounting titled with the label. Its chat file has no `kind`, `messages[0]` is the graph-context marker with both propositions in order and the Learn wording, and `messages[1]` is the goal. The scripted Prober's `list_sessions` and `list_propositions` list the taught attachment and not the untaught one. The transcript's Graph context card shows both.
- `learn-these-free-for-all`: Free for all Practice, then **End session**. Learn next shows Accounting, Enterprise & equity value and DCF headings in home order, each with its Ideas and its own Learn these. DCF's opens `/chat/new?topic=dcf&attach=n_c0000000a004` with an empty goal and "1 node selected". Enter starts a DCF Learn session titled "DCF" with WACC attached.
- `learn-these-fresh-drafts`: the Free for all Recap's Accounting Learn these is label-only, so it fills the goal with "Accrual timing" and attaches nothing. **+ New session** from it opens an empty draft. Then **+ Practice**, **Pick nodes**, the first selectable source in the Chains table, and **+ New session** again: the Learn draft has no chip, so Practice picks never ride into Learn. Every draft URL is a fresh draft (`NewSession` is keyed on mode, Topic, draft goal and attachments).

## How to get to it (user POV)

- Launch with `--seed curriculum --script .../learn-these.json`, open `/`, click **Practice** on Accounting, then **End session**, then **Learn these** under Learn next, then Enter. Go Home, click **Practice** on Free for all, **End session**, then the DCF group's **Learn these**, then Enter.

## Driving it with scripts/drive.mjs

Preconditions: an instance launched with `scripts/launch.sh --port 3120 --seed curriculum --script .claude/skills/verify-acumen/scripts/model-scripts/learn-these.json`. `all` skips this feature, so run it by name:

```bash
node .claude/skills/verify-acumen/scripts/drive.mjs learn-these --port 3120
```

Screenshots: `1-accounting-recap.png`, `2-accounting-draft.png`, `3-accounting-learn-session.png`, `4-free-for-all-recap.png`, `5-dcf-draft.png`, `6-dcf-learn-session.png`, `7-practice-picks.png`, `8-teaching-after-picks.png`.

Handles: `data-testid="learn-these-<topic id>"` wraps each host button; in Free for all each Topic group is a `.ib-recap-topic` with an `h5` heading.

## Gotchas

- The feature uses the script's nine steps (two Practitioner openers, two `write_recap` wrap-ups, two closing lines, the Prober's map reads and its reply, and the DCF Prober's reply). Relaunch before you run it again.
- The script lists the Recap's Ideas itself, so it proves the wiring and the grouping, not a real Practitioner's sorting or how a real Prober uses the attachment.
