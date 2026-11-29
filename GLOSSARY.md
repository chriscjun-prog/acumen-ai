# Acumen AI

Interview prep for investment banking technicals, built on LearnHarness. Students study one Topic at a time, in Learn and Practice sessions.

## Language

### Study structure

**Topic**:
One of nine IB interview areas a student studies, such as Accounting, DCF or LBO, listed in `content/topics.json`. Each Topic has a card on the home page with Learn, Practice, the three Levels and a progress line, and holds a handful of Subtopics.
_Avoid_: Section, track, module

**Subtopic**:
A named group of related Ideas inside one Topic, such as Accounting · Working capital. Students see Subtopics on the graph page and in the round summary. They never see the Ideas inside.
_Avoid_: Idea, concept, chapter, node

**Level**:
One of three difficulty levels: Easy (the basic ideas and calculations), Medium (what a bulge-bracket interview asks) or Hard (an elite boutique interview, such as multi-step problems and hard calculations or concepts). Each Question Bank question has exactly one Level.
_Avoid_: Difficulty, tier, Basic, Advanced

**Mixed review**:
Practice across every Topic at once, starting with the student's weakest Ideas. It is not a Topic, can't be narrowed to one Level and has no Learn session. It replaced Free for all.
_Avoid_: Free for all, mixed mode, mock interview

**Learn session**:
A session in one Topic that probes for gaps and then teaches them, using LearnHarness's probe-then-teach flow.
_Avoid_: Lesson, teach session

**Practice session**:
One sitting with the student's deck, in a Topic, a Level, some Subtopics or Mixed review. The student answers cards, and the Practitioner grades and hints. It ends with Done for now. With no Question Bank loaded, or with the IB plugin off, it runs LearnHarness's model-posed problems instead and has End session. End session there runs a closing turn but leaves the session open (shipped behavior, owner to confirm; see DECISIONS, End session and Done for now).
_Avoid_: Drill, quiz

### Practice

**Card**:
One question in Practice: a Question Bank question or the student's own pasted question. It shows its Level and a tag that says why it is here. The student types, speaks or skips an answer, and the card flips to show the verdict.
_Avoid_: Flashcard, problem, item

**Deck**:
Every card one student can be served in a Practice session: the bank questions in its scope plus the student's own cards. Code orders it, and it never runs out.
_Avoid_: Queue, playlist, set

**Your question**:
A card made from a question the student pasted on Home or typed into a Practice draft, tagged "Your question". It joins their deck and comes back like any other card. It is never added to the Question Bank.
_Avoid_: Custom question, pasted card, own card (in student-facing text)

**Progress line**:
The line under each Topic name on Home, such as "142 / 380 cards · 12 to revisit". It counts the Topic's cards answered at least once, all its cards, and its returning Ideas.
_Avoid_: Score, stats

**Hint ladder**:
The three hints a card can give, each more specific than the last: a nudge, the first step, and a worked example with different numbers. The tutor writes all three with the first-miss grade, and the student opens them one at a time. A right answer that needed a hint brings its Ideas back.
_Avoid_: Clue, help

**Returning Idea**:
An Idea that comes back every day after a miss or a right answer that needed a hint, until the student answers it right with no hints on two later days, with no miss or hinted right answer between.
_Avoid_: Due item, review item

**Done for now**:
The button that ends a Practice session at any time and shows the round summary.
_Avoid_: End session (in Practice), quit

**Round summary**:
The short summary that ends a Practice session: the Subtopics that improved, and the Subtopics to revisit, each with a Learn this link. Code writes it from the session's answers. A session left open gets it on the next Home open or session start, and stays open.
_Avoid_: Recap, report, scorecard

