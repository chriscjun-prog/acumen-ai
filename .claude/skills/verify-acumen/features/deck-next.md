# The deck's next card

The IB plugin's `deck-next` call returns the next card for a Practice session in a scope, and why it is there ([ADR 0004](../../../../docs/adr/0004-practice-record-stores-card-answers.md), BUILD-PLAN D1). The card screen (D2) will call it. The order is: Ideas due back, cards skipped in an earlier session, Ideas just taught in Learn, the weakest Ideas, unseen cards, then any card. A due Idea gets a different question than the one missed when one exists.

## The deck seed

`launch.sh --seed deck` copies the golden seed, then runs `scripts/seed-deck.mjs` on the instance:

- `content/` in the instance holds a synthetic four-Idea curriculum and five synthetic Accounting cards tagged with its Ideas (never real bank text), and `LH_CONTENT_DIR` points there. The graph already holds the four Ideas, delivered under `src_curriculum`, so server start adds none. The file lists the four served cards in reverse order, so deck order alone would serve them wrong, and puts the missed `acc-9001` before its other question `acc-9005`.
- `data/core-plugin-data/ib/practice-record.jsonl` holds two rows from yesterday in `chat_deck_earlier`: `acc-9001` missed on the tax shield Idea, and `acc-9002` skipped.
- `acc-9003` carries Working capital, which the golden teach session taught (a link line written by `seed-curriculum.mjs`), and no row. `acc-9005` is a second question on the tax shield Idea. `acc-9004` is unseen.

## Sub-features

`deck-next` calls `POST /api/plugins/ib/call` from the page, four times for session `chat_deck_live` in the Accounting deck:

1. `acc-9005`, due: the tax shield Idea missed yesterday on `acc-9001`, served on the other question.
2. `acc-9002`, skipped yesterday in an earlier session.
3. `acc-9003`, taught in Learn and never practiced.
4. `acc-9004`, unseen.

After each call the drive appends that card's row, right today, to the record. Then an unknown Topic is refused with 400 and `scope.topic: unknown topic`, and the record holds six lines.

## How to get to it (user POV)

- The student sees nothing yet. D2's card screen will make this call.

## Driving it with scripts/drive.mjs

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3170 --seed deck
node .claude/skills/verify-acumen/scripts/drive.mjs deck-next --port 3170
```

Screenshot: `1-deck-next-responses.png`, the five responses as JSON. `result.json` holds each response and the record's lines.

## Gotchas

- No answer writer exists until D2, so the drive writes each row itself, in the record's line format. The feature proves the order the call reads from the rows, not the grading tool.
- The feature writes rows, so relaunch before you run it again.
- The dates are local days relative to the launch. Run it on the day you launch.
