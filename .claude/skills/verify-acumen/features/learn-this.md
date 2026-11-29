# Chat and Learn this on a flipped card

Once a card flips, the student can chat with the tutor about it, and **Learn this** opens Learn on what the card tests (BUILD-PLAN D3a). A chat message is an ordinary message: the card stays where it was, and only Next or Skip moves on. Learn this opens the Learn draft in the card's Topic with the card's Ideas attached, but the student sees only the card's Subtopic, never an Idea. The Learn session it starts shows **Back to your card**, which reopens the Practice session on the same card, still flipped. A half-typed chat message waits on the card through the round trip.

`launch.sh --seed cards` serves three synthetic Accounting cards on one synthetic Subtopic, "Synthetic cards" (see [practice-cards](./practice-cards.md)). Its curriculum also reaches the Knowledge Graph, so the card's Ideas can be attached. `scripts/model-scripts/learn-this.json` holds two grades (wrong with three hints, then wrong again), the tutor's chat reply, and the Prober's first reply.

## Sub-features

- `front`: the card's front has no chat and no **Learn this**.
- `flipped`: a wrong answer flips to the retry, which shows **Learn this** (`card-learn-this`) and the chat box (`card-chat-input`, `card-chat-send`). A second wrong answer flips to wrong again, with both still there.
- `chat`: a chat message sent with Enter shows on the card with the tutor's scripted reply (`card-chat-line`, with `data-from` learner or tutor). The card is the same card, still wrong again. The chat file holds the message and the reply after the second grade, and no new pose or conclude.
- `learn-this-draft`: a half-typed chat message stays in the box. **Learn this** opens `/chat/new?cardSession=<Practice session>`: "Learn Accounting", a description that names "Accounting · Synthetic cards", no Pick nodes chip, and no Idea name or ID anywhere on the page. No session exists yet.
- `learn-session`: Enter with a typed goal starts a Learn session in Accounting. Its chat file has no `kind`, and `messages[0]` is the graph-context marker with the card's Idea attached and `card: { session, label }`. The header shows **Back to your card** (`back-to-card`). The transcript's context card reads "From your card" and the Subtopic, and opens to no Idea. The scripted Prober's reply shows.
- `back-to-card`: **Back to your card** opens the Practice session on the same card, still wrong again, with its model answer, both chat messages, and the half-typed chat message in the box.
- `only-from-a-card`: the golden Learn session, opened from the sidebar, has no **Back to your card**.

## How to get to it (user POV)

- Launch with `--seed cards --script .../learn-this.json`, open `/`, click **Practice** on Accounting. Answer wrong twice, type a question to the tutor and press Enter, type the start of another and leave it, then click **Learn this**. Type a goal and press Enter. Then click **Back to your card**.

## Driving it with scripts/drive.mjs

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3210 --seed cards --script .claude/skills/verify-acumen/scripts/model-scripts/learn-this.json
node .claude/skills/verify-acumen/scripts/drive.mjs learn-this --port 3210
```

Screenshots: `1-card-front.png`, `2-retry-learn-this-and-chat.png`, `3-wrong-again.png`, `4-chat-reply.png`, `5-learn-this-draft.png`, `6-learn-session.png`, `7-back-to-your-card.png`, `8-golden-learn-session.png`.

## Gotchas

- The feature uses up the script's four steps. Relaunch before you run it again.
- The script writes the grades, the chat reply and the Prober's reply itself, so the feature proves the wiring: the chat leaves the card where it was, the Learn draft and session carry the card's Ideas and its Practice session, and the link back. It does not prove how a real Practitioner chats or how a real Prober uses the attachment. `tests/learn-attached.test.ts` covers the attachment reaching the Prober's first model call.
