# Acumen AI: decisions and working assumptions

Planning notes for turning LearnHarness into an IB technical-interview prep product.
These items are working assumptions. Some are still open; they are marked **Open**.
Prices were checked on 2026-11-16 and change often. Recheck them before you rely on them.

See [IB-FORK-MAP.md](IB-FORK-MAP.md) for which features are plugins and which need core changes, and [ROADMAP.md](ROADMAP.md) for the launch steps.

## Platform: web app (decided 2026-11-23)

- Launch as a web app. No installer, code signing, or update feed.
- One isolated server per student, started on demand and stopped when idle. No storage rewrite.
- A shared front door handles sign-in, checkout, and routing. The AI proxy and content server are shared services.
- Rebuild as a shared multi-tenant server only after paying users prove the product.
- **Open:** hosting provider and auth provider.

## Repository

- Private repo `chriscjun-prog/acumen-ai`, imported from `amosblomqvist/learnharness` (`upstream` remote, push disabled).
- GitHub Actions is **on** (2026-11-24). `ci.yml` runs on Linux only: typecheck, tests, lint, then the server build and smoke test. The macOS and Windows build checks, the installer release workflow (`release.yml`), and the upstream website notifier were removed, because the web app runs only on Linux servers.
- Keep IB features in plugins where possible, so that upstream fixes merge cleanly.

## License: **Open**

- Upstream is AGPL-3.0. Users of the app, including users of any hosted version, are entitled to its source code. A private repo is allowed, but it does not remove that obligation.
- Treat the IB plugins as AGPL. Proprietary assets are the question bank and curriculum content, the brand, and the hosted proxy service.
- Option: negotiate a commercial license with the upstream author.
- Get a lawyer's review before launch.

## Product scope (decided 2026-11-22)

- **Technicals, plus market knowledge and technology banking** (Topic list revised 2026-11-24, see Topics below): accounting, enterprise and equity value, valuation, DCF, merger model, LBO, restructuring and distressed, market knowledge, technology banking. No behavioral prep or brain teasers. Business intuition was dropped as a Topic.
- **Individual students** are the first buyers. No group licenses or admin views. Self-serve sign-up, checkout, and trial come first.
- **Typed and spoken answers** both at launch.
- **No uploads at launch** (decided 2026-11-24). Students study our Question Bank. They can still paste a single question into a Practice session.

### Launch features

1. Finance problems with code grading (EV bridge, accretion/dilution, LBO, three-statement flow-through). Code checks the numbers; AI explains.
2. IB chart renderer: the model writes structured data, plugin code computes, validates, and draws (three-statement flow-through, EV bridge, DCF, LBO returns).
   - **Statement Flow** (decided 2026-11-24), the three-statement part, built first:
     - In sessions only. The tutor opens it (`registerCodeBlock`). There is no standalone tool on the home page.
     - A Scenario is an ordered list of Accounting Events. The student steps through one event at a time, watching it flow income statement → cash flow statement → balance sheet, with changed lines highlighted and the balance sheet visibly balancing.
     - Multi-year Scenarios show side-by-side year columns.
     - Accounting comes from a code-defined **Accounting Event library** (about 40–60 events, reviewed by a banker). The tutor picks only events, amounts, and assumptions, and code computes every line. Unknown events are refused. See [ADR 0003](../adr/0003-statement-flow-uses-a-coded-event-library.md).
     - The full template covers every line an event can touch. Each step shows the changed lines plus Net income, Net change in cash, Total assets, and Total liabilities and equity. A **Show all lines** toggle reveals the rest.
     - In Learn, the Teacher uses it to explain. In Practice, the Practitioner shows it only after the student answers, as the reveal.
