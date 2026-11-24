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
- GitHub Actions is **disabled** on the repo. The upstream `ci.yml` runs on every push to `main`, and `release.yml` builds installers for every platform on `v*` tags. Upstream tags were not pushed. Enable Actions after adapting `ci.yml`. The installer release workflow is not needed for the web app.
- Keep IB features in plugins where possible, so that upstream fixes merge cleanly.

## License: **Open**

- Upstream is AGPL-3.0. Users of the app, including users of any hosted version, are entitled to its source code. A private repo is allowed, but it does not remove that obligation.
- Treat the IB plugins as AGPL. Proprietary assets are the question bank and curriculum content, the brand, and the hosted proxy service.
- Option: negotiate a commercial license with the upstream author.
- Get a lawyer's review before launch.

## Product scope (decided 2026-11-22)

- **Technicals only:** business intuition, accounting, enterprise value, valuation, DCF, merger model, LBO, restructuring. No behavioral prep, other tracks, or firm-specific questions.
- **Individual students** are the first buyers. No group licenses or admin views. Self-serve sign-up, checkout, and trial come first.
- **Typed and spoken answers** both at launch.
- **Students can upload a question bank** they want to learn. Nothing else can be uploaded.

### Launch features

1. Finance problems with code grading (EV bridge, accretion/dilution, LBO, three-statement flow-through). Code checks the numbers; AI explains.
2. IB chart renderer: the model writes structured data, plugin code computes, validates, and draws (three-statement flow-through, EV bridge, DCF, LBO returns).
3. Our IB question bank and curriculum, served from our server.
4. **Upload your own question bank:**
   - PDF, Word, spreadsheet, or pasted text. The app extracts questions and answers into a study set that uses the same flow (gap-finding, teaching, practice, flashcards).
   - Uploaded questions are graded by AI against the provided answer, not by code.
   - Uploads are private to each student. Never merge them into our bank or share them. Terms of service must say users need the right to upload what they upload.
   - Cap file size and uploads per plan, because extraction uses model calls.
5. Typed and spoken answers. Dictation on every answer box. Spoken "walk me through" answers get feedback on structure, order, missing pieces, and length.
6. Topic sections in place of free-form sessions, with Learn, Practice, and flashcard Review in each topic (see below).
7. Accounts, sign-in, proxy, checkout, and trial.

### Topic sections and study sessions (decided 2026-11-23)

Principle: keep LearnHarness's learning flow unchanged. Topics only organize and scope sessions.

- **Topics:** Business intuition, Accounting, Enterprise value, Valuation, DCF, Merger model, LBO, Restructuring, and Free for all. Defined in one topic list (name, one-line description, scope).
- **Home page:** one card per topic with **Learn**, **Practice**, and **Review (N due)** buttons. Free for all has **Practice** only: technical questions from all topics in random order, like an interview.
- **Sidebar:** past sessions grouped under topic headings. The Learn/Practice filter stays.
- **Each session stores its topic** in an optional field, like the existing practice `kind`. No migration. A session's topic cannot change after it starts.
- **Topic instruction:** a short block tells the tutor the session's topic and to stay within it. If the student asks about another topic, answer briefly and suggest that topic.
- **Learn sessions:** unchanged. The probe runs first, with the goal narrowed to the topic, then teaching. The probe still reads the shared knowledge map, so solid concepts from other topics are not re-tested.
- **Practice sessions:** unchanged, hints included (also in Free for all). Practice still closes with retests of misses.
- **Free response is the default** (decided and changed in code 2026-11-23). The probe and the checks during teaching ask students to answer in their own words, not pick from options, because interviews are open-ended and spoken. The tutor commits to the full correct answer before asking and grades against it. Practice problems were already free response. Multiple choice stays available as the **Quizzing** setting. A saved explicit choice still wins.
- **New: end-of-practice recap.** After the final retests, or when the student says they are done, the tutor writes a short recap:
  - **Solid:** what held up.
  - **Learn next:** misconceptions, wrong-concept errors, and concepts that did not come to mind more than once.
  - **Careless:** mentioned once, no lesson.
  - A **Learn these** button opens a Learn session in the same topic with those concepts attached, so the probe starts at the gaps.
