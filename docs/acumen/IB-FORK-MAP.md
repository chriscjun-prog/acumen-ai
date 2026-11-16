# LearnHarness → IB technical prep: plugin vs core map

Source: `amosblomqvist/learnharness` v0.6.1 (AGPL-3.0), the upstream of this repository.
I read `docs/architecture.md`, `docs/plugin-architecture.md`, `docs/plugin-authoring.md` (capability map), and `src/agent/prompts/README.md`, and listed the source tree. I did not run the app.

## How the app is built (what matters for a fork)

- **Runtime:** a Next.js server owns the agent runs, and Electron wraps it as a desktop app. All state is JSON/JSONL files under `LH_DATA_DIR`. There is no database, no multi-user auth, and it assumes **one server process per data profile**.
- **Agents:** three phases share one conversation.
  - Prober (`probe`/`recall`) finds the learner's gaps.
  - Teacher (`quiz`/`explain`/`plan_init`) teaches along a Mermaid DAG plan.
  - Practitioner (`problem`/`conclude`) runs practice.
- **Prompts:** Markdown fragments in `src/agent/prompts/{prober,teacher,practice,shared}/`, plus `src/agent/system-prompt.md`. Users can override each fragment from Settings.
- **Knowledge graph:** an extractor pulls propositions and reasoning chains out of the teacher's text or imported notes (`POST /api/graph/import`). Only the extraction pipeline and the user's own deletions write to the graph. **Plugins cannot write to it.**
- **Plugins:** trusted local code, API v1, not sandboxed. A plugin can:
  - add instructions and tools to the existing agents
  - add custom question types (with grading) and practice problem types (with processing)
  - add its own views, settings, and surfaces
  - read saved learning records
  - call models, run managed agents, and run background workers
- **What plugins cannot do:** replace the builtin prompts or tools, write to the graph, or change providers, billing, or storage.
- **Bundled "core" plugins:** chosen in `core-plugins.json` (Flashcards, Coding Questions, Drawing Pad, Rich Code Blocks). These are the template for shipping your own IB plugins as built-in features.

## The map

### A. Doable entirely as plugins (stays mergeable with upstream)

| Feature | Plugin API | Closest existing example |
| --- | --- | --- |
| **Numeric finance problems** (EV bridge, accretion/dilution, LBO IRR, 3-statement flow-through) with deterministic grading | `registerProblemType` + `processSubmission`; `registerQuestionType` + `gradeAnswer` | `plugins/coding-questions` (it runs real tests on submission; you would run a finance calculator instead) |
| **Mini spreadsheet / model-builder editor** for answers | `registerProblemRenderer` / `registerQuestionRenderer` (controlled editors) | `coding-questions` editor, `drawing-pad` |
| **IB tutor behavior** (interviewer tone, "walk me through a DCF" style, asking the follow-up questions bankers ask) | `registerInstructions` (appends to each turn) | `examples/plugins/teaching-extension` |
| **Question bank browser** ("Top 400" style, filter by topic and difficulty) | `registerView` + `ctx.ui.mountTree`, actions in the sidebar | `plugins/flashcards` |
| **Mock interview mode** (timed, technical and behavioral, scored report) | `ctx.agents` managed conversation + `registerView` + `ctx.ui.mountStandardComposer` / `mountDictation` | `examples/plugins/managed-agent` |
| **Spaced repetition of IB facts** | Fork the Flashcards plugin's FSRS scheduler | `plugins/flashcards` |
| **Readiness dashboard** (weak topics, practice history) | `ctx.learning.listSessions()` / `graph()` (read-only) + `registerView` | none; new build |
| **Formula / statement rendering** (mini income statements, waterfall tables) | `registerCodeBlock`, `registerToolRenderer` | `plugins/rich-code-blocks` |
| **Background "generate a 10-question set on X"** | `ctx.workers` / `createBackgroundTool` | worker examples in `plugin-authoring.md` |

### B. Content and config (no code changes, shipped as data)

