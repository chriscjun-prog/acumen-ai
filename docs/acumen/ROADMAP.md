# Acumen AI: web launch roadmap

Decided 2026-11-23: launch as a **web app**, not a desktop app.
Decisions and their reasons are in [DECISIONS.md](DECISIONS.md). Plugin vs. core work is in [IB-FORK-MAP.md](IB-FORK-MAP.md). Terms are defined in [GLOSSARY.md](../../GLOSSARY.md).
Steps inside a phase can run in parallel. Items marked **Open** need a decision.

## Architecture: one server per student

- Each student gets an isolated copy of the app with its own storage. It starts when the student opens the app and stops when they are idle.
- No storage rewrite. LearnHarness keeps one data folder per server process and assumes it is the only writer, which matches one server per student.
- A small shared front door handles sign-in, checkout, and routing each student to their server.
- The AI proxy and the content server are shared services, separate from the per-student servers.
- Rebuild as one shared server with a database (multi-tenant) only after paying users prove the product. That rewrite takes months.

What the code check found (2026-11-23):
- The interface already runs in a plain browser. Every Electron bridge call is optional, and browser-only mode switches on when Electron does not launch the server.
- Browser-only mode blocks cross-site requests and unknown host names, but it has **no login**.
- Notes import used a browser upload (`/api/graph/import`). Removed in step 5.
- Dictation uses Deepgram. The server holds the key and gives the browser a short-lived token.
- The attachment picker needed Electron. Removed in step 5, with the agent file tools (`read`, `ls`, `find`, `grep`) and the Claude Code integration, which worked from the server's home folder.

## Phase 1: Foundations