- **One shared knowledge map** across topics, because concepts overlap (EV appears in merger models and LBOs).
- **Later:** an End session button that triggers the recap, a saved mistake log, strength meters, and scheduled retests.

### Flashcards and spaced review (decided 2026-11-23)

Spaced review brings material back just before the student would forget it. At launch it uses the existing Flashcards core plugin (FSRS-6 scheduling).

- **One deck per topic.** Each topic card shows how many cards are due. Review is the third action next to Learn and Practice.
- **Card sources:**
  - Our question bank: short fact questions (formulas, definitions, rules) preloaded into each topic deck from the content server. When writing the bank, mark which questions work as flashcards.
  - Learn sessions: the concepts just taught can become cards.
  - Practice recap: the **Learn next** items become cards.
  - Student uploads: the plugin's "Generate from file" already turns a PDF or text file into a deck. Word files are not supported.
- **Cost:** reviews make no model calls. Only card generation uses the cheap model.
- **Web:** cards and review history live in each student's data folder, so per-student servers need no change.
- **Changes to the plugin** (maintained as our own copy): topic decks, bulk loading of bank cards, a "make cards" step after Learn and Practice, and due counts on the home page.
- **Review the 20-new-cards-per-deck-per-day default.** It may be too slow for students close to an interview.
- **Open:** after a Learn session, are cards made automatically or only with a **Make flashcards** button?
- **Later:**
  - An interview-date cap, so every card is reviewed in the final week before the interview.
  - Concept review through short practice problems instead of cards, which is closer to interview questions. It needs the saved-results store, the same as the mistake log.

### Second wave

Readiness dashboard, interview-date study plan, "show my mistake" view (student answer beside the correct one), question bank browser.

### Keep from LearnHarness

Prober, Teacher with plan, Practitioner, knowledge graph, compaction, flashcards, rich code blocks (base for the chart renderer), dictation, freehand visuals for concept maps only, PDF reading and graph import (limited to question-bank uploads).

### Cut or hide

- Bring-your-own-key, subscription sign-in, Claude Code CLI, and custom providers in the user interface.
- Prompt overrides in Settings.
- Community plugin installation and the Coding Questions plugin (fork its structure, then remove it).
- Agent file tools (`read`, `ls`, `find`, `grep`) and the Claude Code integration. On a server they would read our machine.
- Research and demo background jobs.
- User-facing cost meter (keep it internally).
- Free-form "learn anything" sessions.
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

Prompt caching, shorter IB-specific prompts, earlier compaction, lower thinking effort for drills, non-AI paths (code grading, flashcards, pre-written explanations), and the Batch API for offline work.

## Question-bank evaluation

Use 100–200 bank questions with realistic right, wrong, and partly right student answers. Measure the grading agreement and the explanation error rate of each candidate model. For each task, choose the cheapest model that meets the accuracy target. Use a high accuracy target for explanations.
Write all content ourselves. Do not use copied content from BIWS, WSO, Vault, or M&I.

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
- **The question bank and curriculum stay on our content server.** Each student's server fetches content for that account. Do not bundle content in the source code, where it can be copied out. This affects the seed-graph decision in [IB-FORK-MAP.md](IB-FORK-MAP.md).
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
- Store uploads only on the student's own server, with size and type limits.
- Use Stripe Checkout and verify webhook signatures.
- Collect as little data as possible. Write a privacy policy that discloses model providers. Support account deletion and data export.
- Set a minimum user age.
- Monitor dependency vulnerabilities, and merge upstream security fixes.
- Run a penetration test of student isolation, the proxy, and the account system before launch.

## Build order

See [ROADMAP.md](ROADMAP.md) for the full web launch plan.
