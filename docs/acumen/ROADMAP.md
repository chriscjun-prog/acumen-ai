# Acumen AI: web launch roadmap

Decided 2026-11-23: launch as a **web app**, not a desktop app.
Decisions and their reasons are in [DECISIONS.md](DECISIONS.md). Plugin vs. core work is in [IB-FORK-MAP.md](IB-FORK-MAP.md).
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
- Notes import already uses a browser upload (`/api/graph/import`).
- Dictation uses Deepgram. The server holds the key and gives the browser a short-lived token.
- The attachment picker needs Electron. In a browser it is turned off, because attachments are paths on the user's disk.
- The agent file tools (`read`, `ls`, `find`, `grep`) and the Claude Code integration work from the server's home folder.

## Phase 1: Foundations

1. Form a company and open a business bank account.
2. Settle the license: AGPL review with a lawyer, or a commercial license from the upstream author.
3. Rebrand: product name, icons, and the "LearnHarness" text in about 41 files. **Open:** final product name.
4. Adapt CI and turn GitHub Actions back on. Drop the installer release workflow.
5. Security cleanup for a server:
   - Remove the agent file tools and the Claude Code integration.
   - Remove community plugin installation and the Coding Questions plugin.
   - Hide bring-your-own-key, subscription sign-in, custom providers, and prompt overrides.

## Phase 2: Content

6. Topic outline: the concepts in each topic.
7. Question bank: about 200 questions to start (conceptual, numeric, and "walk me through"). Draft with a strong model, then a reviewer with banking experience checks every item. Mark which questions are short facts that work as flashcards.
8. Model test: run the cheap candidate models on the bank. Pick the cheapest model that meets the accuracy targets.

## Phase 3: Product features

9. Topic sections: home cards with Learn, Practice, and Review (N due) buttons, sidebar groups, topic instruction.
10. End-of-practice recap with the **Learn these** button.
11. Finance problem plugin with code grading.
12. IB chart renderer: three-statement flow-through, EV bridge, DCF, LBO returns.
13. Spoken answers: feedback on structure, order, missing pieces, and length.
14. Flashcards (our copy of the core plugin): one deck per topic, bulk loading of bank cards from the content server, a "make cards" step after Learn sessions and the practice recap, and due counts on the topic cards.
15. Question-bank upload: a real browser upload stored on the student's server, private, with size and count caps. Build on the notes-import upload.

## Phase 4: Backend

16. Front door: sign-in with an established auth provider, and secure browser session cookies. **Open:** auth provider.
17. Per-student hosting: start and stop servers, route each student to their server, persistent storage, backups, and rolling updates. **Open:** hosting provider.
18. AI proxy: holds the provider key, checks the subscription on every request, and enforces the model allowlist, request sizes, usage caps, and rate limits.
19. Speech-to-text: mint Deepgram tokens through our backend for each student. The Deepgram key never goes into a student server.
20. Payments: Stripe Checkout, plans, trial, and verified webhooks.
21. Content server: the question bank is served for each account.
22. Spending limits and billing alerts on the AI provider, Deepgram, and hosting accounts.

## Phase 5: Ready to ship

23. Website: landing page, pricing, sign-up.
24. Legal pages: terms of service (including upload rights), privacy policy (naming the AI and speech providers), minimum age.
25. Account deletion and data export.
26. Opt-in analytics and error reporting.
27. Browser testing: Chrome, Safari, Firefox, and microphone permissions.

## Phase 6: Testing with real users

28. Alpha with 10–20 students:
    - Measure cost per session (AI, speech, and hosting).
    - Measure server start time after idle.
    - Fix what confuses people.
29. Penetration test: one student must never reach another student's server or data. Also test the proxy and accounts.
30. Beta with 50–100 students: test pricing and the trial.

## Phase 7: Launch

31. Launch before recruiting season (summer and early fall).
32. Ongoing: merge upstream security fixes, watch dependency alerts, support, new content, second-wave features.

## Longest lead times

The question bank and its review (step 7), per-student hosting (step 17), and the backend services (steps 16–21). Start content early.