3. Our IB question bank and curriculum, served from our server.
4. ~~Upload your own question bank (Study Sets).~~ Removed from launch 2026-11-24, to keep the product focused on our Question Bank. Revisit after the alpha if students ask for it.
5. Typed and spoken answers. Dictation on every answer box. Spoken "walk me through" answers, in Learn and Practice, get feedback that is mainly about correctness, with brief notes on structure or missing pieces when they help. Keep this a loose instruction, not a scoring scheme.
6. Topic sections in place of free-form sessions, with Learn and Practice in each topic (see below).
7. Accounts, sign-in, proxy, checkout, and trial.

### Topics, Learn, and Practice (decided 2026-11-24)

Principle: keep LearnHarness's learning flow and agents. Topics only organize and scope sessions. Terms are defined in [GLOSSARY.md](../../GLOSSARY.md).

- **Topics** (final list decided 2026-11-24, from the question-bank import): Accounting, Enterprise & equity value, Valuation, DCF, Merger model, LBO, Restructuring & distressed, Market knowledge, Technology banking. Each bank question has exactly one Topic tag. The app never regroups Topics while it runs.
  - **Config file:** `content/topics.json` in this repo, outside any plugin, so the core home page and the IB plugin read the same file. It holds `version`, `levels` and `topics` (`id`, `label`). Array order is home-page order. Topic and level IDs are permanent, because bank items and sessions store them. Topic names are not secret; only the bank goes to the content server.
  - **Levels:** each Topic has a **Basic** and an **Advanced** section, taken from the guide's Basic/Advanced tags. Each bank question has exactly one level. **Open:** how the sections appear on the Topic card and in Learn and Practice.
  - Left out of the Topics: brain teasers (finance and general), industry-group questions other than Technology banking, Private capital advisory (4 guide cards) and Strategic defense & shareholder advisory (1 card).
  - Market knowledge and some Technology banking answers depend on current market data or are personal ("a company you admire"). The bank flags these items as stale risks; **Open:** how the Practitioner grades them (for example, reasoning only, or against a dated fact sheet).
- **Home page:** one card per Topic with **Learn** and **Practice**, and a one-line **progress line** (below). **Free for all** offers Practice only.
- **Progress line** (launch, decided 2026-11-24): each Topic card shows one line from the Practice Record, for example "4 Ideas to revisit · last practiced 3 days ago." The home page is core and the Practice Record lives in the IB plugin, so this needs a small host API that lets a plugin supply a line for each Topic card (see ADR 0001). **Open:** exact wording, and what a Topic never practiced shows.
- **Sidebar:** past sessions grouped under Topic headings. The Learn/Practice filter stays.
- **Each session stores its Topic** in an optional field, like the existing practice `kind`. No migration. A session's Topic cannot change after it starts.
- **Topic instruction:** a short block tells the tutor the session's Topic. The Topic limits the session's goal, not the lesson tree: if the goal depends on a prerequisite from another Topic, the tutor teaches it (guard 1 below). If the student asks about another Topic, answer briefly and suggest that Topic.
- **Multiple choice is the default** for the probe and the checks during teaching (reverted in code 2026-11-24, after free response was briefly the default on 2026-11-23). Multiple-choice questions are fast, so the probe can take many small steps when it binary-searches the student's edge. Free recall stays available as the **Quizzing** setting, and a saved explicit choice still wins. Practice problems were always free response and are unchanged.
  - Trade-off to watch in the alpha: multiple choice tests recognizing an answer, which is easier than the recall interviews demand, so students can look more solid in the probe than they are. Practice, which is free response, is where recall gets tested.

#### Learn

