import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { runToolCall, type AgentTool } from "@earendil-works/pi-agent-core";
import { createFauxCore, fauxAssistantMessage, fauxToolCall, type AssistantMessage, type ToolCall } from "@earendil-works/pi-ai";
import type { ChatRecord, PluginBackendContext, PluginToolContext, PracticeCardFlip } from "../src/core/plugins.ts";
import { activate } from "../plugins/ib/src/backend.ts";
import type { Bank, BankItem } from "../plugins/ib/src/bank.ts";
import type { Curriculum } from "../plugins/ib/src/curriculum.ts";
import { CARD_TYPE, cardDeck, cardProblemType, cardTag, dayName, type CardDeckHost } from "../plugins/ib/src/cards.ts";
import type { DeckCard, NextCard } from "../plugins/ib/src/deck.ts";
import { CARD_INSTRUCTIONS, FLIPS, GRADE_CARD, gradeCardTool, type Attempt, type Verdict } from "../plugins/ib/src/grade-card.ts";
import { openRecord, type AnswerRow, type CardId, type IdeaId, type IsoDate } from "../plugins/ib/src/practice-record.ts";
import type { LevelId, TopicId } from "../plugins/ib/src/topics.ts";
import { autoRecap } from "../plugins/ib/src/auto-recap.ts";
import { RECAP_INSTRUCTIONS } from "../plugins/ib/src/recap.ts";
import { cardConclusionPair, cardPosePair, needsContinuation, newCardSessionMessage, newMessageId, practiceCardOf, type LhMessage } from "../src/core/native-messages.ts";
import { newPluginProblemSnapshot, preparePluginProblemType, validatePluginProblemInput } from "../src/core/plugin-problems.ts";
import { validatePluginSchema } from "../src/core/plugin-validation.ts";

const scratchDirs: string[] = [];
const scratch = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ib-cards-")); scratchDirs.push(dir); return dir; };
after(() => { for (const dir of scratchDirs) fs.rmSync(dir, { recursive: true, force: true }); });
process.env.LH_DATA_DIR = scratch();

const TODAY = "2026-11-27" as IsoDate;
const now = () => new Date(2026, 10, 27, 9);
const item = (id: string, ideas: string[], level = "easy"): BankItem => ({
	id, topic: "accounting" as TopicId, level: level as LevelId, kind: "numeric", question: `Question ${id}?`, modelAnswer: `Model answer ${id}.`,
	rubric: [{ point: "Tax saving", required: true }], commonWrongAnswers: [{ answer: "10", why: "Forgets tax." }], ideas: ideas as [IdeaId, ...IdeaId[]],
	numeric: [{ label: "Change", value: -7.5, unit: "$", tolerance: 0.01 }],
	source: { card: 1, fundamentals: false, reported: [], round: null }, review: { status: "draft", drafted: [], reviewer: null, notes: "" },
});
const bank: Bank = { items: [item("acc-0001", ["n_tax"]), item("acc-0002", ["n_wc"], "hard")], rejects: [] };
const curriculum = { version: 1, subtopics: [{ id: "accounting.tax", topic: "accounting", label: "Tax" }], ideas: [{ id: "n_tax", subtopic: "accounting.tax", name: "Tax shield", statement: "", prereqs: [] }], isIdeaId: () => true } as unknown as Curriculum;
const definition = preparePluginProblemType(cardProblemType);

function session(messages: LhMessage[], topic: string | undefined = "accounting"): ChatRecord {
	return { id: "chat_cards", title: "Accounting", createdAt: "", updatedAt: "", kind: "practice", topic, messages } as unknown as ChatRecord;
}
function fixture(items: readonly BankItem[] = bank.items, { mixed = false } = {}) {
	const at = (messages: LhMessage[]) => ({ ...session(messages), ...mixed && { topic: undefined } });
	const record = openRecord(scratch());
	let chat = at([]);
	const host: CardDeckHost = {
		record, now,
		learning: { getSession: () => chat }, taught: () => new Map(),
	};
	const deck = cardDeck(host, { curriculum, bank: { items, rejects: [] } });
	const pose = (card = deck.next({ chatId: chat.id })!) => {
		const accepted = validatePluginProblemInput(definition, { chatId: chat.id, input: card.input });
		assert.ok(accepted.ok, JSON.stringify(accepted));
		const snapshot = newPluginProblemSnapshot("ib", definition, accepted.value, `p${chat.messages.length}`);
		chat = at([...chat.messages, ...(chat.messages.length ? [] : [newCardSessionMessage()]), ...cardPosePair(snapshot, "pose_card", card.face)]);
		return { card, snapshot };
	};
	const answer = (problemId: string, text: string, hints = 0) => {
		chat = at([...chat.messages, {
			id: newMessageId(), role: "custom", customType: "plugin-problem-submission", display: true, content: "", timestamp: 0,
			details: { kind: "plugin-problem-submission", problemId, pluginId: "ib", typeId: CARD_TYPE, contractVersion: 1, submission: { answer: text, hints }, thinking: "", submittedAt: "" },
		}]);
	};
	const tool = () => gradeCardTool({ record, learning: host.learning, pluginId: "ib", now }, { chatId: chat.id, agent: "practice" } as PluginToolContext);
	const turn = async (...grades: unknown[]) => {
		const grading = tool(), results = [], messages: LhMessage[] = [];
		for (const raw of grades) {
			const id = `call_${newMessageId()}`;
			const call = raw === UNPARSEABLE
				? { type: "toolCall" as const, id, name: GRADE_CARD, arguments: {}, argumentsError: "Unexpected end of JSON input" }
				: { type: "toolCall" as const, id, name: GRADE_CARD, arguments: raw as ToolCall["arguments"] };
			const assistant = { id: newMessageId(), role: "assistant", content: [call], timestamp: 0 } as unknown as AssistantMessage;
			const outcome = await runToolCall(call, { tools: [grading as unknown as AgentTool], assistantMessage: assistant, context: { messages: [] } });
			const result = { ...outcome.result, isError: outcome.isError } as { content: { type: "text"; text: string }[]; details: unknown; isError: boolean; terminate?: boolean };
			results.push(result);
			messages.push(assistant as unknown as LhMessage,
				{ id: newMessageId(), role: "toolResult", toolCallId: id, toolName: GRADE_CARD, content: result.content, details: result.details, isError: result.isError, timestamp: 0 } as LhMessage);
		}
		chat = at([...chat.messages, ...messages]);
		return results;
	};
	const loop = async (...replies: AssistantMessage[]) => {
		const { createPracticeAgent } = await import("../src/agent/teacher-agent.ts");
		const faux = createFauxCore({});
		faux.setResponses(replies);
		const agent = createPracticeAgent({ chatId: chat.id } as never, { engine: { model: faux.getModel(), streamFn: faux.streamSimple }, messages: chat.messages, tools: { [GRADE_CARD]: tool() as unknown as AgentTool } });
		await agent.continue();
		chat = at([...chat.messages, ...agent.state.messages.slice(chat.messages.length).map(m => ({ id: newMessageId(), ...m }) as LhMessage)]);
		return faux.state.callCount;
	};
	const conclude = (problemId: string) => { chat = at([...chat.messages, ...cardConclusionPair(`call_card_${problemId}`, "movedOn", "done")]); };
	return { record, deck, pose, answer, turn, loop, conclude, rows: () => record.read().answers, chat: () => chat };
}

