# IB technicals

Acumen's Core plugin for investment banking technical interviews. It is bundled with
the app and enabled by default; turn it off in **Settings → Core plugins**. Terms are
defined in [GLOSSARY.md](../../GLOSSARY.md).

## Shared types

Every Phase 3 feature builds on these. External data is parsed once, here, and code
inside the plugin trusts the result.

| Type | File | Source |
| --- | --- | --- |
| `TopicId`, `LevelId`, `Topics` | `src/topics.ts` | `content/topics.json`, bundled at build time |
| `BankItem`, `Bank`, `BankReject` | `src/bank.ts` | the content repo's `bank/<topic>.jsonl`, read at start |
| `IdeaId`, `AnswerRow`, `RecordStore` | `src/practice-record.ts` | `practice-record.jsonl`, written by `grade_card` and Skip |
| `CardPayload`, `PracticeDeck` | `src/cards.ts` | the bank and the record, each time the host poses a card |

`BankItem` is a union on `kind`. A numeric item always has `numeric` answers, a
conceptual item never does, and a walkthrough item may.

## Off-topic goals

The Prober gets an instruction (`src/off-topic.ts`) for a goal that belongs to another
Topic, spans several, or is not about IB technical interviews. For another Topic it calls
`offer_topic_switch`, whose card (`src/main.ts`) shows **Switch to <Topic>** and
**Stay in <Topic>**. Switch opens that Topic's Learn draft with the goal filled in. The
host names the session's Topic in every agent's prompt, so the instruction refers to it.

## Question Bank

The bank is never bundled or copied into this repository. In development, set
`LH_CONTENT_DIR` to the content checkout (the folder that holds `bank/`). Without it
the plugin starts with an empty bank and logs one line. Invalid items are skipped, and
each one is logged with its file, line and ID.

Check the whole bank, with counts, rejects and load time. It exits 1 on any reject or
when the first load takes longer than 500 ms:

```sh
LH_CONTENT_DIR="/path/to/content" npx tsx scripts/check-bank.ts
```

## Cards

With a bank loaded, Practice is a deck of cards (BUILD-PLAN D2). The plugin registers
the `card` problem type and a practice deck (`src/cards.ts`), and the host poses every
card from code: a new Practice session opens on its first card, and **Next** and
**Skip** pose the one after it, with no model call. The deck scheduler
(`src/deck.ts`) picks each card. Its face shows the Level's label from
`content/topics.json`, a tag that says why it is here ("From the bank · Accounting", "You missed this on Tue",
"You used a hint on Tue", "You skipped this", "Your question" or "Mixed review") and
the deck's progress. The card's pose carries the bank's model answer, rubric, common
wrong answers, numeric answers and Ideas for the tutor; the learner sees only the
question. The face's `learn` (`learnOnCard`) gives **Learn this** the card's Topic and
its Curriculum Graph Ideas, named for the learner by their Subtopics, such as
"Accounting · Working capital". A card with no Curriculum Graph Idea has no Learn this.
On a flipped card the learner can also chat with the Practitioner, under the chat rule
in `CARD_INSTRUCTIONS`.

In a card session the Practitioner grades each answer with `grade_card`
(`src/grade-card.ts`), under the card rules in `CARD_INSTRUCTIONS`. It takes the
verdict, the line, the three hints on a first miss, the misconception, the miss class
and the Ideas the miss was on. Code turns the verdict and the try into the flip
(`FLIPS`), writes the answer's row to the Practice Record, and returns the flip for
the card screen. One row per served card: a first miss is written as missed at once,
and the retry's grade replaces it, keeping the Ideas either try missed. **Skip** writes a skipped row, unless the card
already has one. Those are a card session's only writers: it gets neither
`write_recap` nor the Recap rules, and a Practice session without cards never gets the
card rules (`when` on each instruction block).

On a numeric card, `grade_card` also takes `numeric`: for each value the learner
answered, its label, a quote of their final answer and a sign against the label, as
P1b's `check_numeric` took them (`src/numeric.ts`). Code checks each quote against the
answer and grades it once per answer. A right verdict stands only when code grades
every value right; otherwise the call is refused with code's grades. Cards whose key
follows the guide, and val-0265, are left to the tutor's verdict. `check_numeric` went
with `bank_questions`.

A retry's answer is bound to the side of the card it was written on: the host refuses
an answer with no hints opened once the retry shows its first hint, and one with hints
before it, so a stale tab cannot spend the retry.