- LearnHarness's Learn flow, unchanged: the Prober asks quick multiple-choice questions (with thinking fields and the confidence slider) to find gaps, then the Teacher teaches them along a plan, checking understanding as it goes.
- **Starting a Learn session** (decided 2026-11-24): the Topic card's **Learn** button opens LearnHarness's existing goal box ("What do you want to learn?"), already scoped to the Topic. Leaving it empty starts a general session on the Topic. Typing a goal or pasting a confusing question makes that the session's goal, and the probe works out what it depends on.
- **Off-topic goals** (decided 2026-11-24): the Prober checks the goal on its first turn, as part of making it concrete. No extra model call runs before the session.
  - **Another IB Topic** (for example, "how do LBO returns work?" typed into Accounting): the Prober offers **Switch to LBO** or **Stay in Accounting**. Switch opens a new Learn session in that Topic with the same goal filled in, because a session's Topic cannot change once it starts. Stay teaches the Accounting side of the question.
  - **Mixed Topics** (for example, "how does depreciation affect an LBO?"): no prompt. Stay in the Topic and teach that part, using other Topics' prerequisites as the lesson tree needs (guard 1).
  - **Not IB technicals** (for example, "teach me Spanish"): decline briefly, say Acumen covers IB technical interviews, and point to the Topics.
- The probe's goal is narrowed to the Topic. It still reads the shared Knowledge Graph (`list_sessions`, `list_propositions`), but those tools list only **taught** propositions: ones that one of the student's own sessions contributed to. The Curriculum Graph never counts as taught. See [ADR 0002](../adr/0002-curriculum-graph-never-counts-as-taught.md).
- **Skip what you already know:** the Prober also reads the Practice Record. An Idea that was solid in Practice and not missed since gets one quick check question instead of a full re-probe. A missed check makes it a gap again.

#### Practice

- Practice is the LearnHarness Practitioner, scoped to the Topic. It keeps hints, follow-ups, and retests. There is no card list or question list to browse.
- **Pick ideas** (decided 2026-11-24): Practice starts right away by default, with the Practitioner choosing targets (due Ideas first). An optional **Pick ideas** step keeps LearnHarness's chain picker, showing only taught ideas from that Topic, so a student can narrow Practice to specific reasoning chains.
- **Problems come from our Question Bank and from the student's Knowledge Graph.** The IB plugin adds a tool to the Practitioner, something like `bank_questions(topic, ideas)`, that returns a few bank questions with their model answers, rubrics, and common wrong answers. The Practitioner builds problems from them and grades against the rubric. The whole bank is never put in the prompt.
- **Practice before Learn is allowed.** If the student has not learned the Topic yet, bank questions are the material. They run through the doctrine's outside-problem path, and misses go to the Recap and **Learn these** (guard 4 below).
- **Pasted questions:** the student can paste a question from anywhere into a Practice session. The AI grades it, and it is never saved to any bank.
  - **Linked to curriculum Ideas** (decided 2026-11-24): the Practitioner matches the pasted question to the Curriculum Graph propositions it tests, through a plugin tool. The bank tool then supplies bank questions on those Ideas for follow-ups, retests, and later returns. The Ideas are recorded in the Practice Record under their own Topics, so they count in the Topic progress lines.
  - If nothing in the curriculum matches, the Idea falls back to a short written label, and the Practitioner writes its own retests.
  - **Open:** how the matching works (for example, a lexical search over curriculum propositions, then the model picks).
- **Numeric answers are checked by code** in every Practice session, not only in the finance problem types. Numeric bank questions store their answers as data. The AI explains misses.
- **Free for all:** Practice across all Topics, mixed like an interview. It draws from our Question Bank across every Topic. Its Recap groups Learn next items by Topic, with one **Learn these** button per Topic.

#### Curriculum Graph (decided 2026-11-24)

- Students mostly learn the same material, so every Knowledge Graph starts from one pre-built **Curriculum Graph**. We build it once, offline, with the import pipeline.
- It is never bundled in the source code. The content server delivers it per account.
- **Taught** is separate from "in the graph." A proposition is taught only when one of the student's own sessions is in its provenance. The Prober's tools filter on this, so it never assumes the student learned something they didn't.
- The graph view shows only taught propositions at launch. A grayed-out "whole curriculum" progress view belongs to the readiness dashboard (second wave).
- **Curriculum updates** (decided 2026-11-24): every curriculum proposition has a permanent ID that is never reused. Revisions ship as numbered changelogs (added, reworded, retired, split or merged). Each student's server applies them in order at startup, with plain code and no model calls, so taught marks survive. A change in meaning gets a new ID; a rewording keeps its ID. Batch revisions, for example once a season.
- See [ADR 0002](../adr/0002-curriculum-graph-never-counts-as-taught.md).