const UNPARSEABLE = Symbol("arguments that are not JSON");
const unparseableReply = () => fauxAssistantMessage([{ type: "toolCall", id: `call_${newMessageId()}`, name: GRADE_CARD, arguments: {}, argumentsError: "Unexpected end of JSON input" }], { stopReason: "toolUse" });
const truncatedReply = () => fauxAssistantMessage([fauxToolCall(GRADE_CARD, { verdict: "right", line: "Right." })], { stopReason: "length" });
const gradeReply = (...raws: ToolCall["arguments"][]) => fauxAssistantMessage(raws.map(raw => fauxToolCall(GRADE_CARD, raw)), { stopReason: "toolUse" });

const flipOf = (result: { details: unknown }) => (result.details as { cardFlip?: PracticeCardFlip }).cardFlip;
const problemsOf = (result: { details: unknown }) => (result.details as { problems?: string[] }).problems ?? [];
const miss = { line: "The tax saving is missing.", missClass: "execution", hints: ["Look at the tax line.", "Tax falls by 25% of the expense.", "Example: 8 of depreciation saves 2 of tax."] };
const quote = (text: string) => ({ numeric: [{ label: "Change", quote: text, sign: "negative" }] });

describe("the flip table", () => {
	const table: Array<[Attempt, Verdict, PracticeCardFlip["state"]]> = [
		[1, "right", "right"], [1, "partly", "retry"], [1, "wrong", "retry"],
		[2, "right", "right"], [2, "partly", "wrong-again"], [2, "wrong", "wrong-again"],
	];
	for (const [attempt, verdict, state] of table) it(`try ${attempt}, ${verdict}: ${state}`, () => assert.equal(FLIPS[attempt][verdict], state));
});

