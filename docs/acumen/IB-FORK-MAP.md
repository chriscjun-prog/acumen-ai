# LearnHarness → IB technical prep: plugin vs core map

Source: `amosblomqvist/learnharness` v0.6.1 (AGPL-3.0), the upstream of this repository.
I read `docs/architecture.md`, `docs/plugin-architecture.md`, `docs/plugin-authoring.md` (capability map), and `src/agent/prompts/README.md`, and listed the source tree. I did not run the app.

## How the app is built (what matters for a fork)

- **Runtime:** a Next.js server owns the agent runs, and Electron wraps it as a desktop app. All state is JSON/JSONL files under `LH_DATA_DIR`. There is no database, no multi-user auth, and it assumes **one server process per data profile**.
- **Agents:** three phases share one conversation.
  - Prober (`probe`/`recall`) finds the learner's gaps.
  - Teacher (`quiz`/`explain`/`plan_init`) teaches along a Mermaid DAG plan.
  - Practitioner (`problem`/`conclude`) runs practice.
- **Prompts:** Markdown fragments in `src/agent/prompts/{prober,teacher,practice,shared}/`, plus `src/agent/system-prompt.md`. Users can override each fragment from Settings, except in hosted mode (`LH_HOSTED=1`).
- **Knowledge graph:** an extractor pulls propositions and reasoning chains out of the teacher's text or imported notes (upstream `POST /api/graph/import`; Acumen removed the route and runs imports offline with `scripts/import-notes.ts`). Only the extraction pipeline and the user's own deletions write to the graph. **Plugins cannot write to it.**
- **Plugins:** trusted local code, API v1, not sandboxed. A plugin can:
  - add instructions and tools to the existing agents
  - add custom question types (with grading) and practice problem types (with processing)
  - add its own views, settings, and surfaces
  - read saved learning records
  - call models, run managed agents, and run background workers
- **What plugins cannot do:** replace the builtin prompts or tools, write to the graph, or change providers, billing, or storage.
- **Bundled "core" plugins:** chosen in `core-plugins.json` (Drawing Pad, IB technicals, Rich Code Blocks; Acumen removed Flashcards and Coding Questions). These are the template for shipping your own IB plugins as built-in features.

## The map

### A. Doable entirely as plugins (stays mergeable with upstream)

| Feature | Plugin API | Closest existing example |
| --- | --- | --- |
| **Numeric finance problems** (EV bridge, accretion/dilution, LBO IRR, 3-statement flow-through) with deterministic grading | `registerProblemType` + `processSubmission`; `registerQuestionType` + `gradeAnswer` | upstream `plugins/coding-questions` (deleted here 2026-11-24; it runs real tests on submission; you would run a finance calculator instead) |
| **Mini spreadsheet / model-builder editor** for answers | `registerProblemRenderer` / `registerQuestionRenderer` (controlled editors) | upstream `coding-questions` editor, `drawing-pad` |
| **IB tutor behavior** (interviewer tone, "walk me through a DCF" style, asking the follow-up questions bankers ask) | `registerInstructions` (appends to each turn) | `examples/plugins/teaching-extension` |
| **Question Bank in Practice** (the Practitioner draws and grades bank questions) | A tool and instructions targeting `practice` | `examples/plugins/teaching-extension` |
| **Practice Record and returning missed Ideas** (replaces flashcards, decided 2026-11-24) | Plugin storage; tools for `prober` and `practice`; a Recap tool | none; new build. See [ADR 0001](../adr/0001-practice-record-in-plugin-storage.md) |
| **Readiness dashboard** (weak topics, practice history) | `ctx.learning.listSessions()` / `graph()` (read-only) + `registerView` | none; new build |
| **Formula / statement rendering** (mini income statements, waterfall tables) | `registerCodeBlock`, `registerToolRenderer` | `plugins/rich-code-blocks` |
| **Background "generate a 10-question set on X"** | `ctx.workers` / `createBackgroundTool` | worker examples in `plugin-authoring.md` |

### B. Content and config (no code changes, shipped as data)

