# Acumen AI: decisions and working assumptions

Planning notes for turning LearnHarness into an IB technical-interview prep product.
These items are working assumptions. Some are still open; they are marked **Open**.
A line marked *(root's call 2026-11-27/28, owner to confirm)* is a rule the overnight build shipped without the owner. A line marked *(shipped behavior, owner to confirm)* is code that departs from an earlier owner rule. Each one is listed again under [Open](#open), for the owner to confirm or change.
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

1. Finance problems with code grading (EV bridge, accretion/dilution, LBO, three-statement flow-through). Code checks the numbers; AI explains. The model quotes the student's final number and code grades the quote (decided 2026-11-27, see Numeric answers under Practice).
2. IB chart renderer: the model writes structured data, plugin code computes, validates, and draws (three-statement flow-through, EV bridge, DCF, LBO returns).
   - **Statement Flow** (decided 2026-11-24), the three-statement part, built first:
     - In sessions only. The tutor opens it (`registerCodeBlock`). There is no standalone tool on the home page.
     - A Scenario is an ordered list of Accounting Events. The student steps through one event at a time, watching it flow income statement → cash flow statement → balance sheet, with changed lines highlighted and the balance sheet visibly balancing.
     - Multi-year Scenarios show side-by-side year columns.
     - Accounting comes from a code-defined **Accounting Event library** (about 40–60 events, reviewed by a banker). The tutor picks only events, amounts, and assumptions, and code computes every line. Unknown events are refused. See [ADR 0003](../adr/0003-statement-flow-uses-a-coded-event-library.md).
     - The full template covers every line an event can touch. Each step shows the changed lines plus the section totals. A **Show all lines** toggle reveals the rest.
     - **Section totals** (decided 2026-11-27, owner answer 6): a total appears only after its section, never as a running total of the whole statement.
       - Cash flow statement: one total after each of its three sections.
       - Balance sheet: totals under assets, under liabilities and under equity.
       - Income statement: a subtotal at pre-tax income, then net income at the end.
     - In Learn, the Teacher uses it to explain. Model-posed Practice shows it as the reveal, after a problem concludes. A card shows no Statement Flow yet, because the card and its chat are plain text (BUILD-PLAN D2).
3. Our IB question bank and curriculum, served from our server.
4. ~~Upload your own question bank (Study Sets).~~ Removed from launch 2026-11-24, to keep the product focused on our Question Bank. Revisit after the alpha if students ask for it.
5. Typed and spoken answers. Dictation on every answer box. Spoken "walk me through" answers, in Learn and Practice, get feedback that is mainly about correctness, with brief notes on structure or missing pieces when they help. Keep this a loose instruction, not a scoring scheme.
6. Topic sections in place of free-form sessions, with Learn and Practice in each topic (see below).
7. Accounts, sign-in, proxy, checkout, and trial.

### Topics, Learn, and Practice (decided 2026-11-24)

Principle: keep LearnHarness's learning flow and agents. Topics only organize and scope sessions. Terms are defined in [GLOSSARY.md](../../GLOSSARY.md).

- **Topics** (final list decided 2026-11-24, from the question-bank import): Accounting, Enterprise & equity value, Valuation, DCF, Merger model, LBO, Restructuring & distressed, Market knowledge, Technology banking. Each bank question has exactly one Topic tag. The app never regroups Topics while it runs.
  - **Config file:** `content/topics.json` in this repo, outside any plugin, so the core home page and the IB plugin read the same file. It holds `version`, `levels` and `topics` (`id`, `label`). Array order is home-page order. Topic and Level IDs are permanent, because bank items store them. Topic names are not secret; only the bank goes to the content server. Subtopics are part of the Curriculum Graph, not this file.
  - The Level IDs changed once, before launch, from `basic` and `advanced` to `easy`, `medium` and `hard` (2026-11-27). No session or student record stores a Level, so nothing migrates.
  - **Levels** (decided 2026-11-27, owner's rubric, replacing Basic and Advanced): every bank question has exactly one Level.
    - **Easy:** the basic ideas and calculations.
    - **Medium:** what a bulge-bracket investment banking interview would ask, across all question kinds and Topics.
    - **Hard:** everything else, at the level of an elite boutique interview, such as multi-step problems and hard calculations or concepts.
    - The content repo re-levels every item by this rubric. Banker review checks each Level with the rest of the item.
    - Each Topic card shows **Easy**, **Medium** and **Hard**. Each one opens the deck narrowed to that Level. The card's **Practice** still opens the full deck. This is the root's reading of owner answer 7 ("keep basic/advanced sections"), which came before the three-level rubric (root's call 2026-11-27/28, owner to confirm).
    - A Level session is titled with its Topic and Level, such as "Accounting · Hard" (root's call 2026-11-27/28, owner to confirm).
  - Left out of the Topics: brain teasers (finance and general), industry-group questions other than Technology banking, Private capital advisory (4 guide cards) and Strategic defense & shareholder advisory (1 card).
  - Market knowledge and some Technology banking answers depend on current market data or are personal ("a company you admire"). The bank flags these items as stale risks; **Open:** how the Practitioner grades them (for example, reasoning only, or against a dated fact sheet).
- **Home page:** one card per Topic with **Learn**, **Practice**, the three Levels and a one-line **progress line** (below). **Mixed review** and **Paste your own question** sit below the Topic cards and open Practice only. A link opens the knowledge graph page.
- **Progress line** (decided 2026-11-27, replacing "4 Ideas to revisit · last practiced 3 days ago"): each Topic card shows "142 / 380 cards · 12 to revisit".
  - The first number counts the Topic's cards answered at least once. Skips don't count (owner follow-up 5).
  - The second number counts all the Topic's cards: its bank questions plus the student's own pasted questions in that Topic.
  - "To revisit" counts the returning Ideas on the Topic's cards (see When cards come back). The line never names an Idea.
  - A Topic never practiced shows "0 / 380 cards". With nothing to revisit, the line stops after "cards".
  - "To revisit" counts a returning Idea on every Topic whose cards carry it, so a Topic never practiced can read "0 / 208 cards · 3 to revisit" from misses in other Topics (root's call 2026-11-27/28, owner to confirm).
  - Once every card has been answered, the count stays full and the deck keeps serving the weakest Ideas.
  - The home page is core and the Practice Record lives in the IB plugin, so the line comes through a small host API that lets a plugin supply a line for each Topic card (ADR 0001). D6 (#27) landed it, carried over from H1's #13, which the owner closed unmerged on 2026-11-29.
  - With the IB plugin off, or with no Question Bank loaded, a Topic card shows no line and no Levels.
- **Sidebar:** past sessions grouped under Topic headings. The Learn/Practice filter stays.
- **Each session stores its Topic** in an optional field, like the existing practice `kind`. No migration. A session's Topic cannot change after it starts.
- **Topic instruction:** a short block tells the tutor the session's Topic. The Topic limits the session's goal, not the lesson tree: if the goal depends on a prerequisite from another Topic, the tutor teaches it (guard 1 below). If the student asks about another Topic, answer briefly and suggest that Topic.
- **Multiple choice is the default** for the probe and the checks during teaching (reverted in code 2026-11-24, after free response was briefly the default on 2026-11-23). Multiple-choice questions are fast, so the probe can take many small steps when it binary-searches the student's edge. Free recall stays available as the **Quizzing** setting, and a saved explicit choice still wins. Practice cards are free response, typed or spoken.
  - Trade-off to watch in the alpha: multiple choice tests recognizing an answer, which is easier than the recall interviews demand, so students can look more solid in the probe than they are. Practice, which is free response, is where recall gets tested.

#### Learn

- LearnHarness's Learn flow, unchanged: the Prober asks quick multiple-choice questions (with thinking fields and the confidence slider) to find gaps, then the Teacher teaches them along a plan, checking understanding as it goes.
- **Starting a Learn session** (decided 2026-11-24): the Topic card's **Learn** button opens LearnHarness's existing goal box ("What do you want to learn?"), already scoped to the Topic. Leaving it empty starts a general session on the Topic. Typing a goal or pasting a confusing question makes that the session's goal, and the probe works out what it depends on. **Learn this** on a flipped card, in the round summary or on the graph page also starts Learn, with Ideas attached (see Round summary and Learn this).
- **Off-topic goals** (decided 2026-11-24): the Prober checks the goal on its first turn, as part of making it concrete. No extra model call runs before the session.
  - **Another IB Topic** (for example, "how do LBO returns work?" typed into Accounting): the Prober offers **Switch to LBO** or **Stay in Accounting**. Switch opens a new Learn session in that Topic with the same goal filled in, because a session's Topic cannot change once it starts. Stay teaches the Accounting side of the question.
  - **Mixed Topics** (for example, "how does depreciation affect an LBO?"): no prompt. Stay in the Topic and teach that part, using other Topics' prerequisites as the lesson tree needs (guard 1).
  - **Not IB technicals** (for example, "teach me Spanish"): decline briefly, say Acumen covers IB technical interviews, and point to the Topics.
- The probe's goal is narrowed to the Topic. It still reads the shared Knowledge Graph (`list_sessions`, `list_propositions`), but those tools list only **taught** propositions: ones that one of the student's own sessions contributed to. The Curriculum Graph never counts as taught. See [ADR 0002](../adr/0002-curriculum-graph-never-counts-as-taught.md).
- **Skip what you already know:** the Prober also reads the Practice Record. An Idea that is clear in Practice (see When cards come back) gets one quick check question instead of a full re-probe. A missed check makes it a gap again. Not built yet: the Prober gets no Practice Record read today.

#### Practice (decided 2026-11-27)

Practice is a deck of cards with a tutor behind it. It replaces the open problem stream decided on 2026-11-24. The student sees one card at a time and answers by typing, speaking or skipping. The deck always serves the card that will help them most. Cards they miss come back until they stick. Every answer fills in their knowledge graph page, and Learn is one tap away from any flipped card.

- The Practitioner is still the tutor. It grades each answer against the bank's model answer and rubric, writes the feedback line and the hints, and answers chat on a flipped card.
- Code picks every card, records every answer and decides what comes back. None of that uses a model call.
- A card never shows an Idea. Students see Topics and Subtopics (see Curriculum Graph).
- Card sessions need a loaded Question Bank. With no bank, or with the IB plugin off, Practice runs LearnHarness's model-posed sessions (see End session and Done for now).
- **Practice** on a Topic card reopens that Topic's open card session, on its current card, until Done for now ends it. That includes an open Your question session filed under the Topic, because both have a Topic and no Level or Subtopics. A Level reopens only its own open session, Mixed review reopens an open card session with no Topic, and Practice this creates or reopens its own (root's call 2026-11-27/28, owner to confirm).

##### The card

- A card shows the question and two tags:
  - its Level: Easy, Medium or Hard.
  - why it is here: "From the bank · Accounting", "You missed this on Tue", "You used a hint on Tue", "You skipped this", "Your question" or "Mixed review".
- "You missed this on Tue" names the weekday for a miss in the last six days. An older miss shows the date, such as "Nov 3".
- "You used a hint on Tue" is new wording for a card that is back after a right answer that needed a hint. The owner's tag list has no tag for that case (root's call 2026-11-27/28, owner to confirm).
- A card that is back always says why. Its returning, skipped or Your question tag replaces "From the bank" and "Mixed review".
- Below the question are three choices: **Type**, **Speak** and **Skip**. Type opens the answer box. Speak opens it and starts dictation, with the session's key terms. Enter on the card's front opens the answer box, and Enter on a finished card is **Next** (root's call 2026-11-27/28, owner to confirm).
- Card text is plain, not Markdown, and the tutor is told to write plain text (root's call 2026-11-27/28, owner to confirm).
- A thin progress bar shows the count for the deck, such as "142 / 380 cards" in a Topic. Mixed review counts the whole bank plus the student's own cards. A Level counts that Level's cards in the Topic. Practice this counts the chosen Subtopics' cards.
- The deck never runs out. **Done for now** ends the session whenever the student wants.
- An open card session's sidebar row shows the deck's count, such as "142 / 380 cards", or "Cards" when the deck counts none (root's call 2026-11-27/28, owner to confirm).

##### After an answer, the card flips

- **Right.** A check mark, one line on why it is right, then **Next**.
- **Partly right or wrong on the first try.** One line on what is missing, a hint, and one more try on the same card.
- **Wrong again.** The model answer. If the answer is a common mistake, the card also names the misconception.
- **Partly right on the retry** counts as wrong again. The card shows the model answer, and the row is a miss (root's call 2026-11-27/28, owner to confirm).
- Each flip shows the student's answer under "Your answer".
- On any flipped card, the student can chat freely with the tutor. **Learn this** is the big, obvious button. It opens Learn on that card's Ideas. When the student comes back, they land on the same card.
- **Next** is an outline button beside Learn this. A card with no Curriculum Graph Idea has no Learn this. A card on several Subtopics names them all, such as "A and B" (root's call 2026-11-27/28, owner to confirm).
- Chat on a flipped card is typed only. A chat message never grades the card or moves to another one. When the student needs a re-teach, the tutor points to Learn this.
- Hints get more specific each time:
  1. A nudge.
  2. The first step.
  3. A worked example with different numbers.
- The tutor writes all three hints with the first-miss grade. The first shows with the flip. **Another hint** on the retry side opens one more hint per click, the second and then the third, with no model call (root's call 2026-11-27/28, owner to confirm). The student can also ask in the chat. The front of the card keeps the owner's three choices.
- Using hints quietly counts for less. A right answer that needed a hint brings its Ideas back, as a miss does. The student never sees a score.
- The tutor grades through a structured tool, not free text. The tool takes the verdict (right, partly right or wrong), the feedback line, the three hints on a first miss, the misconception when there is one, the doctrine's miss class, and which of the card's Ideas the miss was on. Code turns the verdict and the try count into the flip.
- A grade that never arrives shows "The tutor did not grade that answer. Answer again, or skip the card." From the 3rd refused grading call on one answer, D2b (#30) stops grading for that answer across turns, tabs and restarts, and the card shows the same line (root's call 2026-11-27/28, owner to confirm).

##### Skips

- A skipped card comes back in the next session, tagged "You skipped this". A skip doesn't count as wrong. It doesn't count toward progress, and it doesn't change any Idea.
- Skipped cards wait until the next session (owner's spec). Since D6 (#27), that holds even when nothing else is left in scope, and the card screen then says "There are no more cards here for now." (root's call 2026-11-27/28, owner to confirm).
- Skip on the retry side, after a first miss, keeps that miss and writes no skip (root's call 2026-11-27/28, owner to confirm).

##### Ways into Practice

All of these open the same card screen:

- **Practice** on a Topic card opens the Topic's deck. **Easy**, **Medium** or **Hard** on the card narrows the deck to one Level.
- **Mixed review** on Home covers all Topics together, starting with the student's weakest Ideas (owner's spec). It has no Level button. It serves the weakest due Idea first, at any Level, where the weakest has the lowest count of clean answers minus misses, and the weakest-Ideas group (group 4) works the same way. Otherwise it follows the Level step like any other deck. The Topic the session has served least is only the last tiebreak (root's call 2026-11-27/28, owner to confirm). It replaces Free for all (2026-11-24), which mixed every Topic without that order.
- **Practice this** on the knowledge graph page practices one Subtopic, or several selected together. It replaces the **Pick ideas** step (2026-11-24), whose chain picker showed Ideas. D4 (#29) removed Pick ideas. R1 (#35) took **Pick nodes** off the sidebar's Practice draft while a deck is loaded.
- Practice this skips Home's model-setup check. Code poses the first card, and grading refuses until models are set (root's call 2026-11-27/28, owner to confirm).
- **Paste your own question** on Home turns the pasted text into a card tagged "Your question". The card joins the student's deck and comes back like any other card. A question typed into a Practice draft also becomes a Your question card (root's call 2026-11-27/28, owner to confirm).

##### Which card comes next

The deck puts these first, in this order:

1. Ideas due back.
2. Cards the student skipped in an earlier session.
3. Ideas just taught in Learn and not yet practiced.
4. The student's weakest Ideas.
5. Cards they haven't seen yet.

- Group 2 is the root's placement. The owner's list has four groups and says skipped cards wait until the next session. Placing them second makes a skipped card really come back in that session (root's call 2026-11-27/28, owner to confirm).
- In group 3, an Idea counts as just taught when no card on it was answered on or after the last day Learn taught it (root's call 2026-11-27/28, owner to confirm).
- Group 4 holds clear Ideas with more misses than clean answers, not answered today (root's call 2026-11-27/28, owner to confirm).
- Within each group, easier cards come first while the student is doing well (owner's spec).
- Each session starts at Easy. Two right answers in a row with no hints move it up one Level, a miss moves it down one Level, and a hinted right answer restarts the run. Cards nearest the session's Level come first, easier before harder (root's call 2026-11-27/28, owner to confirm).
- Skipped cards wait until the next session, even when nothing else is left (see Skips).
- Two cards on the same Idea never come back to back. The doctrine's interleaving rule survives here.
- An answered card never comes twice in a session. When nothing fresh is left, the deck drops that rule first and interleaving second (root's call 2026-11-27/28, owner to confirm).
- For an Idea due back, the deck serves a different bank question on the same Idea when one exists, otherwise the same card (owner follow-up 4).

##### When cards come back

- After a miss, or a right answer that needed hints, that Idea comes back every day (owner answer 1).
- It stops once the student gets it right with no hints on two days in a row (owner's spec).
- In code, that means two returns in a row, on two different days after the miss, each right with no hints. A day without Practice doesn't break the run (root's call 2026-11-27/28, owner to confirm).
- A later miss brings it back again.
- A right answer with no hints, the first time an Idea comes up, starts no returns.
- An Idea that has been answered and is not coming back is **clear**.
- The card's tag always says why it is back.
- A card can carry several Ideas. A miss counts for the Ideas the grading tool names. When the tool names none, the miss counts for all of the card's Ideas.
- On a card missed on only some of its Ideas, the other Ideas count as answered, but neither as a clean answer nor as a miss (root's call 2026-11-27/28, owner to confirm).
- Every miss counts the same. Each answer still records the doctrine's miss class (cue, discrimination, execution, careless or structural), and a structural miss becomes the card's misconception line. Nothing is routed by class, which replaces the Careless slip and Execution slip routing of 2026-11-24.
- These rules replace the 1, 3, 7 and 21-day ladder and its "solid twice in a row" rule. They also settle the ladder conflict that R1 reported.

##### The bank in the deck

- Every bank question can appear in decks, taught or not. Practice before Learn stays allowed.
- A question can belong to more than one Idea.
- The deck hands the card's model answer, rubric and common wrong answers to the tutor with the student's answer. The whole bank is never put in the prompt.
- D2 (#23) retired P1a's `bank_questions` draw and the `check_numeric` tool. `grade_card` is the card's only grading tool.

##### Numeric answers (decided 2026-11-27, owner answer 5)

- The model reads what the student meant, and code grades the number.
- For each numeric value, the grading tool gives a quote of the student's final answer and a sign. The sign says which way the number goes against the value's label, as the bank signs it. Code checks that the quote is in the student's answer word for word, reads its number, unit and scale, and grades it with the model's sign against the item's `numeric` values within tolerance (P1b, #20).
- Code reads no sign from the student's text. A model that misreads a sign gets the number graded with that sign (root's call 2026-11-27/28, owner to confirm).
- A missing quote is `unclear`, and so is a quote that is not in the answer word for word, that starts or ends inside a word or number, or that holds no number or several numbers.
- Each value gets one grade per answer, enforced in code. An unclear quote is final for that answer too. A value left unquoted is not kept, so a later grading call on the same answer can still quote it and get it graded. Since D2b (#30), the same answer sent again word for word keeps its grades (root's call 2026-11-27/28, owner to confirm).
- A numeric card is right only when code grades every value right. A card can't ask the student to restate, so a badly quoted right answer costs a retry (root's call 2026-11-27/28, owner to confirm).
- This replaces the free-text checker that P1 tried in three rounds (PR #10). P1a (#14) landed the bank tool first, and P1b (#20) landed the checker after three more fix rounds.
- Numeric bank questions store their answers as data. The AI explains misses.

##### Your question

- The student pastes a question from anywhere. It becomes a card tagged "Your question" in their deck. It is never added to the Question Bank.
- A plugin matcher, with no model call, places the question on up to three Curriculum Graph Ideas. It ranks the nearest bank questions (BM25) and the Ideas' own wording, and the nearest questions also give its Level. The card's Topic is the Topic of its first Idea. On 50 held-out bank questions, 72% got at least one right Idea (BUILD-PLAN D4). This replaces M1.
- A weak match gets a short written label as its Idea and the nearest bank questions' Topic, and the card returns as itself (root's call 2026-11-27/28, owner to confirm). This replaces "the tutor picks the Topic", which would need a model turn before the session exists.
- A paste that shares no word with the bank or any Idea is refused, and Home shows the reason. Any other paste becomes a card (root's call 2026-11-27/28, owner to confirm).
- The same question pasted twice, ignoring case and spacing, is one card (root's call 2026-11-27/28, owner to confirm).
- No model answer exists, so the tutor solves the question before grading it, as the doctrine's outside-problem path requires. After a second answer that is not right, the card shows the tutor's worked answer in place of a model answer.
- A pasted card has Learn this when it matched Curriculum Graph Ideas, named by their Subtopic. A card with a written label has none (root's call 2026-11-27/28, owner to confirm).

#### Curriculum Graph (decided 2026-11-24, rebuilt 2026-11-27)

- Students mostly learn the same material, so every Knowledge Graph starts from one pre-built **Curriculum Graph**. We build it once, offline, from the Question Bank.
- **Ideas come from the bank** (owner follow-up 1). An Idea is an idea that several bank questions share. The graph stays small, nowhere near one Idea per question. Each Idea is specific enough that a question's Ideas list the exact steps a student must master to answer it.
- **Topics hold Subtopics, and Subtopics hold Ideas.** Each Topic has a handful of **Subtopics**, such as "Accounting · Working capital". Each Idea belongs to one Subtopic, and each Subtopic to one Topic. A question can carry Ideas from another Topic's Subtopics, for example a DCF question that needs the depreciation tax shield.
- **Students never see an Idea** (owner follow-up 1). Ideas tag questions, drive the deck and the returns, and attach to Learn. Students see the coarser Subtopics on the graph page and in the round summary, and they choose Subtopics for Practice this and Learn this. The term Subtopic is new (root's call 2026-11-27/28, owner to confirm). A few places still show Ideas, each listed under Open (shipped behavior, owner to confirm).
- **Prerequisite edges** link Ideas, where one Idea needs another. The graph page draws Subtopic edges from them.
- CG1 (content PR #1) built 54 Subtopics, 340 Ideas and 482 prerequisite edges.
- Each Idea is one proposition in the Knowledge Graph, with a permanent ID. The Subtopics and the edges live in the curriculum file, and the IB plugin reads them there.
- **Where it lives.** The content repo holds it, next to the bank. It is never bundled in the source code. In development, the server loads it from `LH_CONTENT_DIR` into the student's Knowledge Graph. Later, the content server delivers it per account (ROADMAP step 21).
- **One source id.** The curriculum always enters the graph under the fixed source id `src_curriculum`, the constant that the taught-only filter checks (`src/core/session-clusters.ts`). The import pipeline names sources `src_` plus a hash of the file path, so a graph built with the pipeline is delivered under the fixed id instead. The loader and the filter share one constant, so they match by construction. That settles the G1 flag from the 2026-11-26 trail audit.
- **Taught** is separate from "in the graph." A proposition is taught only when one of the student's own sessions is in its provenance. The Prober's tools filter on this, so it never assumes the student learned something they didn't.
- **The graph page** (decided 2026-11-27, owner answer 2, replacing "taught propositions only at launch"):
  - It has its own page, and the card screen stays clean. It is the IB plugin page at `/plugins/ib/graph`, linked from Home's **Knowledge graph** row (D5, #31).
  - The whole curriculum shows, by Subtopic. Subtopics the student hasn't been taught or practiced are faint gray. Each one lights up as the student shows they understand it.
  - Tapping a Subtopic shows its label, a short history such as "3 right, 1 missed · 2 days ago", **Practice this** and **Learn this**.
  - The history counts every answer on a card that carries one of the Subtopic's Ideas. A card missed only on another Subtopic's Idea still reads "1 missed" here (root's call 2026-11-27/28, owner to confirm).
  - Several Subtopics can be selected together for Practice this.
  - The gray is only a view. The agents still read only taught propositions (ADR 0002).
  - Home no longer draws the proposition canvas behind the Topic cards, because its nodes are Ideas. D5 deleted the canvas.
- **Subtopic labels** (root's call 2026-11-27/28, owner to confirm):
  - **Taught.** Learn taught at least one of its Ideas, and no card on it has been answered.
  - **Shaky.** At least one of its Ideas is coming back.
  - **Holding.** Cards on it have been answered and none of its Ideas is coming back, but it is not yet Solid.
  - **Solid.** Every one of its Ideas has been answered right with no hints on two different days, and none is coming back.
  - A Subtopic with nothing taught and nothing answered has no label and shows gray.
- **Curriculum updates** (decided 2026-11-24): every curriculum proposition has a permanent ID that is never reused. Revisions ship as numbered changelogs (added, reworded, retired, split or merged). Each student's server applies them in order at startup, with plain code and no model calls, so taught marks survive. A change in meaning gets a new ID; a rewording keeps its ID. Batch revisions, for example once a season. Subtopics follow the same rules.
- See [ADR 0002](../adr/0002-curriculum-graph-never-counts-as-taught.md).

#### Round summary and Learn this (decided 2026-11-27, replacing the Recap and Learn these)

- **Done for now** ends a Practice session and shows a short round summary:
  - the Subtopics that improved.
  - the Subtopics to revisit, each with a **Learn this** link.
- **Improved** means at least one card on the Subtopic was right with no hints this session, and none of its cards was missed or needed a hint. **To revisit** means at least one of its Ideas that this session answered is coming back, and the Subtopic did not improve. A Subtopic that improved but is still coming back is listed as improved only, and its card still comes back (root's call 2026-11-27/28, owner to confirm).
- An idle session gets the same summary on its own. A session left open gets its round summary the next time the student opens Home or starts a session (owner follow-up 3). There is no idle timer (owner answer 4).
- A Home open or a new session writes the summary but never ends the session. The student can go back and keep answering. The summary shows above the card until the card moves on, and it is rewritten the next time the student leaves after answering again (root's call 2026-11-27/28, owner to confirm).
- Done for now with no answers ends the session and shows no summary (root's call 2026-11-27/28, owner to confirm).
- Code writes the summary from the session's answers, which are already in the Practice Record. It costs no model call. It replaces the `write_recap` tool, the Recap's Solid, Learn next and Careless sections, and the model call that the automatic Recap made. R1 (#35) removed all three, so a Practice session without cards gets no summary.
- The summary lists only what this session's answers showed, so it never inflates progress.
- **Learn this** opens a Learn session in the card's Topic, or the Subtopic's Topic, with the Ideas attached, so the probe starts at the gaps. L1's core change, which lets a Learn session start with attached propositions, carries it. The new-session box names the Subtopic, not the Ideas.
- In the round summary, Learn this attaches the Subtopic's Ideas that this session answered and that are coming back. In Mixed review, each Subtopic opens Learn in its own Topic (root's call 2026-11-27/28, owner to confirm).
- The Learn session that Learn this opens shows a **Back to your card** link. The link reopens the Practice session on the same card, still flipped (root's call 2026-11-27/28, owner to confirm).

#### Practice Record and returning Ideas (decided 2026-11-24, reshaped 2026-11-27)

- The **Practice Record** is each student's history of every card answer. Each row holds the card, its Ideas, its Topic, the session, the day, the result (right, right with hints, missed or skipped), the hints used and the miss class. The record also holds the student's own pasted cards and each session's round summary.
- It lives in the IB plugin's own storage, not in the core store. See [ADR 0001](../adr/0001-practice-record-in-plugin-storage.md) and [ADR 0004](../adr/0004-practice-record-stores-card-answers.md).
- In card sessions, the grading tool and the Skip control are the only writers of answer rows. Each writes one row to `practice-record.jsonl` when the card flips, so leaving a session never loses an answer. A pasted question writes its own card line, and the round summary writes its summary line, to the same file.
- Code derives everything else from the rows: each Idea's state, the next card, the Subtopic labels, the progress line and the round summary.
- **An Idea** is a Curriculum Graph Idea when one matches. Bank questions always carry theirs, and pasted questions are matched to them. Only when nothing matches is the Idea a short written label.
- The record from before 2026-11-27, one Recap per session, stays in `practice-record.json` and is never converted. Nothing has written that file since R1 (#35) removed `write_recap`. Every read still turns its Recaps into rows and merges them with the log's rows (BUILD-PLAN D1), so Practice from before the cards still feeds the deck.
- **Cost:** the Practice Record and the deck make no model calls.
- **Web:** the record lives in each student's data folder, so per-student servers need no change.

#### Thinking fields and confidence (decided 2026-11-24)

- Keep LearnHarness's **thinking fields** (raw, unfiltered reasoning on nearly every answer, plus "thinking while reading" in teaching) and the **confidence slider**. They are the agents' main evidence: the probe brackets from them and the Practitioner diagnoses hints from the thinking, not the final answer.
- The thinking field stays optional, and the interface encourages using it.
- In Practice, the card's Type box takes the answer and any working in one field, as the Practice dock does today. Speak fills the same box.
- While the tutor replies, the answer docks disable Submit and read "tutor is replying…", and the typed work stays (B2, #17) (root's call 2026-11-27/28, owner to confirm).
- Dictation works in both the answer box and the thinking field. A spoken "walk me through" answer counts as both answer and thinking, so the student never explains twice.
- **Key terms for dictation** (decided 2026-11-24): each Topic has a short list of finance terms (for example D&A, PP&E, WACC, NOPAT, IRR, MOIC), and dictation sends it to Deepgram Nova-3's keyterm prompting, which accepts up to about 100 terms per request. Mixed review sends a combined list. Keep each list focused, since long lists may raise errors. Draft the lists from the Question Bank. No speech-to-text service specialized for finance technicals was found, so this is the accuracy lever. Check term accuracy in the alpha.

#### Research and demos (decided 2026-11-24)

- **Research only off the bank.** When the Question Bank and Curriculum Graph cover a question, they are the source of truth. For material they don't cover (pasted questions, off-bank goals), the Teacher or Practitioner may run LearnHarness's research sub-agent to fact-check. The proxy caps research per user.
- **The demo builder stays.** The Teacher can build interactive demos (for example, dragging WACC and watching a DCF value move), as in LearnHarness.
  - Demos are illustrations. Their numbers are model-written, not code-verified, so they are never used for grading, and three-statement flows always use the Statement Flow (ADR 0003), not a demo.
  - Security: demo code is model-written and runs in the student's browser, so it must run in an isolated, cross-origin sandbox with no access to the session, cookies, or the app. LearnHarness also checks demos with a server-side browser helper; that must be confined on the per-student server, and its cost counted.

#### Guards that keep LearnHarness's method (decided 2026-11-24, rechecked for cards 2026-11-27)

Checked against `docs/teaching-methodology.md`, the probe doctrine, and the practice doctrine (`src/agent/prompts/practice/10-doctrine.md`). Each guard stops an Acumen change from quietly breaking a doctrine rule. Each one was rechecked for the card format on 2026-11-27.

1. **A Topic limits the goal, not the lesson tree.** The theory says never build on anything not yet held (§5–6). If DCF needs accounting the student doesn't hold, the Teacher teaches it, even though it's another Topic. For cards, Learn this opens Learn in the card's Topic, and the Teacher still teaches prerequisites from other Topics.
2. **The Practice Record picks cards, never what counts as demonstrated.** The deck decides which cards come up. The tutor grades each answer on that answer alone. A returning card starts undemonstrated, as the practice doctrine requires ("what the session has not shown, assume undemonstrated"), and a Subtopic's label never changes a verdict.
3. **A bank question is the card's surface, and returns get a fresh one.** The card shows the bank question as written. A returning Idea gets a different bank question on the same Idea when one exists (owner follow-up 4). An Idea with only one question repeats it, a day or more later, when the question is no longer active in the student's mind. The one retry right after a hint is the owner's deliberate exception to "never re-ask in the same surface". The tutor still solves and shortcut-checks every card before grading it, even with a bank model answer, because bank answers carry CHECK notes. No card announces its target, because no card shows its Ideas.
4. **Practice before Learn uses the outside-problem path.** Every bank question can appear in a deck, taught or not. The tutor grades the answer, gives hints and names a misconception in one line. Chat on a flipped card stays surgical and points to Learn this for a re-teach. The tutor never teaches a Topic because the graph is empty.
5. **Every answer records its miss class, and the Statement Flow keeps the step rhythm.** The structural misses become the card's misconception line. Returns treat every miss alike (owner's spec), and the round summary lists only what the session's answers showed. In Learn, the Statement Flow shows one Accounting Event per reasoning step, with a check after each, never a whole Scenario followed by one check (§10.3). A card does not show it yet (see Statement Flow).
6. **The Practitioner also sees only taught propositions.** The Curriculum Graph filter applies to Practice's graph reads as well as the Prober's. A card's Ideas reach the tutor with the card, as the bank path did. Untaught curriculum propositions enter Practice only through cards and guard 4.

**Doctrine rules the card format changes** (owner's spec, 2026-11-27). They are listed so that the Practitioner's instructions change on purpose:

- **The reveal.** The doctrine never reveals the correction after a failed attempt. A card shows the model answer after the second wrong try.
- **The same surface.** A card allows one retry, right after a hint (guard 3).
- **Closing retests.** The doctrine retests every miss before the session ends. Done for now can end a session at any time, and the daily returns are the retests.
- **The hint ladder.** The doctrine's rungs R0 to R5, one per request, become three hints. The nudge covers R0 to R2. The first step covers R3 and R4. The worked example covers R5 on a problem with different numbers, so the card's own answer is still the student's to produce.
- **Progression.** The doctrine stays on a problem while it still yields. A card ends when it is right, or after the second wrong try.
- **What stays.** Interleaving: two cards on the same Idea never come back to back. Honest verdicts: a hint never turns a wrong answer right, and the tutor never softens a verdict.
- The card-mode instructions are prompt text that shapes what the tutor says to students. PR #23 quotes them for owner review, #26 adds the flipped-card chat rule, and #29 adds the rule for pasted questions.

#### End session and Done for now (decided 2026-11-24, revised 2026-11-27)

- Every Learn session keeps its **End session** button, which ends the session cleanly.
- In a card session, **Done for now** is the end button (owner answer 4 keeps it). It ends the session in code and shows the round summary.
- Done for now waits for no model call, because every answer is already in the Practice Record. A repeated click, or the IB plugin being off, can't leave a session half ended. This is owner answer 3 ("Changing the recap"), and it resolves R1's End session flag from the trail audit.
- A Practice session without cards keeps **End session**. That covers model-posed Practice with the IB plugin off or with no Question Bank, and a session from before the cards. Since R1 (#35) the IB plugin adds no tool or instructions to these sessions, so they are core LearnHarness Practice. End session asks the Practitioner to run its closing retests and wrap up, with no summary. The session is never marked ended, because the end route refuses Practice without cards and no tool ends it. This departs from the 2026-11-27 rule that End session ends it at once (shipped behavior, owner to confirm).
- A session left open gets its round summary on the next Home open or session start (owner follow-up 3), and stays open. There is no idle timer and no server stop hook. A2 (#18) removed A1's.
- A Practice session without cards gets nothing when it is left open. R1 (#35) removed the model-written Recap it used to get. An older session's `write_recap` call now shows as a collapsed plain tool row.
- Removing the stop hook also removes the shutdown gap, the risk that Electron's SIGKILL 3 s after SIGTERM cuts off a Recap, and the hosted-mode concern about the hook.

### Second wave

Readiness dashboard, interview-date study plan, and a "show my mistake" view (student answer beside the correct one). The dashboard and mistake view read the Practice Record. The whole-curriculum view moved to launch as the graph page (2026-11-27).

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
- The Flashcards core plugin and spaced-review decks (decided 2026-11-24). Practice and the Practice Record replace them. Practice became a deck of cards of its own on 2026-11-27, and the old plugin stays deleted.
- Drawing pad (unless it proves useful for three-statement sketches).

### Open

The build went ahead on the rules marked *(root's call 2026-11-27/28, owner to confirm)* above. Each line below is one call for the owner.

**Working rules to confirm or change:**

- The term **Subtopic**, and that students see Subtopics and never Ideas.
- **Easy**, **Medium** and **Hard** on each Topic card, each opening the deck at one Level, and Level sessions titled "Accounting · Hard".
- The Subtopic label rules for Taught, Shaky, Holding and Solid.
- The Level step: each session starts at Easy, two clean right answers move up a Level, and a miss moves down one.
- Skipped cards as the second group in the deck order.
- Group 3 counting an Idea as just taught when no card on it was answered on or after the last day Learn taught it.
- The weakest Ideas as clear Ideas with more misses than clean answers, not answered today.
- An answered card coming back in the same session only when nothing fresh is left.
- A skipped card never coming back in the session that skipped it, even when nothing else is left.
- Two clean right answers on two different days after the miss as the rule that stops a return.
- On a card missed on some of its Ideas, the others counting as answered but neither clean nor missed.
- The tag "You used a hint on Tue".
- All three hints arriving with the first-miss grade, and **Another hint** on the retry side opening the second and third.
- Partly right on the retry counting as wrong again.
- Skip on the retry side keeping the first miss.
- A numeric card being right only when code grades every value right, with an unclear quote final for that answer and an unquoted value still open to a later call.
- The sign of a number being the model's reading against the label, so a misread sign is graded as read.
- One grade per value per answer, kept when the same answer is sent again.
- Grading stopping after 3 refused calls on one answer.
- Card text being plain, not Markdown.
- Type, Speak and Enter on a card: Speak starts dictation, and Enter on a finished card is Next.
- The sidebar row of an open card session showing "142 / 380 cards", or "Cards".
- **Next** as an outline button beside Learn this, and no Learn this on a card with no Curriculum Graph Idea.
- Practice on a Topic card, a Level or Mixed review reopening its open card session instead of starting a new one, and Practice on a Topic card also reopening an open Your question session filed under that Topic.
- Mixed review having no Level button, serving the weakest due or weakest Idea first at any Level, otherwise following the Level step, with the Topic the session has served least as the last tiebreak.
- Practice this skipping Home's model-setup check.
- A question typed into a Practice draft becoming a Your question card.
- A weak paste match getting a written label and the nearest bank questions' Topic.
- Refusing only a paste that shares no word with the bank or any Idea.
- The same paste twice, ignoring case and spacing, being one card.
- Learn this on a pasted card only when it matched Curriculum Graph Ideas.
- The round summary's Improved rule, and To revisit leaving out a Subtopic that improved.
- A Home open or a new session writing the round summary without ending the session.
- Done for now with no answers showing no summary.
- Learn this in a round summary attaching only the Subtopic's returning Ideas that the session answered, each in its own Topic in Mixed review.
- **Back to your card** in a Learn session that Learn this opened.
- "To revisit" on a Topic card counting Ideas missed in other Topics.
- A Subtopic's history counting a miss on another Subtopic's Idea of a shared card.
- "tutor is replying…" while the tutor replies.

**Departures from an owner rule or answer:**

- Whether End session in a Practice session without cards should end the session at once, as the 2026-11-27 rule said. That covers the IB plugin off, the IB plugin on with no Question Bank, and sessions from before the cards. Today End session runs a closing turn and never marks the session ended.
- Whether Home's **Chains** table may show Ideas. `GET /api/graph`, which Home fetches, lists every Curriculum Idea with its name and statement, and the Chains button shows them in the chain table.
- Whether **Pick nodes** may show Ideas with the IB plugin off. With content loaded, the sidebar's Practice draft lists every Curriculum Idea, and the Graph context card of the session it opens names the picked Ideas.
- Whether Learn this may put Idea IDs in the address bar. Its Learn draft lists the Subtopic's Idea IDs in `attach=`. They are IDs, not names.

**Questions with no rule yet:**

- Whether Home also shows the round summary of a session left open. Until decided, only that session shows it.
- Whether a missed Idea also comes back later in the same session, as the doctrine's closing retests did. Until decided, it comes back the next day only, as the owner's spec says.
- Whether a card can ask the student to restate an unclear number instead of costing a retry.
- Whether a flipped card shows the Statement Flow, from the Scenario saved when the card was posed.
- Whether a Statement Flow section total may sit over hidden lines in the default view, where it doesn't visibly add up. **Show all lines** reconciles it.
- Whether Your question should refuse more non-technical pastes. Today 7 of 15 behavioral or trivia probes land on finance Ideas, and a miss on one schedules them.
- Whether old sessions titled "Free for all" get renamed.
- The card-mode Practitioner instructions quoted in PR #23, the flipped-card chat rule in #26, the pasted-question rule in #29, and P1b's quote rule and tool result text in #20.
- The card's model answer is in `GET /api/chats/:id` before the flip, where browser devtools can show it. Every posed problem was the same before cards. It needs its own PR.
- The disabled Submit's contrast on the dark theme is modest.
- Whether to run the security upgrade that `next dev` offers (`next upgrade --agent=security`). Not acted on.
- How the Practitioner grades stale-risk items in Market knowledge and Technology banking (see Topics).
- Hosting and auth provider, license, pricing and the trial (see their sections).

Dictation uses Deepgram, a paid service: the server holds the key and gives the browser a short-lived token. Add speech-to-text to the cost model.

## Inference

- **Default:** managed inference through our own proxy. The app connects to it as a custom OpenAI-compatible endpoint, and each user authenticates with a per-user token. Bring-your-own-key and subscription sign-in are advanced options only. Check each provider's terms of service before you enable subscription sign-in in a commercial build.
- **Live sessions:** a cheap model. Shortlist: Claude Haiku 5.5, DeepSeek V4.1 Flash, MiniMax M3.1 Flash or Xiaomi MiMo v2.6 Flash. Choose with the question-bank test (below), not by price alone.
- **No mock-interview feature** (decided 2026-11-16). No live traffic needs a Sonnet- or Opus-class model.
- **Content generation:** one-time run with Opus 5.5 or Sonnet 5.5 through the Batch API (about $10–20 for 1,000 questions). Generate an explanation, a grading rubric, the common wrong answers, and follow-up questions for each question. A banker reviews the result.
- **Numeric grading:** deterministic code, not a model. The model only quotes the student's final number and reads its sign, and code checks and grades the quote (2026-11-27, P1b).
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
- **Item format:** one JSON object per question, one JSONL file per Topic (`bank/<topic>.jsonl`). Fields: `id` (permanent, Topic prefix plus number, for example `acc-0003`), `topic`, `level` (easy, medium or hard since 2026-11-27; see Levels), `kind` (conceptual, numeric or walkthrough), `question`, `modelAnswer`, `rubric` (points, each required or optional), `commonWrongAnswers` (answer and why), `numeric` (labeled values with unit and tolerance, so code can check them; null for non-numeric items), `ideas` (one or more Curriculum Graph Idea IDs, filled in by the curriculum pass below), `source` (guide card number, fundamentals flag, firms that reportedly asked it, interview round) and `review` (status draft, approved or needs-fix; the fields a model drafted; reviewer; notes). The content repo's README has the full shape.
- **Conversion:**
  1. A script converts the guide mechanically: question and answer copied as-is, Topic from the category tag, level from Basic/Advanced, source from the interview tags. Rerunning it keeps existing items untouched.
  2. A model pass drafts only the missing fields (kind, rubric, common wrong answers, numeric answers), records them in `review.drafted`, re-derives the numbers, and writes a note when the guide's answer looks wrong (`CHECK`) or depends on current data (`STALE RISK`).
  3. A validator checks the schema, Topics and levels against `content/topics.json`, and unique IDs.
  4. A reviewer with banking experience checks every item before it is approved.
- **First batch** (2026-11-24): 45 items, 5 per Topic, drafted in a Claude Code session. Status: the owner looked it over and approved the approach on 2026-11-24; banker review of each item is still needed.
- **Full drafting pass** (2026-11-24): the other 1,832 items were drafted in a Claude Code session rather than through the Batch API (the owner chose this; no API key needed). The same rules and examples were used, and every chunk passed the format checker. All 1,877 items now have drafted fields: 1,299 conceptual, 223 walkthrough, 355 numeric. 493 items have a CHECK note and 106 a STALE RISK note, listed in the content repo's `bank/review-flags.md`. `scripts/draft_batch.py` (Batch API) stays available for future reruns. Banker review of every item is still needed.
- **Curriculum pass** (2026-11-27, BUILD-PLAN CG1): builds the Ideas, Subtopics and prerequisite edges from the bank, tags every item with its Ideas, and re-levels every item by the Easy, Medium and Hard rubric. Banker review covers the new tags and Levels with the rest of each item.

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