describe("grading a card", () => {
	it("right on the first try writes a right row with no hints", async () => {
		const f = fixture();
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "-7.5");
		const [result] = await f.turn({ verdict: "right", line: "Right: the tax saving offsets a quarter.", ...quote("-7.5") });
		assert.deepEqual(flipOf(result!), { state: "right", line: "Right: the tax saving offsets a quarter." });
		assert.deepEqual(f.rows().map(r => [r.id, r.result, r.hints]), [[`chat_cards:${snapshot.problemId}`, "right", 0]]);
	});

	it("wrong flips to a retry with the hints, then wrong again shows the misconception, on one row", async () => {
		const f = fixture();
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "-10");
		const [first] = await f.turn({ verdict: "wrong", ...miss, missedIdeas: ["n_tax"] });
		assert.deepEqual(flipOf(first!), { state: "retry", line: miss.line, hints: miss.hints });
		assert.deepEqual(f.rows().map(r => [r.result, r.hints]), [["missed", 1]], "the first flip already counts, so leaving loses nothing");
		f.answer(snapshot.problemId, "-12", 3);
		const [second] = await f.turn({ verdict: "partly", line: "Still no tax.", missClass: "structural", misconception: "Depreciation is a cash cost." });
		assert.deepEqual(flipOf(second!), { state: "wrong-again", line: "Still no tax.", misconception: "Depreciation is a cash cost." });
		const [row] = f.rows();
		assert.deepEqual([f.rows().length, row!.result, row!.hints, (row as Extract<AnswerRow, { result: "missed" }>).missClass], [1, "missed", 3, "structural"]);
	});

	it("right on the retry is a hinted row with the hints opened and the first miss's class", async () => {
		const f = fixture();
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "-10");
		await f.turn({ verdict: "wrong", ...miss, missedIdeas: ["n_tax"] });
		f.answer(snapshot.problemId, "-7.5", 2);
		const [result] = await f.turn({ verdict: "right", line: "Right this time.", ...quote("-7.5") });
		assert.equal(flipOf(result!)?.state, "right");
		const row = f.rows()[0] as Extract<AnswerRow, { result: "hinted" }>;
		assert.deepEqual([row.result, row.hints, row.missClass, row.missedIdeas], ["hinted", 2, "execution", ["n_tax"]]);
	});

	it("refuses a card that is not active, a done card, and a second grade for one answer", async () => {
		const f = fixture();
		assert.match(problemsOf((await f.turn({ verdict: "right", line: "x" }))[0]!).join(), /no card is active/);
		const { snapshot } = f.pose();
		assert.match(problemsOf((await f.turn({ verdict: "right", line: "x" }))[0]!).join(), /no answer is waiting/);
		f.answer(snapshot.problemId, "-7.5");
		const [graded, again] = await f.turn({ verdict: "right", line: "Right.", ...quote("-7.5") }, { verdict: "right", line: "Right again.", ...quote("-7.5") });
		assert.equal(flipOf(graded!)?.state, "right");
		assert.match(problemsOf(again!).join(), /already done/);
		f.answer(snapshot.problemId, "-7.5");
		assert.match(problemsOf((await f.turn({ verdict: "right", line: "x" }))[0]!).join(), /already done/);
		f.conclude(snapshot.problemId);
		assert.match(problemsOf((await f.turn({ verdict: "right", line: "x" }))[0]!).join(), /no card is active/);
		assert.equal(f.rows().length, 1);
	});

	it("keeps the Ideas the first try missed when the retry misses others", async () => {
		const f = fixture([item("acc-0005", ["n_tax", "n_wc"])]);
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "-10");
		await f.turn({ verdict: "wrong", ...miss, missedIdeas: ["n_tax"] });
		f.answer(snapshot.problemId, "-12", 2);
		await f.turn({ verdict: "wrong", line: "Still off.", missClass: "execution", missedIdeas: ["n_wc"] });
		assert.deepEqual((f.rows()[0] as Extract<AnswerRow, { result: "missed" }>).missedIdeas.toSorted(), ["n_tax", "n_wc"]);
	});

	it("a miss on every Idea at either try stays a miss on every Idea", async () => {
		const f = fixture([item("acc-0005", ["n_tax", "n_wc"])]);
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "-10");
		await f.turn({ verdict: "wrong", ...miss });
		f.answer(snapshot.problemId, "-12", 2);
		await f.turn({ verdict: "wrong", line: "Still off.", missClass: "execution", missedIdeas: ["n_wc"] });
		assert.deepEqual((f.rows()[0] as Extract<AnswerRow, { result: "missed" }>).missedIdeas, []);
	});

	it("on a numeric card, right needs code to grade every value right, and each value is graded once per answer", async () => {
		const f = fixture();
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "net income falls by $10");
		const [claimed, requoted, graded] = await f.turn(
			{ verdict: "right", line: "Right.", ...quote("falls by $10") },
			{ verdict: "right", line: "Right.", ...quote("falls by $7.50") },
			{ verdict: "wrong", ...miss },
		);
		assert.match(problemsOf(claimed!).join(), /Change: wrong\. "falls by \$10" reads as -10/);
		assert.match(problemsOf(requoted!).join(), /Change: wrong\. "falls by \$10" reads as -10/, "the first grade of this answer stands");
		assert.equal(flipOf(graded!)?.state, "retry");
		assert.deepEqual(f.rows().map(r => r.result), ["missed"]);
	});

	it("a later turn on the same answer keeps code's first grade of each value, and a new answer is graded afresh", async () => {
		const f = fixture();
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "net income rises by $7.50");
		const [claimed] = await f.turn({ verdict: "right", line: "Right.", numeric: [{ label: "Change", quote: "rises by $7.50", sign: "positive" }] });
		assert.match(problemsOf(claimed!).join(), /Change: wrong\. "rises by \$7\.50" reads as 7\.5/);
		const [flipped] = await f.turn({ verdict: "right", line: "Right.", numeric: [{ label: "Change", quote: "rises by $7.50", sign: "negative" }] });
		assert.match(problemsOf(flipped!).join(), /Change: wrong\. "rises by \$7\.50" reads as 7\.5/, "the first turn's grade of this answer stands");
		assert.equal(f.rows().length, 0);
		f.answer(snapshot.problemId, "net income falls by $7.50");
		const [fresh] = await f.turn({ verdict: "right", line: "Right.", ...quote("falls by $7.50") });
		assert.equal(flipOf(fresh!)?.state, "right");
	});

	it("ends the turn with the card ungraded after three refused calls", async () => {
		const f = fixture();
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "it falls by $7.50");
		const results = await f.turn(...Array.from({ length: 3 }, () => ({ verdict: "right", line: "Right." })));
		assert.deepEqual(results.map(r => !!r.isError), [true, true, true]);
		assert.deepEqual(results.map(r => r.terminate === true), [false, false, true]);
		assert.equal(f.rows().length, 0);
		assert.equal(needsContinuation(f.chat().messages), false, "a reopen does not grade it again on its own");
		assert.equal(practiceCardOf(f.chat().messages)?.phase.kind, "grading");
		f.answer(snapshot.problemId, "it falls by $7.50 net");
		const [next] = await f.turn({ verdict: "right", line: "Right.", ...quote("falls by $7.50") });
		assert.equal(flipOf(next!)?.state, "right", "a new answer is graded");
	});

	it("a later turn on a stopped answer, as a second tab starts, stops at once and writes nothing", async () => {
		const f = fixture();
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "net income rises by $7.50");
		await f.turn(...Array.from({ length: 3 }, () => ({ verdict: "right", line: "Right.", numeric: [{ label: "Change", quote: "rises by $7.50", sign: "positive" }] })));
		const [flipped, graded] = await f.turn(
			{ verdict: "right", line: "Right.", numeric: [{ label: "Change", quote: "rises by $7.50", sign: "negative" }] },
			{ verdict: "wrong", ...miss },
		);
		assert.deepEqual([flipped, graded].map(r => [r!.terminate === true, (r!.details as { cardUngraded?: boolean }).cardUngraded]), [[true, true], [true, true]]);
		assert.equal(f.rows().length, 0, "no row the learner did not answer for");
		assert.equal(needsContinuation(f.chat().messages), false);
	});

	it("counts refusals per answer, so a turn after an abort gets only what the answer has left", async () => {
		const f = fixture();
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "net income rises by $7.50");
		await f.turn({ verdict: "right", line: "Right.", numeric: [{ label: "Change", quote: "rises by $7.50", sign: "positive" }] });
		assert.equal(needsContinuation(f.chat().messages), true, "an aborted turn is continued on reopen");
		const results = await f.turn({ verdict: "right", line: "Right.", numeric: [{ label: "Change", quote: "$7.50", sign: "positive" }] }, { verdict: "right", line: "Right." }, { verdict: "wrong", ...miss });
		assert.deepEqual(results.map(r => r.terminate === true), [false, true, true], "the answer's third refusal is the stop");
		assert.equal(f.rows().length, 0);
	});

	it("keeps code's grades for an answer sent again word for word, so a flipped sign gets nothing new", async () => {
		const f = fixture();
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "net income rises by $7.50");
		await f.turn(...Array.from({ length: 3 }, () => ({ verdict: "right", line: "Right.", numeric: [{ label: "Change", quote: "rises by $7.50", sign: "positive" }] })));
		f.answer(snapshot.problemId, "net income  rises by $7.50 ");
		const [flipped, graded] = await f.turn({ verdict: "right", line: "Right.", numeric: [{ label: "Change", quote: "rises by $7.50", sign: "negative" }] }, { verdict: "wrong", ...miss });
		assert.match(problemsOf(flipped!).join(), /Change: wrong\. "rises by \$7\.50" reads as 7\.5/, "the same answer keeps its first grade");
		assert.equal(flipOf(graded!)?.state, "retry", "the same answer is graded again, on its first grades");
		assert.deepEqual(f.rows().map(r => r.result), ["missed"]);
	});

	it("counts calls that are not JSON and calls cut off at the length limit, and stops every call after the cap", async () => {
		const f = fixture();
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "it falls by $7.50");
		await f.turn(UNPARSEABLE, UNPARSEABLE);
		assert.equal(await f.loop(truncatedReply(), gradeReply({ verdict: "right", line: "Right.", ...quote("falls by $7.50") })), 1, "the truncated batch is the answer's third refusal");
		assert.equal(needsContinuation(f.chat().messages), false);
		const [after] = await f.turn({ verdict: "right", line: "Right.", ...quote("falls by $7.50") });
		assert.equal((after!.details as { cardUngraded?: boolean }).cardUngraded, true);
		assert.equal(f.rows().length, 0);
	});

	it("ends a run of calls that are not JSON, or are cut off, at the cap", async () => {
		for (const reply of [unparseableReply, truncatedReply]) {
			const f = fixture();
			const { snapshot } = f.pose();
			f.answer(snapshot.problemId, "it falls by $7.50");
			assert.equal(await f.loop(...Array.from({ length: 10 }, reply)), 3);
			assert.equal(needsContinuation(f.chat().messages), false);
			assert.equal(await f.loop(...Array.from({ length: 10 }, reply)), 1, "a turn on the stopped answer ends after one reply");
			assert.equal(f.rows().length, 0);
		}
	});

	it("stops a valid call that follows the answer's third failure in its own batch, after cut-off replies", async () => {
		const f = fixture();
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "it falls by $10");
		assert.equal(await f.loop(truncatedReply(), truncatedReply(), gradeReply({ verdict: "right", line: "Right." }, { verdict: "wrong", ...miss }), gradeReply({ verdict: "wrong", ...miss })), 3);
		assert.equal(f.rows().length, 0, "no fourth call grades the answer");
		assert.equal(practiceCardOf(f.chat().messages)?.phase.kind, "grading");
	});

	it("counts calls the schema refuses, so a run of malformed calls ends too", async () => {
		const f = fixture();
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "it falls by $7.50");
		const results = await f.turn(...Array.from({ length: 4 }, () => ({ verdict: "right", ...quote("falls by $7.50") })));
		assert.deepEqual(results.map(r => r.isError), [true, true, true, true]);
		assert.deepEqual(results.map(r => r.terminate === true), [false, false, false, true]);
		assert.equal((results[3]!.details as { cardUngraded?: boolean }).cardUngraded, true);
		assert.equal(f.rows().length, 0);
	});

	it("a call after the turn's stop writes no grade", async () => {
		const f = fixture();
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "it falls by $7.50");
		const results = await f.turn(...Array.from({ length: 3 }, () => ({ verdict: "right", line: "Right." })), { verdict: "right", line: "Right.", ...quote("falls by $7.50") });
		assert.deepEqual(results.map(r => r.terminate === true), [false, false, true, true]);
		assert.equal(flipOf(results[3]!), undefined);
		assert.equal(f.rows().length, 0);
	});

	it("on a numeric card, right with no quote is refused, and a verified quote of the right number is right", async () => {
		const f = fixture();
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "it falls by $7.50");
		const [bare, quoted] = await f.turn({ verdict: "right", line: "Right." }, { verdict: "right", line: "Right.", ...quote("falls by $7.50") });
		assert.match(problemsOf(bare!).join(), /Change: unclear/);
		assert.equal(flipOf(quoted!)?.state, "right");
	});

	it("leaves a card whose numbers follow the guide to the tutor's verdict", async () => {
		const f = fixture([{ ...item("acc-0009", ["n_tax"]), numeric: [{ label: "Change (per guide)", value: -7.5, unit: "$", tolerance: 0.01 }] } as BankItem]);
		const { snapshot } = f.pose();
		f.answer(snapshot.problemId, "-10");
		const [result] = await f.turn({ verdict: "right", line: "Right against the rubric." });
		assert.equal(flipOf(result!)?.state, "right");
	});

	const bad: Array<[string, unknown, RegExp]> = [
		["a first miss with no hints", { verdict: "wrong", line: "No.", missClass: "cue" }, /three hints/],
		["a miss with no miss class", { ...miss, verdict: "partly", missClass: undefined }, /missClass/],
		["a structural miss with no misconception", { ...miss, verdict: "wrong", missClass: "structural" }, /misconception/],
		["an Idea the card does not carry", { ...miss, verdict: "wrong", missedIdeas: ["n_other"] }, /n_other is not an Idea of this card \(n_tax\)/],
		["a right answer with a miss class", { verdict: "right", line: "Yes.", missClass: "cue" }, /only the verdict, the line and its numbers/],
	];
	for (const [what, raw, message] of bad) {
		it(`refuses ${what} and writes nothing`, async () => {
			const f = fixture();
			const { snapshot } = f.pose();
			f.answer(snapshot.problemId, "-10");
			assert.match(problemsOf((await f.turn(raw))[0]!).join(), message);
			assert.equal(f.rows().length, 0);
		});
	}
});