#### Recap and Learn these

- After the final retests, or when the student says they are done, the Practitioner calls a plugin tool, something like `write_recap`. The tool shows the Recap:
  - **Solid:** what held up.
  - **Learn next:** structural misses (misconceptions), discrimination errors (the wrong idea won), and cue misses (nothing came to mind) that happened more than once.
  - **Careless:** a slip made once, with no lesson.
  - Execution slips (right idea, run wrong) and single cue misses are not listed for Learn. They go into the Practice Record and come back in later Practice.
  - **Solid** is never inflated: only what the session actually demonstrated.
- The Recap tool is the only writer of the Practice Record, so the record is always structured.
- A **Learn these** button opens a Learn session in the same Topic with the Learn next Ideas attached, so the probe starts at the gaps. This needs a small core change: today only Practice sessions can start with attached propositions (`graphContext` in `components/new-session.tsx`).

#### Practice Record and returning Ideas

- The **Practice Record** is each student's history of how each Idea went in Practice: solid, missed, or careless, with Topic and date. It lives in the IB plugin's own storage, not in the core store. See [ADR 0001](../adr/0001-practice-record-in-plugin-storage.md).
- **An Idea** is the Knowledge Graph proposition when one matches. Question Bank questions are tagged with their curriculum propositions, so they always match. Pasted questions are matched to curriculum propositions too. Only when nothing matches is the Idea a short written label.
- **Missed Ideas come back** in the next Practice session for that Topic, or in Free for all, once at least a day has passed. Each comes back as a new question on the same Idea, not the same wording. Each time it holds up, the next return is further away (1, 3, 7, then 21 days) until it is solid twice in a row.
- **Cost:** the Practice Record and the scheduling make no model calls.
- **Web:** the record lives in each student's data folder, so per-student servers need no change.

#### Thinking fields and confidence (decided 2026-11-24)

- Keep LearnHarness's **thinking fields** (raw, unfiltered reasoning on nearly every answer, plus "thinking while reading" in teaching) and the **confidence slider**. They are the agents' main evidence: the probe brackets from them and the Practitioner diagnoses hints from the thinking, not the final answer.
- The thinking field stays optional, and the interface encourages using it.
- Dictation works in both the answer box and the thinking field. A spoken "walk me through" answer counts as both answer and thinking, so the student never explains twice.
- **Key terms for dictation** (decided 2026-11-24): each Topic has a short list of finance terms (for example D&A, PP&E, WACC, NOPAT, IRR, MOIC), and dictation sends it to Deepgram Nova-3's keyterm prompting, which accepts up to about 100 terms per request. Free for all sends a combined list. Keep each list focused, since long lists may raise errors. Draft the lists from the Question Bank. No speech-to-text service specialized for finance technicals was found, so this is the accuracy lever. Check term accuracy in the alpha.

#### Research and demos (decided 2026-11-24)

- **Research only off the bank.** When the Question Bank and Curriculum Graph cover a question, they are the source of truth. For material they don't cover (pasted questions, off-bank goals), the Teacher or Practitioner may run LearnHarness's research sub-agent to fact-check. The proxy caps research per user.
- **The demo builder stays.** The Teacher can build interactive demos (for example, dragging WACC and watching a DCF value move), as in LearnHarness.
  - Demos are illustrations. Their numbers are model-written, not code-verified, so they are never used for grading, and three-statement flows always use the Statement Flow (ADR 0003), not a demo.
  - Security: demo code is model-written and runs in the student's browser, so it must run in an isolated, cross-origin sandbox with no access to the session, cookies, or the app. LearnHarness also checks demos with a server-side browser helper; that must be confined on the per-student server, and its cost counted.

#### Guards that keep LearnHarness's method (decided 2026-11-24)

