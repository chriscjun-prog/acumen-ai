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
| `IdeaId`, `PracticeRecordEntry`, `Recap` | `src/practice-record.ts` | `practice-record.json`, written only by the Recap tool |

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

## The bank tools

With a bank loaded, the Practitioner gets two tools and an instruction block
(`src/bank-tools.ts`):

- `bank_questions` draws up to three questions with their model answers, rubrics and
  common wrong answers: Ideas the Practice Record says are due come first, then new
  questions from the session's Topic (every Topic in Free for all) at the level asked.
  It skips questions whose every Idea is in the record and not due yet. No question or
  due Idea from an earlier draw in the session comes back (`src/draw.ts`).
- `check_numeric` grades a numeric question in code (`src/numeric.ts`). For each value
  the Practitioner passes a quote of the learner's final answer from their latest
  message and a sign: which way the number goes against the value's label, as the bank
  signs it (for Annual cash burn = 5, a company that generates cash is negative). Code
  checks that the quote is there word for word and holds one number. It then reads the
  number's unit and scale and grades it with the Practitioner's sign within tolerance:
  right, wrong, or unclear with the reason. The Practitioner reads which number is the
  answer and which way it goes. Code reads no direction or sign from the learner's
  text, so a typed minus or plus is just part of the quote. Each value gets one grade
  per learner answer: the check's details record the answer's message id, and a second
  check of a graded value on that answer is refused, in the same turn or after a
  restart. A question with a value labelled "per guide", which the bank kept from the
  guide while disputing it, and val-0265, whose key assumes one timing of its cash
  flow, are left to the rubric.

Time a draw on the whole bank with a heavy Practice Record. It exits 1 when a call
takes longer than 50 ms:

```sh
LH_CONTENT_DIR="/path/to/content" npx tsx scripts/bench-bank-draw.ts
```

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

A Practice session left without End session still gets a Recap (`src/auto-recap.ts`).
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
