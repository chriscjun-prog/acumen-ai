# Off-topic goals and Switch

When a student types a goal from another Topic into a Learn session, the Prober calls the IB plugin's `offer_topic_switch` tool on its first turn. The tool renders a card with **Switch to <Topic>** and **Stay in <Topic>**, and the Prober's turn goes on with this Topic's side of the goal. Switch opens `/chat/new?topic=<id>&draft=<id>`, the other Topic's Learn draft with the goal box filled in from this tab's session storage (the goal never rides the URL), and the student sends it. Stay folds the card to "Staying in <Topic>." for this view. Every agent's prompt also names the session's Topic; that line is covered by `tests/topic-instruction.test.ts`, not here, because the scripted model ignores the prompt.

## Sub-features

- `off-topic-offer`: typing "teach me LBO returns" into Accounting's Learn and pressing Enter starts an Accounting session. The script's Prober calls `offer_topic_switch` with `lbo`, and the card reads "This goal fits LBO." with **Switch to LBO** and **Stay in Accounting**. The Prober's text before and after the call both render. The chat file has `"topic": "accounting"` and the saved tool result's details carry Accounting, LBO and the goal.
- `off-topic-stay`: Stay folds the card to "Staying in Accounting." and leaves the session open. After a reload the offer shows again.
- `off-topic-switch`: Switch opens `/chat/new?topic=lbo&draft=<id>` with no goal text in the URL, titled "Learn LBO", with the goal in the box and no session created yet. Enter starts a Learn session with `"topic": "lbo"`, no `kind`, the title "teach me LBO returns", and that goal as its first message. The script's LBO reply renders. The sidebar lists one session under **Accounting** and one under **LBO**.

## How to get to it (user POV)

- Open `/`, click **Learn** on Accounting, type a goal from another Topic, and press Enter. Click **Switch to LBO** on the card.

## Driving it with scripts/drive.mjs

Preconditions: an instance launched with `scripts/launch.sh --port 3010 --script .claude/skills/verify-acumen/scripts/model-scripts/off-topic-switch.json` (golden seed). `all` skips this feature, so run it by name:

```bash
node .claude/skills/verify-acumen/scripts/drive.mjs off-topic-switch --port 3010
```

Screenshots: `1-accounting-offer.png`, `2-stay.png`, `3-lbo-draft.png`, `4-lbo-session.png`, `5-sidebar.png`.

Handles: `data-testid="topic-switch"` (the card), `topic-switch-go` and `topic-switch-stay` (each wraps its host button).

## Gotchas

- The feature uses the script's three steps: the Prober's offer, the Prober's Accounting side (the tool does not end the turn, so the loop calls the model again), and the LBO Prober's reply. Relaunch before you run it again.
- Stay is not saved. A reload shows the offer again, and the drive asserts that.
- The script proves the wiring, not when a real Prober makes the offer. That judgment is unproven until a real-model check.