describe("the deck the host poses from", () => {
	it("poses the bank's question with its model answer and rubric, and a face with the Level, tag, progress and Learn this", () => {
		const f = fixture();
		const { card } = f.pose();
		assert.equal(card.input.statement, "Question acc-0001?");
		assert.equal(card.input.modelSolution, "Model answer acc-0001.");
		assert.deepEqual((card.input.payload as { ideas: unknown }).ideas, [{ id: "n_tax", name: "Tax shield" }]);
		assert.deepEqual(card.face, {
			tags: ["Easy", "From the bank · Accounting"], progress: { done: 0, total: 2 },
			learn: { topic: "accounting", propositions: ["n_tax"], label: "Accounting · Tax" },
		});
	});

	it("Skip writes one skipped row, and skipping a retry keeps the first try's miss", async () => {
		const f = fixture();
		const first = f.pose();
		f.deck.skip({ chatId: "chat_cards", problemId: first.snapshot.problemId, input: first.snapshot.input });
		f.deck.skip({ chatId: "chat_cards", problemId: first.snapshot.problemId, input: first.snapshot.input });
		assert.deepEqual(f.rows().map(r => r.result), ["skipped"]);
		f.conclude(first.snapshot.problemId);
		const second = f.pose();
		f.answer(second.snapshot.problemId, "-10");
		await f.turn({ verdict: "wrong", ...miss });
		f.deck.skip({ chatId: "chat_cards", problemId: second.snapshot.problemId, input: second.snapshot.input });
		assert.deepEqual(f.rows().map(r => r.result), ["skipped", "missed"]);
	});

	it("a session narrowed to a Level poses only that Level's cards, and its progress counts only them", () => {
		const chat = { ...session([]), level: "hard" } as ChatRecord;
		const deck = cardDeck({ record: openRecord(scratch()), now, learning: { getSession: () => chat }, taught: () => new Map() }, { curriculum, bank });
		const card = deck.next({ chatId: chat.id })!;
		assert.equal((card.input.payload as { card: string }).card, "acc-0002");
		assert.deepEqual(card.face, { tags: ["Hard", "From the bank · Accounting"], progress: { done: 0, total: 1 } });
	});

	it("a session narrowed to Subtopics poses only their cards, and its progress counts only them", () => {
		const chat = { ...session([]), subtopics: ["accounting.tax"] } as ChatRecord;
		const deck = cardDeck({ record: openRecord(scratch()), now, learning: { getSession: () => chat }, taught: () => new Map() }, { curriculum, bank });
		const card = deck.next({ chatId: chat.id })!;
		assert.equal((card.input.payload as { card: string }).card, "acc-0001");
		assert.deepEqual(card.face.progress, { done: 0, total: 1 });
		assert.equal(deck.graphView, "graph", "Home links to the deck's knowledge graph page");
	});

	const card = (own = false): DeckCard => ({ id: "acc-0001" as CardId, topic: "accounting" as TopicId, level: "easy" as LevelId, ideas: ["n_tax" as IdeaId], own });
	const tags: Array<[string, NextCard, "topic" | "mixed", string]> = [
		["a new bank card", { card: card(), reason: { group: "unseen" } }, "topic", "From the bank · Accounting"],
		["Mixed review", { card: card(), reason: { group: "weakest", idea: "n_tax" as IdeaId } }, "mixed", "Mixed review"],
		["a miss this week", { card: card(), reason: { group: "due", idea: "n_tax" as IdeaId, cause: { result: "missed", day: "2026-11-24" as IsoDate, card: null } } }, "topic", "You missed this on Tue"],
		["an older miss", { card: card(), reason: { group: "due", idea: "n_tax" as IdeaId, cause: { result: "missed", day: "2026-11-03" as IsoDate, card: null } } }, "mixed", "You missed this on Nov 3"],
		["a right answer that needed a hint", { card: card(), reason: { group: "due", idea: "n_tax" as IdeaId, cause: { result: "hinted", day: "2026-11-26" as IsoDate, card: null } } }, "topic", "You used a hint on Thu"],
		["a skip", { card: card(), reason: { group: "skipped", day: "2026-11-26" as IsoDate } }, "topic", "You skipped this"],
		["the student's own card", { card: card(true), reason: { group: "unseen" } }, "topic", "Your question"],
	];
	for (const [what, next, scope, tag] of tags) {
		it(`tags ${what} "${tag}"`, () => assert.equal(cardTag(next, scope === "mixed" ? { kind: "mixed" } : { kind: "topic", topic: "accounting" as TopicId }, TODAY), tag));
	}

	it("names a weekday up to six days back and a date before that", () => {
		assert.deepEqual(["2026-11-26", "2026-11-21", "2026-11-20"].map(day => dayName(day as IsoDate, TODAY)), ["Thu", "Sat", "Nov 20"]);
	});


	it("takes card submissions, and a blank answer is refused", () => {
		validatePluginSchema(cardProblemType.problemSchema);
		assert.deepEqual(cardProblemType.validateSubmission({ submission: { answer: "  ", hints: 0 } }), ["Type or say an answer first."]);
		assert.equal(cardProblemType.validateSubmission({ submission: { answer: "-7.5", hints: 0 } }), undefined);
	});
});