| Item | How |
| --- | --- |
| **IB curriculum** (accounting, EV/equity value, DCF, comps, precedents, M&A, LBO) | Write source notes as Markdown and import them through the graph import pipeline so each install starts with a seeded graph. *Decision needed:* run the import at first launch, or ship pre-built `graph/*.jsonl`. Pre-built is faster and deterministic, but it ties you to the graph format version. |
| **Default IB prompt set** | Edit the source fragments directly in your fork (Section C). User overrides stay available. |
| **Default models** | No model is pinned by default. Leave it unpinned, or pin models in Section D once you manage keys. |

### C. Small core edits (a fork you maintain, with merge friction)

| Change | Where |
| --- | --- |
| Rebrand the name, app ID, and icons | `electron-builder.yml` (`appId`, `productName`, icons in `build/`), `package.json`, and about 41 source files that mention "LearnHarness" |
| Point the updater and releases at your own feed | `electron-builder.yml` `publish:` (currently `amosblomqvist/learnharness`) and `electron/main.cjs` (around line 545, generic feed URL) |
| IB-specific teaching method | Rewrite `src/agent/system-prompt.md`, `prompts/teacher/05-method.md`, `10-planning.md`, `prompts/practice/00-base.md`, `10-doctrine.md`. Prefer appending through plugin instructions (Section A) and editing source only where the general "learn anything" framing conflicts. |
| Make your IB plugins built-in and enabled by default | `core-plugins.json` lists the bundled core plugins. **Core plugins default to disabled**, so turning them on by default is a small host change. |
| Onboarding focused on IB (pick a topic, no free-form "learn anything") | `app/page.tsx`, components for session creation |
| Hide general features that don't fit (demos, arbitrary file reading of the home directory) | Settings toggles where they exist; otherwise tool registry in `src/agent/tools.ts` |

### D. Large core work (what makes it a product, and where you diverge from upstream)

| Gap | Why it's core | Notes |
| --- | --- | --- |
| **Managed keys and billing** | Providers, keys, and pricing live in `src/agent/models.ts`, `src/server/keys.ts`, `src/store/auth.ts`, `src/core/prices.ts`. Plugins get no credentials and can't change transport. | The least invasive path: point every user at **your proxy** as a "custom OpenAI-compatible endpoint" (`docs/custom-providers.md`), and authenticate it with a per-user token from your backend. Metering, Stripe, and rate limits live in the proxy, not the app. |
| **Accounts and login** | No auth layer exists. The Electron credential guards are desktop-only boundaries. | Add a sign-in gate in Electron main that receives the proxy token. Keep the app single-user locally. |
| **Cloud sync / web version** | Storage is synchronous filesystem access with one owner process per profile. Not designed for multi-tenant serving. | Desktop only plus optional file-level backup sync is realistic. A true hosted web version would mean rewriting `src/store/*` against a database and isolating tenants: months of work. **Recommend desktop-first.** |
| **Signed Windows builds** | `electron-builder.yml` intentionally ships Windows unsigned. | Buy a code-signing certificate (EV or Azure Trusted Signing) and configure `win.signtoolOptions`. |
| **Telemetry / product analytics** | None exists. `src/server/observability.ts` is local only. | Needed to measure retention. Must be opt-in and disclosed under the privacy policy. |

## Suggested build order

1. **Fork + rebrand + feed** (Section C, the first two rows). This proves you can build, sign, and ship your own installer.
2. **Finance problem plugin** (Section A, the first row), forked from `coding-questions`. This is the core value: deterministic answers with AI explanations.
3. **IB instructions plugin + curriculum import** (Section A, Section B). The tutor now actually acts like a banker.
4. **Mock interview view** (Section A). This is the feature to demo and sell.
5. **Managed proxy + sign-in** (Section D). This turns it from "bring your own key" into a paid product.
6. Question bank, dashboard, flashcards (Section A), driven by alpha feedback.

Steps 2–4 are plugins, so you can keep pulling upstream fixes. Steps 1 and 5 are the permanent fork points.

## Open decisions (yours)

- **License path:** stay AGPL and monetize content and hosting, or negotiate a commercial license with the author. This decides whether step 5's proxy and your plugins must be open source. Your IB plugins run in the same process and use the host API, so treat them as AGPL unless a lawyer says otherwise.
- **Seed graph:** import at first launch, or ship pre-built.
- **Desktop-only or a web version.**