1. Form a company and open a business bank account.
2. Settle the license: AGPL review with a lawyer, or a commercial license from the upstream author.
3. Rebrand: product name, icons, and the "LearnHarness" text in about 41 files. **Open:** final product name.
4. ~~Adapt CI and turn GitHub Actions back on. Drop the installer release workflow.~~ Done 2026-11-24: Linux-only CI.
5. ~~Security cleanup for a server.~~ Done 2026-11-24 (branch `security-cleanup`):
   - Removed every agent tool that reads server paths (`read`, `ls`, `find`, `grep`, `show_image`, the `pdf` job, the visual job's image path), the file-access setting and the attachment picker; and the Claude Code integration.
   - Community plugins are never loaded; the Coding Questions and Flashcards plugins are deleted.
   - Removed notes import (`/api/graph/import` and its UI). The pipeline still runs offline (`scripts/import-notes.ts`).
   - Hosted mode, `LH_HOSTED=1`: hides and refuses (404) bring-your-own-key (including Deepgram and search keys), subscription sign-in, the custom provider and prompt overrides, and ignores stored overrides. With no model, the student sees "The tutor isn't available right now."
   - Still needed in Phase 4: a server-side way to configure the proxy as the custom provider, since its route is refused in hosted mode (step 18).

## Phase 2: Content

6. Topic outline and Curriculum Graph: the concepts in each Topic, built into one pre-built Curriculum Graph with the import pipeline on our machine. Assign every proposition a permanent ID from the first version. Finalize the Topic list from the question-bank import and fix it in one config file. Topic list and config done 2026-11-24: nine Topics with Basic and Advanced levels, in `content/topics.json`. Status 2026-11-29: the Curriculum Graph is built from the Question Bank (BUILD-PLAN CG1 and CG2), with 54 Subtopics and 340 Ideas, and the Levels are now Easy, Medium and Hard.
7. Question bank: about 200 questions to start (conceptual, numeric, and "walk me through"). Draft with a strong model, then a reviewer with banking experience checks every item. Tag each question with exactly one Topic. Give each question a model answer, a rubric, and the common wrong answers. Store numeric answers as data so code can check them. Tag each question with the Curriculum Graph propositions it tests.
   - 2026-11-24: bank format decided and the guide converted (1,877 items in the private content repo); every item now has a drafted kind, rubric, common wrong answers and numeric answers (the first 45 approved by the owner); all are waiting for banker review, starting with the 493 CHECK items. 2026-11-27: every item has its Curriculum Graph Ideas and a Level (BUILD-PLAN CG1).
7a. Accounting Event library content: list the 40–60 events and their rules for every statement line. A reviewer with banking experience checks each one.
8. Model test: run the cheap candidate models on the bank. Pick the cheapest model that meets the accuracy targets.

## Phase 3: Product features

9. Topic sections: home cards with Learn and Practice (Learn opens the existing goal box, scoped to the Topic; empty is allowed; the Prober offers a Switch to the right Topic for off-topic goals and declines non-IB goals), Free for all, sidebar groups, and the Topic instruction. Each Topic card has a progress line from the Practice Record (needs a small host API for a plugin-supplied card line). Every session has an **End session** button; in Practice it leads to the Recap. Abandoned or idle Practice sessions get an automatic Recap, and the per-student server writes any pending Recap before it stops. Status 2026-11-29: the Topic home and sidebar groups are done. Practice as cards in [BUILD-PLAN.md](BUILD-PLAN.md) replaced the Practice parts and has landed: Done for now, the round summary, the progress line and Mixed review. A2 replaced the idle timer and the stop hook.
10. Recap tool (Solid, Learn next, Careless) with the **Learn these** button. Learn these needs a small core change so Learn sessions can start with attached propositions. Status 2026-11-29: done, then superseded in card sessions by the round summary and Learn this (BUILD-PLAN D3a and D3b). Model-posed Practice keeps it until BUILD-PLAN R1.
10a. Prober and Practitioner read only taught propositions: filter the Curriculum Graph source out of `list_sessions`, `list_propositions`, and Practice's graph reads (a small core change, starting in `src/agent/tools/graph.ts`). See [ADR 0002](../adr/0002-curriculum-graph-never-counts-as-taught.md). Status: done 2026-11-25 (BUILD-PLAN G1).
11. Finance problem plugin with code grading. Status 2026-11-29: superseded. The numeric checker landed as BUILD-PLAN P1b (#20).
12. IB chart renderer. First the **Statement Flow** (one event per reasoning step in Learn, with a check after each): the Accounting Event library, the full statement template with hidden unchanged lines, step-through of multi-event Scenarios, and side-by-side year columns (see [ADR 0003](../adr/0003-statement-flow-uses-a-coded-event-library.md)). Then the EV bridge, DCF, and LBO returns. Status 2026-11-29: the Statement Flow is done (BUILD-PLAN S1 and S2). The other charts are not started.
13. Spoken answers: "walk me through" feedback in Learn and Practice, mainly on correctness, with light notes on structure. Keep it a loose instruction. Dictation works in the answer box and the thinking field; a spoken walkthrough counts as both. Keep the thinking fields and the confidence slider. Dictation sends each Topic's key-term list (drafted from the Question Bank) to Deepgram's keyterm prompting.
14. IB plugin for Practice: the bank tool for the Practitioner (plus the optional Pick ideas step, limited to taught ideas in the Topic), a tool that matches pasted questions to curriculum Ideas, code checks for numeric bank answers, and the Practice Record (written by the Recap, read by the Prober and the Practitioner) with returning missed Ideas. See [ADR 0001](../adr/0001-practice-record-in-plugin-storage.md). Status 2026-11-29: superseded by Practice as cards in [BUILD-PLAN.md](BUILD-PLAN.md), which has landed.
15. ~~Study Set upload.~~ Removed from launch 2026-11-24.

## Phase 4: Backend

16. Front door: sign-in with an established auth provider, and secure browser session cookies. **Open:** auth provider.
17. Per-student hosting: start and stop servers, route each student to their server, persistent storage, backups, and rolling updates. **Open:** hosting provider.
18. AI proxy: holds the provider key, checks the subscription on every request, and enforces the model allowlist, request sizes, usage caps (including a per-user research cap), and rate limits.
19. Speech-to-text: mint Deepgram tokens through our backend for each student. The Deepgram key never goes into a student server.
20. Payments: Stripe Checkout, plans, trial, and verified webhooks.
21. Content server: the question bank is served for each account, and the Curriculum Graph is delivered into each new student's Knowledge Graph.
22. Spending limits and billing alerts on the AI provider, Deepgram, and hosting accounts.

## Phase 5: Ready to ship

23. Website: landing page, pricing, sign-up.
24. Legal pages: terms of service, privacy policy (naming the AI and speech providers), minimum age.
25. Account deletion and data export. The export leaves out the Curriculum Graph and the bank text.
26. Opt-in analytics and error reporting.
27. Browser testing: Chrome, Safari, Firefox, and microphone permissions.

## Phase 6: Testing with real users

28. Alpha with 10–20 students:
    - Measure cost per session (AI, speech, and hosting).
    - Measure server start time after idle.
    - Fix what confuses people.
29. Penetration test: one student must never reach another student's server or data. Also test the proxy, accounts, and the demo sandbox (model-written demo code must not reach the session or cookies).
30. Beta with 50–100 students: test pricing and the trial.

## Phase 7: Launch

31. Launch before recruiting season (summer and early fall).
32. Ongoing: curriculum revisions as numbered changelogs (needs a small core changelog applier and a version stamp per student; see [ADR 0002](../adr/0002-curriculum-graph-never-counts-as-taught.md)), merge upstream security fixes, watch dependency alerts, support, new content, second-wave features.

## Longest lead times

The question bank and its review (step 7), per-student hosting (step 17), and the backend services (steps 16–21). Start content early.