describe("a question the learner pasted", () => {
	const ideas = [
		{ id: "n_tax", subtopic: "accounting.tax", name: "Tax shield", statement: "Depreciation lowers taxes by the tax rate.", prereqs: [] },
		{ id: "n_wc", subtopic: "accounting.wc", name: "Working capital", statement: "Inventory growth uses cash.", prereqs: [] },
	];
	const filedCurriculum = { ...curriculum, subtopics: [{ id: "accounting.tax", topic: "accounting", label: "Tax" }, { id: "accounting.wc", topic: "accounting", label: "Working capital" }], ideas } as unknown as Curriculum;
	const asked = (id: string, ideaIds: string[], question: string) => ({ ...item(id, ideaIds), kind: "conceptual", numeric: null, question }) as BankItem;
	const items = [
		asked("acc-0001", ["n_tax"], "How does more depreciation lower the taxes a company pays?"),
		asked("acc-0002", ["n_wc"], "Why does an inventory build use cash from operations?"),
		asked("acc-0003", ["n_tax"], "Walk through the depreciation tax shield on the cash flow statement."),
	];
	const QUESTION = "How does depreciation lower the taxes a company pays?";
	function pasted(on = now) {
		const record = openRecord(scratch());
		const chats = new Map<string, ChatRecord>();
		const deckOn = (when: () => Date) => cardDeck({ record, now: when, learning: { getSession: id => chats.get(id) ?? null }, taught: () => new Map() }, { curriculum: filedCurriculum, bank: { items, rejects: [] } });
		const open = (id: string, topic?: string) => { chats.set(id, { ...session([], topic), id }); return id; };
		return { record, deck: deckOn(on), deckOn, open };
	}

	it("becomes a card tagged Your question in the Topic of its main Idea, with Learn this on its Ideas, and counts in that Topic's progress", () => {
		const p = pasted();
		assert.equal(p.deck.questionTopic(QUESTION), "accounting");
		const card = p.deck.addQuestion({ chatId: p.open("chat_paste", "accounting"), question: `  ${QUESTION} ` })!;
		assert.equal(card.input.statement, QUESTION);
		assert.match(card.input.modelSolution, /No model answer/);
		assert.deepEqual(card.face, {
			tags: ["Easy", "Your question"], progress: { done: 0, total: 4 },
			learn: { topic: "accounting", propositions: ["n_tax"], label: "Accounting · Tax" },
		});
		const [own] = p.record.read().cards;
		assert.deepEqual([own!.id, own!.session, own!.topic, own!.ideas[0], own!.question], ["own:chat_paste", "chat_paste", "accounting", "n_tax", QUESTION]);
		const mixed = p.deck.next({ chatId: p.open("chat_mixed") })!;
		assert.equal(mixed.face.progress!.total, 4, "Mixed review counts it too");
	});

	it("pasted again, in any spacing or case, is the same card", () => {
		const p = pasted();
		p.deck.addQuestion({ chatId: p.open("chat_a", "accounting"), question: QUESTION });
		const again = p.deck.addQuestion({ chatId: p.open("chat_b", "accounting"), question: QUESTION.toUpperCase().replace(/ /g, "  ") })!;
		assert.equal((again.input.payload as { card: string }).card, "own:chat_a");
		assert.equal(p.record.read().cards.length, 1);
	});

	it("pasted again after the bank changed, stays in its first Topic, so the session and its card agree", () => {
		const p = pasted();
		p.deck.addQuestion({ chatId: p.open("chat_a", "accounting"), question: QUESTION });
		const moved = { ...curriculum, subtopics: [{ id: "dcf.taxes", topic: "dcf", label: "Taxes" }], ideas: [{ id: "n_dcf_tax", subtopic: "dcf.taxes", name: "Taxes in free cash flow", statement: "Depreciation lowers the taxes a company pays.", prereqs: [] }] } as unknown as Curriculum;
		const chats = new Map<string, ChatRecord>([["chat_b", { ...session([], "accounting"), id: "chat_b" }]]);
		const updated = cardDeck({ record: p.record, now, learning: { getSession: id => chats.get(id) ?? null }, taught: () => new Map() },
			{ curriculum: moved, bank: { items: [{ ...asked("dcf-0001", ["n_dcf_tax"], QUESTION), topic: "dcf" as TopicId }], rejects: [] } });
		assert.equal(updated.questionTopic(QUESTION), "accounting");
		const again = updated.addQuestion({ chatId: "chat_b", question: QUESTION })!;
		assert.deepEqual([(again.input.payload as { card: string }).card, p.record.read().cards.length], ["own:chat_a", 1]);
	});

	it("two pastes that match no Idea and open with the same words are two Ideas, so each comes back as itself", () => {
		const p = pasted();
		const opening = "What do you remember most about how a company pays its taxes, growing up";
		const ideaOf = (card: { input: { payload: unknown } }) => (card.input.payload as { ideas: { id: string }[] }).ideas[0]!.id;
		const first = ideaOf(p.deck.addQuestion({ chatId: p.open("chat_a", "accounting"), question: `${opening} in a family business near the coast?` })!);
		const second = ideaOf(p.deck.addQuestion({ chatId: p.open("chat_b", "accounting"), question: `${opening} in a city apartment?` })!);
		assert.match(first, /^label:/);
		assert.match(second, /^label:/);
		assert.notEqual(first, second);
	});

	it("is refused, and nothing is kept, when no bank question shares a word with it", () => {
		const p = pasted();
		assert.equal(p.deck.questionTopic("Explain photosynthesis."), null);
		assert.equal(p.deck.addQuestion({ chatId: p.open("chat_paste", "accounting"), question: "Explain photosynthesis." }), null);
		assert.deepEqual(p.record.read().cards, []);
	});

	it("missed twice, its Idea comes back the next day on another bank question, or as itself when it matched none", async () => {
		const p = pasted();
		const chatId = p.open("chat_paste", "accounting");
		const missOwn = (question: string) => {
			const card = p.deck.addQuestion({ chatId, question })!;
			const payload = card.input.payload as { card: CardId; ideas: { id: IdeaId }[]; topic: TopicId };
			p.record.append({ answer: { id: `${chatId}:${payload.card}`, session: chatId, card: payload.card, ideas: payload.ideas.map(i => i.id), topic: payload.topic, day: TODAY, result: "missed", hints: 3, missClass: "execution", missedIdeas: [] } });
		};
		missOwn(QUESTION);
		const tomorrow = p.deckOn(() => new Date(2026, 10, 28, 9));
		const back = tomorrow.next({ chatId: p.open("chat_tomorrow", "accounting") })!;
		assert.equal((back.input.payload as { ideas: { id: string }[] }).ideas[0]!.id, "n_tax");
		assert.notEqual((back.input.payload as { card: string }).card, "own:chat_paste", "another bank question on the same Idea");
		assert.equal(back.face.tags[1], "You missed this on Fri");

		const label = pasted();
		const labelChat = label.open("chat_label", "accounting");
		const odd = "What do you remember most about how a company pays its taxes, growing up in a family business near the coast?";
		const card = label.deck.addQuestion({ chatId: labelChat, question: odd })!;
		const payload = card.input.payload as { card: CardId; ideas: { id: IdeaId }[]; topic: TopicId };
		assert.match(payload.ideas[0]!.id, /^label:/, "it matched no Idea");
		label.record.append({ answer: { id: `${labelChat}:1`, session: labelChat, card: payload.card, ideas: payload.ideas.map(i => i.id), topic: payload.topic, day: TODAY, result: "missed", hints: 3, missClass: "execution", missedIdeas: [] } });
		const itself = label.deckOn(() => new Date(2026, 10, 28, 9)).next({ chatId: label.open("chat_next", "accounting") })!;
		assert.deepEqual([(itself.input.payload as { card: string }).card, itself.face.tags[1]], ["own:chat_label", "You missed this on Fri"]);
	});
});