Checked against `docs/teaching-methodology.md`, the probe doctrine, and the practice doctrine. Each guard stops an Acumen change from quietly breaking a doctrine rule.

1. **A Topic limits the goal, not the lesson tree.** The theory says never build on anything not yet held (§5–6). If DCF needs accounting the student doesn't hold, the Teacher teaches it, even though it's another Topic.
2. **The Practice Record picks targets, never what counts as demonstrated.** It decides which Ideas come up (due misses, least-recently-active first). Within a session, every Idea still starts undemonstrated, as the practice doctrine requires ("what the session has not shown, assume undemonstrated").
3. **Bank questions are starting points, not scripts.** The bank supplies the target, model answer, and common wrong answers. The Practitioner may use a bank question's wording once. Retests and returning Ideas always get a fresh surface ("never re-ask in the same surface"). A problem never announces its target, and the Practitioner still solves and shortcut-checks every problem before posing it, even with a bank model answer.
4. **Practice before Learn uses the outside-problem path.** Untaught bank material is handled the way the doctrine handles a problem from outside: solve it, map the propositions it needs, then hints, verdict, and retest. Misconceptions get only surgical nudges, never a re-teach, and go to **Learn these**. The Practitioner never teaches a Topic because the graph is empty.
5. **The Recap follows the doctrine's miss types, and the Statement Flow keeps the step rhythm.** The Recap routes each miss type as listed above, and Solid is never inflated. In Learn, the Statement Flow shows one Accounting Event per reasoning step, with a check after each, never a whole Scenario followed by one check (§10.3).
6. **The Practitioner also sees only taught propositions.** The Curriculum Graph filter applies to Practice's graph reads as well as the Prober's. Untaught curriculum propositions enter Practice only through the bank, the pasted-question match, and guard 4.

#### End session (launch, decided 2026-11-24)

- Every Learn and Practice session has an **End session** button. In Practice, it makes the Practitioner run any remaining retests the student agrees to, then write the Recap. In Learn, it ends the session cleanly.
- Why at launch: the Recap tool is the only writer of the Practice Record. A Practice session that ends without a Recap leaves no record, so its misses never come back.
- **Auto-Recap** (decided 2026-11-24): a Practice session that is left or goes idle without End session still gets a Recap, written in the background with no retests. Misses that were never retested are recorded as missed, so they come back in later Practice. The per-student server must write any pending Recap before it stops for idleness. It costs one extra model call per abandoned session.
- **Open:** how long a Practice session must be idle before the auto-Recap runs.

### Second wave

Readiness dashboard, interview-date study plan, and a "show my mistake" view (student answer beside the correct one). The dashboard and mistake view read the Practice Record.

### Keep from LearnHarness

Prober, Teacher with plan, Practitioner, knowledge graph, compaction, rich code blocks (base for the chart renderer), dictation, freehand visuals for concept maps only.

### Cut or hide

Done 2026-11-24 (ROADMAP step 5). Hiding uses hosted mode (`LH_HOSTED=1`): the UI is hidden and the routes refuse with 404, while local development keeps everything. Also cut, as server-path readers: `show_image`, the visual job's image path, the file-access setting and the attachment picker. Kept: the researcher's web-PDF tools, which only fetch from the web. Leftover data from removed features stays on disk and is ignored.

- Bring-your-own-key, subscription sign-in, Claude Code CLI, and custom providers in the user interface.
- Prompt overrides in Settings.
- Community plugin installation and the Coding Questions plugin. Fork its structure from upstream LearnHarness, where it still lives.
- Agent file tools (`read`, `ls`, `find`, `grep`) and the Claude Code integration. On a server they would read our machine.
- User-facing cost meter (keep it internally).
- Free-form "learn anything" sessions.
- Notes import into the Knowledge Graph for students (decided 2026-11-24). We still use the import pipeline offline to build the Curriculum Graph.
- Study Set uploads (decided 2026-11-24). With no uploads, the PDF reading tools (which read paths on the server) are cut too.
- The Flashcards core plugin and spaced-review decks (decided 2026-11-24). Practice and the Practice Record replace them.
- Drawing pad (unless it proves useful for three-statement sketches).