**Learn this**:
The button that opens a Learn session with Ideas attached, named by their Subtopic. It sits on a flipped card, on each round summary row to revisit, and on a tapped Subtopic on the graph page.
_Avoid_: Learn these (the Recap's button), study this

**Practice this**:
The graph-page button that opens a Practice session on one Subtopic, or on several selected together. With several selected, it reads **Practice these**.
_Avoid_: Pick ideas

**Graph page**:
The IB plugin page that shows the whole curriculum by Subtopic, grouped by Topic. A Subtopic with nothing taught and no card answered is faint gray, and the rest show their Subtopic label.
_Avoid_: Canvas, knowledge map

**Subtopic label**:
How well a student holds a Subtopic, shown on the graph page. **Taught**: Learn taught it and no card on it has been answered. **Shaky**: one of its Ideas is returning. **Holding**: answered, nothing returning, not yet Solid. **Solid**: every Idea answered right with no hints on two different days, and nothing returning.
_Avoid_: Score, mastery, grade

**Recap**:
Historical. The model-written summary that ended a Practice session before Practice became cards, with Solid, Learn next and Careless sections. The round summary replaced it in card sessions, and BUILD-PLAN R1 (#35) removed it from every session. An older session's Recap shows as a collapsed plain tool row, and the version 1 Practice Record's Recaps still count as answers.
_Avoid_: Using it for the round summary

**Careless slip**:
A miss class: a mistake the student made once that does not reflect a gap. It is recorded on the answer, and like every miss it brings the card's Ideas back.
_Avoid_: Typo, minor error

**Execution slip**:
A miss class: the student picked the right idea but carried it out wrong. It is recorded on the answer, and like every miss it brings the card's Ideas back.
_Avoid_: Calculation error, careless slip

### Agents

**Prober**:
The agent that opens a Learn session by finding what the student does not yet know.

**Teacher**:
The agent that teaches a Learn session along a plan.

**Practitioner**:
The agent that grades and hints the cards in a Practice session, and answers chat on a flipped card.
_Avoid_: Practice agent, interviewer

### Content and knowledge

**Question Bank**:
Our own written IB technical questions, each with a model answer, a Level and one or more Ideas, served from our content server.
_Avoid_: Question set, curriculum

**Practice Record**:
One student's history of every card answer: the card, its Ideas, the result and the hints used, by day. The deck order, the returning Ideas, the Subtopic labels and the progress line all come from it.
_Avoid_: Mastery, mistake log, results store

**Idea**:
An internal tag that the deck schedules: one Curriculum Graph proposition that several bank questions share, or a short written label for a pasted question that matches none. A question can have several Ideas. Students never see Ideas.
_Avoid_: Concept, item, card, node

**Knowledge Graph**:
One student's graph of propositions and reasoning chains, shared across all Topics. It starts as the Curriculum Graph and grows with what their tutor teaches.
_Avoid_: Knowledge map, mastery map

**Curriculum Graph**:
Our pre-built graph of the IB curriculum, the same for every student, built from the Question Bank: Ideas grouped into Subtopics, with prerequisite edges between Ideas. It is delivered into each student's Knowledge Graph and never counts as taught.
_Avoid_: Seed graph, curriculum import

**Taught**:
A proposition at least one of the student's own sessions has contributed to. Only taught propositions count as known to the Prober; how well they are known lives in the Practice Record.
_Avoid_: Covered, learned, known

### Statement Flow

**Statement Flow**:
The in-session visual that shows a Scenario moving through the income statement, cash flow statement and balance sheet, one Accounting Event per step. Only the tutor opens it, in Learn sessions and model-posed Practice. A card does not show it yet.
_Avoid_: Three-statement visualizer, statement chart, flow-through chart

**Accounting Event**:
One entry in our code-defined library of transactions, such as a D&A charge, a debt issuance or a goodwill impairment, with fixed rules for how it moves each statement.
_Avoid_: Transaction, journal entry, change

**Scenario**:
An ordered list of Accounting Events, with amounts and assumptions, that the Statement Flow steps through. A Scenario can span several years.
_Avoid_: Example, case, question