| Item | How |
| --- | --- |
| **IB curriculum** (accounting, EV/equity value, DCF, comps, precedents, M&A, LBO) | Decided 2026-11-24: write source notes and run them through the import pipeline on our machine to build one pre-built **Curriculum Graph**. The content server delivers it into each student's Knowledge Graph. It never counts as taught. Pre-built ties us to the graph format version. See [ADR 0002](../adr/0002-curriculum-graph-never-counts-as-taught.md). |
| **Default IB prompt set** | Edit the source fragments directly in your fork (Section C). User overrides are off in hosted mode. |
| **Default models** | No model is pinned by default. Leave it unpinned, or pin models in Section D once you manage keys. |

### C. Small core edits (a fork you maintain, with merge friction)

| Change | Where |
| --- | --- |
| Rebrand the name, app ID, and icons | `electron-builder.yml` (`appId`, `productName`, icons in `build/`), `package.json`, and about 41 source files that mention "LearnHarness" |
| IB-specific teaching method | Rewrite `src/agent/system-prompt.md`, `prompts/teacher/05-method.md`, `10-planning.md`, `prompts/practice/00-base.md`, `10-doctrine.md`. Prefer appending through plugin instructions (Section A) and editing source only where the general "learn anything" framing conflicts. |
| Make your IB plugins built-in and enabled by default | `core-plugins.json` lists the bundled core plugins. Core plugins default to disabled; entries marked `"enabledByDefault": true` start enabled, and `ib` is one. The host and the release smoke test both read it there. |
| Onboarding focused on IB (pick a topic, no free-form "learn anything") | `app/page.tsx`, components for session creation |
| Remove features that don't fit or are unsafe on a server (demos, the agent file tools that read the home directory, the Claude Code integration) | Settings toggles where they exist; otherwise tool registry in `src/agent/tools.ts` |
| ~~Study Set upload in the browser~~ | Removed from launch 2026-11-24. Notes import is removed too; there are no student uploads. |

### D. Large core work (what makes it a product, and where you diverge from upstream)

| Gap | Why it's core | Notes |
| --- | --- | --- |
| **Managed keys and billing** | Providers, keys, and pricing live in `src/agent/models.ts`, `src/server/keys.ts`, `src/store/auth.ts`, `src/core/prices.ts`. Plugins get no credentials and can't change transport. | The least invasive path: point every user at **your proxy** as a "custom OpenAI-compatible endpoint" (`docs/custom-providers.md`), and authenticate it with a per-user token from your backend. Metering, Stripe, and rate limits live in the proxy, not the app. |
| **Accounts and login** | No auth layer exists. Browser-only mode blocks cross-site requests and unknown host names but has no login. | A shared front door handles sign-in and routes each student to their own server. Each server stays single-user. |
| **Web hosting** (decided: web app) | Storage is synchronous filesystem access with one owner process per profile. Not designed for multi-tenant serving. | Run one isolated server per student, started on demand. No storage rewrite. A shared multi-tenant version would mean rewriting `src/store/*` against a database: months of work, later only. |
| **Telemetry / product analytics** | None exists. `src/server/observability.ts` is local only. | Needed to measure retention. Must be opt-in and disclosed under the privacy policy. |

## Suggested build order

1. **Fork + rebrand + security cleanup** (Section C). See [ROADMAP.md](ROADMAP.md) for the full web plan.
2. **Finance problem plugin** (Section A, the first row), forked from upstream `coding-questions`. This is the core value: deterministic answers with AI explanations.
3. **IB instructions plugin + curriculum import** (Section A, Section B). The tutor now actually acts like a banker.
4. **Managed proxy + sign-in** (Section D). This turns it from "bring your own key" into a paid product.
5. Question Bank in Practice, the Practice Record, and the dashboard (Section A), driven by alpha feedback.

Steps 2–3 are plugins, so you can keep pulling upstream fixes. Steps 1 and 4 are the permanent fork points.

## Open decisions (yours)

- **License path:** stay AGPL and monetize content and hosting, or negotiate a commercial license with the author. This decides whether step 4's proxy and your plugins must be open source. Your IB plugins run in the same process and use the host API, so treat them as AGPL unless a lawyer says otherwise.
- ~~**Seed graph:** import at first launch, or ship pre-built.~~ Decided 2026-11-24: a pre-built Curriculum Graph delivered per account, filtered out of what the Prober counts as taught.
- ~~Desktop-only or a web version.~~ Decided 2026-11-23: web app.