### Open

- None. Dictation uses Deepgram, a paid service: the server holds the key and gives the browser a short-lived token. Add speech-to-text to the cost model.

## Inference

- **Default:** managed inference through our own proxy. The app connects to it as a custom OpenAI-compatible endpoint, and each user authenticates with a per-user token. Bring-your-own-key and subscription sign-in are advanced options only. Check each provider's terms of service before you enable subscription sign-in in a commercial build.
- **Live sessions:** a cheap model. Shortlist: Claude Haiku 5.5, DeepSeek V4.1 Flash, MiniMax M3.1 Flash or Xiaomi MiMo v2.6 Flash. Choose with the question-bank test (below), not by price alone.
- **No mock-interview feature** (decided 2026-11-16). No live traffic needs a Sonnet- or Opus-class model.
- **Content generation:** one-time run with Opus 5.5 or Sonnet 5.5 through the Batch API (about $10–20 for 1,000 questions). Generate an explanation, a grading rubric, the common wrong answers, and follow-up questions for each question. A banker reviews the result.
- **Numeric grading:** deterministic code, not a model.
- **Classification cascade (JEV or similar):** not at launch. Test it on mistake classification after there are real student answers.

### Cost model (modeled, not measured)

| | Per session | Typical user (20 sessions per month) | Heavy user (60 sessions per month) |
|---|---|---|---|
| Cheap tier (Haiku-class) | ~$0.02–0.05 | ~$0.50–1.00 | ~$1.50–3.00 |
| Sonnet 5.5 | ~$0.68 | ~$13.50 | ~$40 |
| Opus 5.5 | ~$1.35 | ~$27 | ~$81 |

Assumptions: about 30 model calls per session, about 1M cached input tokens, 60K new input tokens, and 45K output tokens.
The cache read price decides the ranking. Use long cache TTLs, because learners often pause for more than 5 minutes.
**Next step:** measure 10–20 real sessions with the in-app cost meter and replace these figures.

### Cost levers

Prompt caching, shorter IB-specific prompts, earlier compaction, lower thinking effort for drills, non-AI paths (code grading, Practice Record scheduling, pre-written explanations), and the Batch API for offline work.

## Question-bank evaluation

Use 100–200 bank questions with realistic right, wrong, and partly right student answers. Measure the grading agreement and the explanation error rate of each candidate model. For each task, choose the cheapest model that meets the accuracy target. Use a high accuracy target for explanations.
Do not use copied content from BIWS, WSO, Vault, or M&I. The bank's starting text comes from the IB Vine flashcard export; the owner confirmed on 2026-11-24 that they own or have licensed it for this use. Get that license in writing before launch, alongside the AGPL review.

## Question Bank (decided 2026-11-24)

- **Source:** the IB Vine flashcard export (2,143 cards with Question, Tags and Answer). Each card has exactly one category tag, which maps to one Topic; 1,877 cards fall in the nine Topics, and 266 are left out.
- **Where it lives:** a separate private content repo, `chriscjun-prog/acumen-content` (on GitHub since 2026-11-24; local checkout at `Acumen AI/content`). It is never bundled in this app's source. The content server (ROADMAP step 21) serves it later.
- **Item format:** one JSON object per question, one JSONL file per Topic (`bank/<topic>.jsonl`). Fields: `id` (permanent, Topic prefix plus number, for example `acc-0003`), `topic`, `level` (basic or advanced), `kind` (conceptual, numeric or walkthrough), `question`, `modelAnswer`, `rubric` (points, each required or optional), `commonWrongAnswers` (answer and why), `numeric` (labeled values with unit and tolerance, so code can check them; null for non-numeric items), `ideas` (Curriculum Graph proposition IDs; an empty placeholder until the graph exists), `source` (guide card number, fundamentals flag, firms that reportedly asked it, interview round) and `review` (status draft, approved or needs-fix; the fields a model drafted; reviewer; notes). The content repo's README has the full shape.
- **Conversion:**
  1. A script converts the guide mechanically: question and answer copied as-is, Topic from the category tag, level from Basic/Advanced, source from the interview tags. Rerunning it keeps existing items untouched.
  2. A model pass drafts only the missing fields (kind, rubric, common wrong answers, numeric answers), records them in `review.drafted`, re-derives the numbers, and writes a note when the guide's answer looks wrong (`CHECK`) or depends on current data (`STALE RISK`).
  3. A validator checks the schema, Topics and levels against `content/topics.json`, and unique IDs.
  4. A reviewer with banking experience checks every item before it is approved.
