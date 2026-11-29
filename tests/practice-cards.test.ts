import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-practice-cards-"));
process.env.LH_DATA_DIR = TMP_DATA;
after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

const { POST: end } = await import("../app/api/chats/[id]/end/route.ts");
const { GET: getRoute } = await import("../app/api/chats/[id]/route.ts");
const { subscribe } = await import("../src/core/events.ts");
const { readPracticeRoundSummary } = await import("../src/core/practice-cards.ts");
const { POST: create } = await import("../app/api/chats/route.ts");
const { requirePluginProblemTarget } = await import("../src/server/plugin-problems.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { graphStore } = await import("../src/store/graph.ts");
const { moveCard, openCardSession, questionTopic, startCardSession, CardMoveError } = await import("../src/server/practice-cards.ts");
const { activeProblemOf, isCardSession, needsContinuation, newMessageId, practiceCardOf, toLlmMessages, asAgentMessages } = await import("../src/core/native-messages.ts");
const { preparePluginProblemType } = await import("../src/core/plugin-problems.ts");
type LhMessage = import("../src/core/native-messages.ts").LhMessage;
type CardHost = import("../src/server/practice-cards.ts").CardHost;
type PracticeDeckCard = import("../src/core/practice-cards.ts").PracticeDeckCard;
type PracticeCardFlip = import("../src/core/practice-cards.ts").PracticeCardFlip;
type PracticeRoundSummary = import("../src/core/practice-cards.ts").PracticeRoundSummary;

const definition = preparePluginProblemType({
	id: "card", label: "Card", contractVersion: 1, tool: { toolName: "pose_card", description: "Posed only by code." },
	problemSchema: { type: "object", additionalProperties: false, required: ["card"], properties: { card: { type: "string" } } },
	submissionSchema: { type: "object", additionalProperties: false, required: ["answer", "hints"], properties: { answer: { type: "string" }, hints: { type: "integer", minimum: 0, maximum: 3 } } },
});
const card = (id: string): PracticeDeckCard => ({
	input: { statement: `Question ${id}?`, mode: "recall", modelSolution: `Model answer ${id}.`, payload: { card: id } },
	face: { tags: ["Easy", "From the bank · Accounting"], progress: { done: 0, total: 3 } },
});

const filed = (question: string) => (question.includes("photosynthesis") ? null : "dcf");
const SUMMARY: PracticeRoundSummary = { improved: ["Accounting · Working capital"], revisit: [{ topic: "accounting", propositions: ["dta-origin"], label: "Accounting · Deferred taxes" }] };

function fixture(cards = ["acc-1", "acc-2", "acc-3"], { endThrows = false } = {}) {
	const served: string[] = [], skipped: string[] = [], asked: string[] = [], ended: string[] = [];
	const summaries = new Map<string, PracticeRoundSummary>();
	let running = false;
	const host: CardHost = {
		chatStore,
		isTurnRunning: () => running,
		resolveDeck: () => ({
			status: "available", pluginId: "ib", definition, requireActive() {},
			deck: {
				typeId: "card",
				next: () => { const id = cards[served.length]; if (!id) return null; served.push(id); return card(id); },
				skip: ({ input }) => { skipped.push((input.payload as { card: string }).card); },
				questionTopic: filed,
				addQuestion: ({ question }) => { if (!filed(question)) return null; asked.push(question); return card(`own-${asked.length}`); },
				end: ({ chatId }) => {
					ended.push(chatId);
					if (endThrows) throw new Error("the record is unreadable");
					summaries.set(chatId, SUMMARY);
				},
				summary: ({ chatId }) => summaries.get(chatId) ?? null,
			},
		}),
	};
	const chat = chatStore.createChat("Accounting", "practice", "accounting" as never);
	return { host, chat, served, skipped, asked, ended, running: (value: boolean) => { running = value; } };
}

const record = (id: string) => chatStore.getChat(id)?.messages ?? [];
const onScreen = (id: string) => practiceCardOf(record(id))?.snapshot.problemId ?? "none";
const statement = (messages: readonly LhMessage[]) => (practiceCardOf(messages)?.snapshot.input.statement);

/** What a grading turn appends: the learner's answer, then the tool's flip. */
function answerAndFlip(chatId: string, answer: string, hints: number, flip: PracticeCardFlip | null) {
	const messages = record(chatId), active = practiceCardOf(messages)!;
	const submission: LhMessage = {
		id: newMessageId(), role: "custom", customType: "plugin-problem-submission", display: true, content: "", timestamp: Date.now(),
		details: { kind: "plugin-problem-submission", problemId: active.snapshot.problemId, pluginId: "ib", typeId: "card", contractVersion: 1, submission: { answer, hints }, thinking: "", submittedAt: new Date().toISOString() },
	};
	const grade: LhMessage[] = flip ? [
		{ id: newMessageId(), role: "assistant", content: [{ type: "toolCall", id: `call_${newMessageId()}`, name: "grade_card", arguments: {} }], api: "faux", provider: "test", model: "m",
			usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "toolUse", timestamp: Date.now() } as LhMessage,
	] : [];
	if (flip) {
		const call = (grade[0] as { content: Array<{ id: string }> }).content[0]!.id;
		grade.push({ id: newMessageId(), role: "toolResult", toolCallId: call, toolName: "grade_card", content: [{ type: "text", text: "graded" }], details: { cardFlip: flip }, isError: false, timestamp: Date.now() } as LhMessage);
	}
	chatStore.saveMessages(chatId, [...messages, submission, ...grade]);
}
const refused = (status: number) => (error: unknown) => error instanceof CardMoveError && error.status === status;

describe("a card session", () => {
	it("opens on the deck's first card, posed by code with no model turn owed", () => {
		const f = fixture();
		assert.equal(startCardSession(f.host, f.chat.id), true);
		const messages = record(f.chat.id);
		assert.equal(isCardSession(messages), true);
		assert.equal(messages[0]!.role, "custom", "the history opens on session context, never an assistant pose");
		assert.equal(statement(messages), "Question acc-1?");
		assert.deepEqual(practiceCardOf(messages)?.face.tags, ["Easy", "From the bank · Accounting"]);
		assert.equal(practiceCardOf(messages)?.phase.kind, "front");
		assert.equal(needsContinuation(messages), false);
		assert.equal(toLlmMessages(asAgentMessages(messages))[0]!.role, "user");
		assert.equal(startCardSession(f.host, f.chat.id), false, "a session already holding messages is never restarted");
	});

	it("does not start without a card for the session, so the Practitioner poses as before", () => {
		const f = fixture([]);
		assert.equal(startCardSession(f.host, f.chat.id), false);
		assert.deepEqual(record(f.chat.id), []);
	});

	it("flips through retry to wrong-again, and Next shows the next card", () => {
		const f = fixture();
		startCardSession(f.host, f.chat.id);
		assert.throws(() => moveCard(f.host, f.chat.id, "next", onScreen(f.chat.id)), refused(409), "Next waits for an answer");
		answerAndFlip(f.chat.id, "200", 0, null);
		assert.equal(practiceCardOf(record(f.chat.id))?.phase.kind, "grading");
		answerAndFlip(f.chat.id, "300", 0, { state: "retry", line: "Missing the tax.", hints: ["Look at taxes.", "Tax is 25%.", "Example: 8 → 6."] });
		assert.equal(practiceCardOf(record(f.chat.id))?.phase.kind, "retry");
		assert.equal(needsContinuation(record(f.chat.id)), false, "a flip owes no continuation turn");
		assert.throws(() => moveCard(f.host, f.chat.id, "next", onScreen(f.chat.id)), refused(409), "the retry is still owed");
		answerAndFlip(f.chat.id, "400", 2, { state: "wrong-again", line: "Still missing the tax.", misconception: "Tax is not a cash item." });
		const flipped = practiceCardOf(record(f.chat.id))!;
		assert.deepEqual([flipped.phase.kind, flipped.answers], ["wrong-again", ["200", "300", "400"]]);
		const moved = moveCard(f.host, f.chat.id, "next", onScreen(f.chat.id));
		assert.equal(statement(moved.messages), "Question acc-2?");
		assert.deepEqual(record(f.chat.id), moved.messages, "the move is saved");
		const conclusion = moved.messages.findLast(m => m.role === "assistant" && m.content.some(b => b.type === "toolCall" && b.name === "conclude"));
		assert.deepEqual((conclusion as unknown as { content: Array<{ arguments: unknown }> }).content[0]!.arguments, { outcome: "movedOn", verdict: "Still missing the tax.", rung: null, missClass: null, retest: false });
		assert.throws(() => moveCard(f.host, f.chat.id, "next", onScreen(f.chat.id)), refused(409), "a second Next on the new card does nothing");
		assert.deepEqual(f.served, ["acc-1", "acc-2"]);
	});

	it("concludes a right answer after a retry as solved with hints", () => {
		const f = fixture();
		startCardSession(f.host, f.chat.id);
		answerAndFlip(f.chat.id, "300", 0, { state: "retry", line: "Missing the tax.", hints: ["Look at taxes."] });
		answerAndFlip(f.chat.id, "7.5", 1, { state: "right", line: "Right: the tax saving is in." });
		const moved = moveCard(f.host, f.chat.id, "next", onScreen(f.chat.id));
		const conclusion = moved.messages.findLast(m => m.role === "assistant" && m.content.some(b => b.type === "toolCall" && b.name === "conclude"));
		assert.equal((conclusion as unknown as { content: Array<{ arguments: { outcome: string } }> }).content[0]!.arguments.outcome, "solvedWithHints");
	});

	it("Skip records the skip with the deck once and shows the next card", () => {
		const f = fixture();
		startCardSession(f.host, f.chat.id);
		const moved = moveCard(f.host, f.chat.id, "skip", onScreen(f.chat.id));
		assert.deepEqual(f.skipped, ["acc-1"]);
		assert.equal(statement(moved.messages), "Question acc-2?");
		answerAndFlip(f.chat.id, "x", 0, { state: "right", line: "Right." });
		assert.throws(() => moveCard(f.host, f.chat.id, "skip", onScreen(f.chat.id)), refused(409), "a done card is not skipped");
		assert.deepEqual(f.skipped, ["acc-1"]);
	});

	it("refuses to move while the tutor grades, after the session ended, or outside a card session", () => {
		const f = fixture();
		startCardSession(f.host, f.chat.id);
		f.running(true);
		assert.throws(() => moveCard(f.host, f.chat.id, "skip", onScreen(f.chat.id)), refused(409));
		f.running(false);
		const plain = chatStore.createChat("Accounting", "practice");
		assert.throws(() => moveCard(f.host, plain.id, "next", onScreen(plain.id)), refused(400));
		chatStore.endChat(f.chat.id);
		assert.throws(() => moveCard(f.host, f.chat.id, "skip", onScreen(f.chat.id)), refused(403));
		assert.throws(() => moveCard(f.host, "chat_missing", "next", onScreen("chat_missing")), refused(404));
		assert.deepEqual(f.skipped, []);
	});

	it("refuses a move made on a card that is no longer on screen, so a second tab or a retry writes nothing", () => {
		const f = fixture();
		startCardSession(f.host, f.chat.id);
		const first = onScreen(f.chat.id);
		moveCard(f.host, f.chat.id, "skip", first);
		assert.throws(() => moveCard(f.host, f.chat.id, "skip", first), refused(409));
		assert.deepEqual(f.skipped, ["acc-1"], "the second card was not skipped by the stale move");
		assert.equal(statement(record(f.chat.id)), "Question acc-2?");
	});

	it("refuses an answer to a card that is already done, and takes one on the retry or after an ungraded answer", () => {
		const f = fixture();
		startCardSession(f.host, f.chat.id);
		const target = () => { const card = practiceCardOf(record(f.chat.id))!; return { problemId: card.snapshot.problemId, occurrence: card.occurrence }; };
		const accepts = () => requirePluginProblemTarget(chatStore.getChat(f.chat.id)!, target());
		const done = /This card is already graded\. Press Next for the next card\./;
		answerAndFlip(f.chat.id, "200", 0, null);
		assert.doesNotThrow(accepts, "an ungraded answer can be given again");
		answerAndFlip(f.chat.id, "300", 0, { state: "retry", line: "Missing the tax.", hints: ["Look at taxes."] });
		assert.doesNotThrow(accepts, "the retry takes one more answer");
		answerAndFlip(f.chat.id, "400", 1, { state: "wrong-again", line: "Still missing the tax.", misconception: null });
		assert.throws(accepts, done);
		moveCard(f.host, f.chat.id, "next", onScreen(f.chat.id));
		answerAndFlip(f.chat.id, "7.5", 0, { state: "right", line: "Right." });
		assert.throws(accepts, done);
	});

	it("refuses an answer written before the card's retry showed, so a stale tab never spends the retry", () => {
		const f = fixture();
		startCardSession(f.host, f.chat.id);
		const sent = (hints: number) => { const card = practiceCardOf(record(f.chat.id))!; return { problemId: card.snapshot.problemId, occurrence: card.occurrence, submission: { answer: "300", hints } }; };
		const accepts = (hints: number) => () => requirePluginProblemTarget(chatStore.getChat(f.chat.id)!, sent(hints));
		const stale = /This card changed since this answer was written/;
		assert.throws(accepts(1), stale, "no hint is open on the card's front");
		assert.doesNotThrow(accepts(0));
		answerAndFlip(f.chat.id, "200", 0, { state: "retry", line: "Missing the tax.", hints: ["Look at taxes.", "Tax is 25%.", "Example."] });
		assert.throws(accepts(0), stale, "the retry shows its first hint, so an answer with none was written before it");
		assert.doesNotThrow(accepts(2));
		answerAndFlip(f.chat.id, "250", 2, null);
		assert.doesNotThrow(accepts(2), "an ungraded retry answer can be given again with its hints");
		assert.throws(accepts(0), stale);
	});

	it("leaves no active card when the deck runs dry", () => {
		const f = fixture(["acc-1"]);
		startCardSession(f.host, f.chat.id);
		moveCard(f.host, f.chat.id, "skip", onScreen(f.chat.id));
		assert.equal(activeProblemOf(record(f.chat.id)), null);
		assert.throws(() => moveCard(f.host, f.chat.id, "skip", onScreen(f.chat.id)), refused(409));
	});
});

describe("a question the learner brought", () => {
	it("opens its session on it as the first card, and Next goes on with the deck", () => {
		const f = fixture();
		assert.equal(startCardSession(f.host, f.chat.id, "How do you build a DCF?"), true);
		assert.deepEqual([f.asked, f.served], [["How do you build a DCF?"], []]);
		assert.equal(statement(record(f.chat.id)), "Question own-1?");
		assert.equal(needsContinuation(record(f.chat.id)), false, "posed by code, with no model turn owed");
	});

	it("is filed under the deck's Topic; one it can't place is unplaced, and with no deck there is nothing to file it in", () => {
		const f = fixture();
		assert.deepEqual(questionTopic(f.host, "How do you build a DCF?"), { status: "filed", topic: "dcf" });
		assert.deepEqual(questionTopic(f.host, "Explain photosynthesis."), { status: "unplaced" });
		assert.deepEqual(questionTopic({ resolveDeck: () => ({ status: "unavailable" }) }, "How do you build a DCF?"), { status: "no-deck" });
		const wrong = { resolveDeck: () => ({ ...f.host.resolveDeck(), deck: { ...(f.host.resolveDeck() as { deck: object }).deck, questionTopic: () => "astrology" } }) } as unknown as CardHost;
		assert.throws(() => questionTopic(wrong, "How do you build a DCF?"), /unknown Topic: astrology/);
	});

	it("with no deck, opens a Practice session with no card, so the question goes to the Practitioner", async () => {
		const res = await create(new Request("http://test/api/chats", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "How do you build a DCF?", kind: "practice", deck: true, question: "How do you build a DCF?" }) }));
		const { id } = (await res.json()) as { id: string };
		const chat = chatStore.getChat(id)!;
		assert.deepEqual([chat.kind, chat.title, chat.messages.length, chat.topic], ["practice", "How do you build a DCF?", 0, undefined]);
	});

	it("refuses a question too long to be a card", async () => {
		const res = await create(new Request("http://test/api/chats", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Too long", kind: "practice", deck: true, question: "x".repeat(4_001) }) }));
		assert.equal(res.status, 400);
	});
});