**Done for now** shows the round summary (`src/round-summary.ts`), which code writes
from the session's rows with no model call: the Subtopics that improved, and the
Subtopics to revisit, each with **Learn this**, which opens Learn in the Subtopic's
Topic with its Ideas that are coming back attached (`roundSummary` in `src/deck.ts`).
A card session left open gets the same summary when the learner next opens Home or
starts a session, and stays open. The record keeps the last summary per session, as
Subtopic IDs in D1's line format, until the session answers a card after it; Learn
this's Ideas are read from the rows when it shows. A summary is written only when it
has something to show and the last one no longer holds.

A session started from a Level on a Topic card carries `level` next to its `topic`,
and its deck is that Level's cards in the Topic (`sessionScope`). Its progress counts
only them. A session started from **Practice this** on the graph page carries
`subtopics` instead, and its deck is the cards that carry one of their Ideas.

## The knowledge graph page

The plugin's `graph` view (`src/graph-view.ts`, BUILD-PLAN D5) draws the whole
curriculum by Subtopic, grouped by Topic in Home's order, with an edge wherever an Idea
in one Subtopic is a prerequisite of an Idea in another. It reads the `graph-page` call
(`src/graph-page.ts`), which derives each Subtopic's label from the Practice Record and
the Ideas Learn taught (`subtopicLabels`), and its history from the answered cards on
it: "3 right, 1 with a hint, 1 missed · 2 days ago", with the hint count left off at
zero. A Subtopic with no label is gray. Tapping one shows its label, its history,
**Practice this** (`ctx.app.openPractice`) and **Learn this**, which opens the Learn
draft in its Topic with all its Ideas attached and named by the Subtopic. Checking
several offers Practice for all of them. The deck names the view (`graphView`), so
Home links to it while the deck is loaded. Students never see an Idea on the page.

Each Topic card on Home shows the deck's progress through the host's
`registerTopicLines` (`src/progress-line.ts`): "142 / 380 cards · 12 to revisit". The
first number counts the Topic's cards answered at least once, skips not counted; the
second counts its bank and own cards; "to revisit" counts the Ideas on them that are
coming back, and is left off at zero. A Topic with no cards gets no line, and without a
bank the plugin registers none.

The Practice Record is `practice-record.jsonl` in the plugin's data folder, one entry
per line (ADR 0004). The plugin keeps one open store (`openRecord`): after the first
read it parses only the lines appended since, and an append after a torn line starts
a new line.

## Recap and the Practice Record

The Practitioner's `write_recap` tool is the only writer of the Practice Record,
`<learning data>/core-plugin-data/ib/practice-record.json`. It routes each Idea's
misses into Solid, Learn next and Careless, schedules its next return (1, 3, 7, then
21 days; a miss resets to 1; solid twice in a row retires it), and ends the session.
A session's Recap is written once: a second call returns the stored Recap. The
frontend renders the Recap card in the transcript.

Under Learn next, **Learn these** (`src/learn-these.ts`) opens a Learn draft in the
session's Topic with the Learn next Ideas: each proposition is attached to the session,
and a written label, which has no proposition, goes into the goal. Free for all has no
session Topic, so its Learn next is grouped by Topic with one button each.

Practice sessions without cards (a typed Practice draft, Pick ideas) keep `write_recap`
until D4 retires them. A Practice session without cards left without End session still
gets a Recap (`src/auto-recap.ts`).
When the learner opens Home (`home-opened`, which Home posts each time it shows, browser
Back included) or starts a session (`chat-created`), the plugin finds every Practice
session left open: a completed reply (not one that errored or was aborted), not ended,
no turn running, and not the session just started. One at a time, least recently used
first, so the record's order follows the practice, a background call to the model of
the session's last completed reply lists the Ideas in its completed replies with no
retests, and the Recap is written with the ID of the last completed reply it covers
(`writeLeftOpenRecap`). The session
stays open, so a learner who only glanced at Home goes back and keeps working. The next
time they leave it, the Recap is rewritten once if they answered more, and not at all if
they did not. End session writes the final Recap over it and ends the session; only End
session ends a Practice session. A turn that starts in the session cancels a Recap still
being written, and a failed call is tried again on the next Home open or session start.
There is no idle timer and no server stop hook. Learn sessions are never Recapped this
way.