describe("grading the learner's own question", () => {
	it("the reveal takes the tutor's worked answer, which a bank card never does", async () => {
		const f = fixture();
		const bankCard = f.pose();
		f.answer(bankCard.snapshot.problemId, "-10");
		await f.turn({ verdict: "wrong", ...miss });
		f.answer(bankCard.snapshot.problemId, "-12", 1);
		const [refused] = await f.turn({ verdict: "wrong", line: "Still no tax.", missClass: "execution", answer: "Net income falls by 7.5." });
		assert.match(problemsOf(refused!).join(), /only the learner's own question/);
		f.conclude(bankCard.snapshot.problemId);

		const { snapshot } = f.pose(f.deck.addQuestion({ chatId: "chat_cards", question: "Question acc-0001 about the tax line?" })!);
		assert.equal((snapshot.input.payload as { card: string }).card, "own:chat_cards");
		f.answer(snapshot.problemId, "It raises taxes.");
		const [early] = await f.turn({ verdict: "wrong", ...miss, answer: "Too early." });
		assert.match(problemsOf(early!).join(), /only the learner's own question, after a second answer/);
		const [retry] = await f.turn({ verdict: "wrong", ...miss });
		assert.equal(flipOf(retry!)?.state, "retry");
		f.answer(snapshot.problemId, "It still raises taxes.", 1);
		const [missing] = await f.turn({ verdict: "wrong", line: "Taxes fall.", missClass: "execution" });
		assert.match(problemsOf(missing!).join(), /shows your worked answer/);
		const worked = "Depreciation is deductible, so taxable income and taxes fall by depreciation times the tax rate.";
		const [revealed] = await f.turn({ verdict: "wrong", line: "Taxes fall.", missClass: "execution", answer: worked });
		assert.deepEqual(flipOf(revealed!), { state: "wrong-again", line: "Taxes fall.", misconception: null, answer: worked });
	});

	it("gets the same cap of three refused calls per answer, and one grade per answer", async () => {
		const f = fixture();
		const { snapshot } = f.pose(f.deck.addQuestion({ chatId: "chat_cards", question: "Question acc-0001 about the tax line?" })!);
		f.answer(snapshot.problemId, "It raises taxes.");
		const capped = await f.turn(...Array.from({ length: 3 }, () => ({ verdict: "wrong", ...miss, answer: "Too early." })));
		assert.deepEqual(capped.map(r => r.terminate === true), [false, false, true]);
		assert.equal(needsContinuation(f.chat().messages), false);
		assert.equal(f.rows().length, 0);
		f.answer(snapshot.problemId, "It raises taxes, I think.");
		const [retry, again] = await f.turn({ verdict: "wrong", ...miss }, { verdict: "wrong", ...miss });
		assert.equal(flipOf(retry!)?.state, "retry");
		assert.match(problemsOf(again!).join(), /no answer is waiting/);
		f.answer(snapshot.problemId, "It still raises taxes.", 1);
		const noWorked = await f.turn(...Array.from({ length: 3 }, () => ({ verdict: "wrong", line: "Taxes fall.", missClass: "execution" })));
		assert.deepEqual(noWorked.map(r => r.terminate === true), [false, false, true], "the second answer has its own three");
		assert.deepEqual(f.rows().map(r => r.result), ["missed"]);
	});
});

describe("a Mixed review card", () => {
	it("keeps code's first grade of each number for the answer, and stops at the same cap", async () => {
		const f = fixture(bank.items, { mixed: true });
		const { card, snapshot } = f.pose();
		assert.equal(card.face.tags[1], "Mixed review");
		f.answer(snapshot.problemId, "net income rises by $7.50");
		const claim = (sign: string) => ({ verdict: "right", line: "Right.", numeric: [{ label: "Change", quote: "rises by $7.50", sign }] });
		const [first] = await f.turn(claim("positive"));
		const [flipped, last] = await f.turn(claim("negative"), claim("negative"));
		for (const r of [first, flipped, last]) assert.match(problemsOf(r!).join(), /Change: wrong\. "rises by \$7\.50" reads as 7\.5/);
		assert.deepEqual([flipped, last].map(r => r!.terminate === true), [false, true]);
		assert.equal(needsContinuation(f.chat().messages), false);
		assert.equal(f.rows().length, 0);
		f.answer(snapshot.problemId, "net income falls by $7.50");
		const [fresh] = await f.turn({ verdict: "right", line: "Right.", ...quote("falls by $7.50") });
		assert.equal(flipOf(fresh!)?.state, "right");
	});
});

describe("plugin activation", () => {
	function activateWith(contentDir: string | undefined, chat: ChatRecord | null) {
		const registered = { instructions: [] as string[], tools: [] as string[], types: [] as string[], decks: [] as string[], lines: [] as Record<string, string>[], calls: [] as string[] };
		const previous = process.env.LH_CONTENT_DIR;
		if (contentDir) process.env.LH_CONTENT_DIR = contentDir; else delete process.env.LH_CONTENT_DIR;
		const info = console.info, warn = console.warn;
		console.info = console.warn = () => {};
		try {
			activate({
				manifest: { id: "ib" }, dataDirectory: scratch(),
				learning: { getSession: () => chat, graph: () => ({ propositions: [] }), listSessions: () => [] },
				endSession() {},
				registerInstructions(c: { agents: string[]; text: string; when?: (context: PluginToolContext) => boolean }) {
					if (c.agents.includes("practice") && (c.when?.({ chatId: "chat_cards", agent: "practice" }) ?? true)) registered.instructions.push(c.text);
					return () => {};
				},
				registerTools(c: { agents: string[]; create: (context: PluginToolContext) => { name: string }[] }) {
					if (c.agents.includes("practice")) registered.tools.push(...c.create({ chatId: "chat_cards", agent: "practice" }).map(t => t.name));
					return () => {};
				},
				registerProblemType(d: { id: string }) { registered.types.push(d.id); return () => {}; },
				registerPracticeDeck(d: { typeId: string }) { registered.decks.push(d.typeId); return () => {}; },
				registerTopicLines(p: { lines: (ids: string[]) => Record<string, string> }) { registered.lines.push(p.lines(["accounting", "dcf"])); return () => {}; },
				handle: (name: string) => { registered.calls.push(name); return () => {}; },
				events: { on: () => () => {} },
				beforeStop() {},
				cleanup() {},
			} as unknown as PluginBackendContext);
		} finally {
			console.info = info; console.warn = warn;
			if (previous === undefined) delete process.env.LH_CONTENT_DIR; else process.env.LH_CONTENT_DIR = previous;
		}
		return registered;
	}
	const content = () => {
		const dir = scratch();
		fs.mkdirSync(path.join(dir, "bank"));
		fs.mkdirSync(path.join(dir, "curriculum"));
		fs.writeFileSync(path.join(dir, "curriculum", "curriculum.json"), JSON.stringify({
			version: 1, subtopics: [{ id: "accounting.tax", topic: "accounting", label: "Tax" }],
			ideas: [{ id: "tax-shield", subtopic: "accounting.tax", name: "Tax shield", statement: "Depreciation saves tax.", prereqs: [] }],
		}));
		for (const topic of ["accounting", "ev-equity", "valuation", "dcf", "merger-model", "lbo", "restructuring", "market", "tech-banking"]) {
			fs.writeFileSync(path.join(dir, "bank", `${topic}.jsonl`), topic === "accounting" ? `${JSON.stringify(item("acc-0001", ["tax-shield"]))}\n` : "");
		}
		return dir;
	};

	it("with a bank, a card session gets the card type, the deck, grade_card and the card rules, and no Recap", () => {
		const cards = activateWith(content(), session([newCardSessionMessage()]));
		assert.deepEqual([cards.types, cards.decks], [[CARD_TYPE], [CARD_TYPE]]);
		assert.deepEqual(cards.lines, [{ accounting: "0 / 1 cards" }], "Home's Topic cards get the deck's progress, and a Topic with no cards gets no line");
		assert.deepEqual(cards.tools, [GRADE_CARD], "only grade_card writes a card session's rows");
		assert.ok(cards.instructions.includes(CARD_INSTRUCTIONS) && !cards.instructions.includes(RECAP_INSTRUCTIONS));
		const practice = activateWith(content(), session([]));
		assert.deepEqual(practice.tools, ["write_recap"]);
		assert.ok(practice.instructions.includes(RECAP_INSTRUCTIONS) && !practice.instructions.includes(CARD_INSTRUCTIONS), "a Practice session without cards keeps the Recap and never reads the card rules");
	});

	it("without a bank, there is no deck, and no bank_questions tool either way", () => {
		const none = activateWith(undefined, session([]));
		assert.deepEqual([none.types, none.decks, none.tools, none.lines], [[], [], ["write_recap"], []]);
		assert.deepEqual(none.calls, ["deck-next", "graph-page"], "the graph page still answers, with nothing to draw");
		assert.ok(!none.instructions.includes(CARD_INSTRUCTIONS));
	});
});

describe("the automatic Recap", () => {
	it("skips a card session, whose answers are already in the record", async () => {
		const chat = session([newCardSessionMessage()]);
		const host = { learning: { getSession: () => chat }, inference: { complete: () => { throw new Error("no model call"); } } };
		assert.equal(await autoRecap(host as never, chat.id, new AbortController().signal), "skipped");
	});
});