describe("Practice on a Topic card", () => {
	const practice = async (topic?: string) => {
		const res = await create(new Request("http://test/api/chats", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Accounting", kind: "practice", deck: true, ...(topic ? { topic } : {}) }) }));
		return ((await res.json()) as { id: string }).id;
	};

	it("reopens the Topic's open card session, and starts a new one once Done for now ended it", () => {
		const f = fixture();
		startCardSession(f.host, f.chat.id);
		assert.equal(openCardSession(f.host, "accounting" as never)?.id, f.chat.id, "the open session continues on its card");
		assert.equal(openCardSession(f.host, "dcf" as never), undefined, "another Topic has its own session");
		assert.equal(openCardSession({ ...f.host, resolveDeck: () => ({ status: "unavailable" }) } as CardHost, "accounting" as never), undefined, "with the deck off, Practice starts a session that works without it");
		chatStore.endChat(f.chat.id);
		assert.notEqual(openCardSession(f.host, "accounting" as never)?.id, f.chat.id, "an ended session is never reopened");
	});

	it("starts a new session when no card session is open", async () => {
		assert.ok(await practice("accounting"));
	});

	it("lists an open card session with its deck's progress", () => {
		const f = fixture();
		startCardSession(f.host, f.chat.id);
		const listed = () => chatStore.listChats().find(c => c.id === f.chat.id);
		assert.deepEqual(listed()?.cardProgress, { done: 0, total: 3 });
		chatStore.endChat(f.chat.id);
		assert.equal(listed()?.cardProgress, undefined);
		const plain = chatStore.createChat("Accounting", "practice");
		assert.equal(chatStore.listChats().find(c => c.id === plain.id)?.cardProgress, undefined);
	});

	it("a Level reopens only its own open session, and the full deck never reopens a Level's", () => {
		const f = fixture();
		const hard = chatStore.createChat("Accounting · Hard", "practice", "accounting" as never, "hard" as never);
		startCardSession(f.host, hard.id);
		assert.equal(openCardSession(f.host, "accounting" as never, "hard" as never)?.id, hard.id);
		assert.equal(openCardSession(f.host, "accounting" as never, "easy" as never), undefined, "another Level has its own session");
		assert.notEqual(openCardSession(f.host, "accounting" as never)?.id, hard.id, "the full deck is not the Hard deck");
		startCardSession(f.host, f.chat.id);
		assert.equal(openCardSession(f.host, "accounting" as never)?.id, f.chat.id);
		chatStore.endChat(hard.id);
		chatStore.endChat(f.chat.id);
	});

	it("Practice this reopens only the open session on the same Subtopics, and a Topic's Practice never reopens it", () => {
		const f = fixture();
		const chosen = chatStore.createChat("Accounting · Taxes and Accounting · Leases", "practice", "accounting" as never, undefined, ["accounting.taxes", "accounting.leases"]);
		startCardSession(f.host, chosen.id);
		assert.equal(openCardSession(f.host, "accounting" as never, undefined, ["accounting.leases", "accounting.taxes"])?.id, chosen.id, "the same Subtopics in any order");
		assert.equal(openCardSession(f.host, "accounting" as never, undefined, ["accounting.taxes"]), undefined, "fewer Subtopics are another deck");
		assert.notEqual(openCardSession(f.host, "accounting" as never)?.id, chosen.id, "the Topic's full deck is not the Subtopics' deck");
		chatStore.endChat(chosen.id);
		chatStore.endChat(f.chat.id);
	});
});

describe("the Practitioner in a card session", () => {
	it("gets no problem or conclude tool, because code poses and concludes every card", async () => {
		const { practiceTools } = await import("../src/agent/tools/practice.ts");
		const ctx = { chatId: "chat_x", chatStore: { getChat: () => null } };
		assert.deepEqual(Object.keys(practiceTools(ctx)).sort(), ["conclude", "problem"]);
		assert.deepEqual(Object.keys(practiceTools({ ...ctx, cards: true })), []);
	});
});

describe("Done for now", () => {
	const endRoute = (id: string) => end(new Request(`http://test/api/chats/${id}/end`, { method: "POST" }), { params: Promise.resolve({ id }) });
	const plugins = globalThis as typeof globalThis & { __lhPlugins?: unknown };
	const serving = (f: ReturnType<typeof fixture>) => { plugins.__lhPlugins = { host: { resolvePracticeDeck: f.host.resolveDeck }, ready: Promise.resolve() }; };
	after(() => { delete plugins.__lhPlugins; });

	it("ends a card session in code, and a second press ends it once", async () => {
		const f = fixture();
		serving(f);
		startCardSession(f.host, f.chat.id);
		const before = record(f.chat.id);
		const first = await endRoute(f.chat.id);
		assert.equal(first.status, 200);
		const { endedAt } = (await first.json()) as { endedAt: string };
		const second = await endRoute(f.chat.id);
		assert.equal(((await second.json()) as { endedAt: string }).endedAt, endedAt);
		assert.equal(chatStore.getChat(f.chat.id)!.endedAt, endedAt);
		assert.deepEqual(record(f.chat.id), before, "ending writes no message and calls no model");
		assert.equal(chatStore.listChats().find(c => c.id === f.chat.id)?.pendingProblem, false, "the sidebar shows no problem waiting in an ended session");
	});

	it("has the deck write the round summary after the session ends, and answers with it", async () => {
		const f = fixture();
		serving(f);
		startCardSession(f.host, f.chat.id);
		const events: string[] = [];
		const off = subscribe(event => { if (event.type === "record-changed") events.push(`${event.chatId} ended=${!!chatStore.getChat(event.chatId)?.endedAt}`); });
		const body = (await (await endRoute(f.chat.id)).json()) as { endedAt: string; summary: PracticeRoundSummary | null };
		off();
		assert.deepEqual(body.summary, SUMMARY);
		assert.deepEqual(f.ended, [f.chat.id]);
		assert.deepEqual(events, [`${f.chat.id} ended=true`], "open views and the sidebar learn the session ended");
	});

	it("ends the session even when the deck cannot write the summary, or is off", async () => {
		const broken = fixture(["acc-1"], { endThrows: true });
		serving(broken);
		startCardSession(broken.host, broken.chat.id);
		const res = await endRoute(broken.chat.id);
		assert.equal(res.status, 200);
		assert.deepEqual(((await res.json()) as { summary: unknown }).summary, null);
		assert.ok(chatStore.getChat(broken.chat.id)!.endedAt);

		const off = fixture(["acc-1"]);
		startCardSession(off.host, off.chat.id);
		plugins.__lhPlugins = { host: { resolvePracticeDeck: () => ({ status: "unavailable" }) }, ready: Promise.resolve() };
		const body = (await (await endRoute(off.chat.id)).json()) as { endedAt?: string; summary: unknown };
		assert.ok(body.endedAt && chatStore.getChat(off.chat.id)!.endedAt === body.endedAt);
		assert.equal(body.summary, null);
		assert.deepEqual(off.ended, []);
	});

	it("opens Learn this on a Subtopic to revisit in its Topic, with its Ideas, named by its label, and knows the session to go back to", async () => {
		const f = fixture();
		serving(f);
		startCardSession(f.host, f.chat.id);
		await endRoute(f.chat.id);
		graphStore.appendNode({ id: "dta-origin", name: "Name of dta-origin", statement: "Statement.", aliases: [], createdAt: "2026-11-01T00:00:00.000Z", provenance: [{ chatId: "src_curriculum", messageId: "" }] });
		const learn = (revisit: string) => create(new Request("http://test/api/chats", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: revisit, topic: "dcf", cardSession: f.chat.id, revisit }) }));
		const res = await learn("Accounting · Deferred taxes");
		assert.equal(res.status, 200);
		const learnSession = chatStore.getChat(((await res.json()) as { id: string }).id)!;
		const marker = learnSession.messages[0] as { customType?: string; details?: { propositions: { id: string }[]; card?: unknown } };
		assert.equal(learnSession.topic, "accounting", "the Subtopic's Topic, whatever the draft sent");
		assert.deepEqual([marker.customType, marker.details?.propositions.map(p => p.id), marker.details?.card], ["graph-context", ["dta-origin"], { session: f.chat.id, label: "Accounting · Deferred taxes" }]);
		assert.equal((await learn("Accounting · Working capital")).status, 400, "a label the summary does not list to revisit is refused");
	});

	it("serves the summary with the saved session", async () => {
		const f = fixture();
		serving(f);
		startCardSession(f.host, f.chat.id);
		const read = async () => (await (await getRoute(new Request(`http://test/api/chats/${f.chat.id}`), { params: Promise.resolve({ id: f.chat.id }) })).json()) as { roundSummary?: unknown };
		assert.equal((await read()).roundSummary, null);
		await endRoute(f.chat.id);
		assert.deepEqual((await read()).roundSummary, SUMMARY);
	});
});

describe("a round summary from a deck", () => {
	it("is read at the boundary: labels, and a Topic and propositions for each Learn this", () => {
		assert.deepEqual(readPracticeRoundSummary(SUMMARY), SUMMARY);
		assert.deepEqual(readPracticeRoundSummary({ improved: [], revisit: [] }), { improved: [], revisit: [] });
		for (const bad of [null, "x", { improved: [""], revisit: [] }, { improved: [], revisit: [{ label: "A", topic: "accounting" }] }, { improved: [], revisit: [{ label: "A", topic: "accounting", propositions: [] }] }]) {
			assert.equal(readPracticeRoundSummary(bad), null, JSON.stringify(bad));
		}
	});
});