- **First batch** (2026-11-24): 45 items, 5 per Topic, drafted in a Claude Code session. Status: the owner looked it over and approved the approach on 2026-11-24; banker review of each item is still needed.
- **Full drafting pass** (2026-11-24): the other 1,832 items were drafted in a Claude Code session rather than through the Batch API (the owner chose this; no API key needed). The same rules and examples were used, and every chunk passed the format checker. All 1,877 items now have drafted fields: 1,299 conceptual, 223 walkthrough, 355 numeric. 493 items have a CHECK note and 106 a STALE RISK note, listed in the content repo's `bank/review-flags.md`. `scripts/draft_batch.py` (Batch API) stays available for future reruns. Banker review of every item is still needed.

## Pricing: **Open**, starting points to test

- Subscription with a recruiting-season pass, not credits as the main model.
  - Monthly: $29
  - Season pass (4 months): $79
  - Full cycle (12 months): $149
- No credits. Without mock interviews, no expensive extra remains to meter. Usage caps per plan handle heavy users.
- No permanent free tier. A trial is still recommended: 3 sessions, no card required, about $0.15 of cost per sign-up. **Open.**
- Later: group licenses for clubs and career centers.
- Set prices against current BIWS, WSO, Wall Street Prep, and M&I pricing.

## Payment enforcement: charge for the account, not the download

Charging per download cannot be enforced. Copies can be shared, license keys get cracked or shared, and under AGPL any user can request the source code, run it, and give it away legally.

- The app does almost nothing without a paid account.
- **AI runs through our proxy only.** The app has no model access of its own. The proxy checks the subscription on every request.
- **The question bank and curriculum stay on our content server.** Each student's server fetches content for that account. Do not bundle content in the source code, where it can be copied out. That includes the Curriculum Graph: the content server delivers it into each student's Knowledge Graph when the account is created. Data export leaves out the Curriculum Graph and the bank text.
- **Limits are enforced on the server:** session caps, device limits to stop account sharing, and cancellations.
- Remaining workaround: someone runs the source code with bring-your-own-key turned on. They get the generic tutor without our content, which is what we sell. Accepted.

## Security: required before launch

1. Put sign-in in front of everything. Browser-only mode has no login; it only blocks cross-site requests and unknown host names.
2. Isolate students: one student must never reach another student's server, storage, or keys.
3. Remove the agent file tools and the Claude Code integration, which work from the server's home folder. Remove the Coding Questions plugin, which runs code without a sandbox, and community plugin installation.
4. Keep the AI provider and Deepgram keys in shared backend services, never in student servers. The proxy accepts only listed models and request sizes, and it enforces usage caps and rate limits for each user.
5. Set spending limits and billing alerts on the AI provider, Deepgram, and hosting accounts.

Also required:
- Use an established auth provider with secure browser session cookies.
- Use Stripe Checkout and verify webhook signatures.
- Collect as little data as possible. Write a privacy policy that discloses model providers. Support account deletion and data export.
- Set a minimum user age.
- Monitor dependency vulnerabilities, and merge upstream security fixes.
- Run a penetration test of student isolation, the proxy, and the account system before launch.

## Build order

See [ROADMAP.md](ROADMAP.md) for the full web launch plan.
