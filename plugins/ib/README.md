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
| `IdeaId`, `PracticeRecordEntry` | `src/practice-record.ts` | types only; the Recap tool will write them |

`BankItem` is a union on `kind`. A numeric item always has `numeric` answers, a
conceptual item never does, and a walkthrough item may.

## Question Bank

The bank is never bundled or copied into this repository. In development, set
`LH_CONTENT_DIR` to the content checkout (the folder that holds `bank/`). Without it
the plugin starts with an empty bank and logs one line. Invalid items are skipped, and
each one is logged with its file, line and ID.

Writable records (from R1 on) live under `<learning data>/core-plugin-data/ib/`.
