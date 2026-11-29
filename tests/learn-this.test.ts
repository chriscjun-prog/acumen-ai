import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import type { Curriculum } from "../plugins/ib/src/curriculum.ts";
import type { IdeaId } from "../plugins/ib/src/practice-record.ts";
import type { TopicId } from "../plugins/ib/src/topics.ts";

assert.equal(process.env.NODE_ENV, "test", "Run with NODE_ENV=test; these tests must not invoke real providers.");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lh-learn-this-"));
process.env.LH_DATA_DIR = path.join(scratch, "data");
process.env.LH_AUTH_FILE = path.join(scratch, "auth.json");
fs.writeFileSync(process.env.LH_AUTH_FILE, "{}");
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const { POST } = await import("../app/api/chats/route.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { graphStore } = await import("../src/store/graph.ts");
const { cardPosePair, cardReturnOf, learnThisDraft, newCardSessionMessage, practiceCardOf } = await import("../src/core/native-messages.ts");
const { newPluginProblemSnapshot, preparePluginProblemType, validatePluginProblemInput } = await import("../src/core/plugin-problems.ts");
const { readPracticeCardFace } = await import("../src/core/practice-cards.ts");
const { learnOnCard } = await import("../plugins/ib/src/cards.ts");
type LhMessage = import("../src/core/native-messages.ts").LhMessage;
type PracticeCardFace = import("../src/core/practice-cards.ts").PracticeCardFace;
type PluginProblemInput = import("../src/core/plugin-problems.ts").PluginProblemInput;

const learn = { topic: "accounting", propositions: ["wc-cash-direction", "da-tax-shield"], label: "Accounting · Working capital" };
for (const id of learn.propositions) graphStore.appendNode({ id, name: `Name of ${id}`, statement: `Statement of ${id}.`, aliases: [], createdAt: "2026-11-01T00:00:00.000Z", provenance: [{ chatId: "src_curriculum", messageId: "" }] });
const face: PracticeCardFace = { tags: ["Easy", "From the bank · Accounting"], progress: { done: 0, total: 3 }, learn };
const definition = preparePluginProblemType({
	id: "card", label: "Card", contractVersion: 1, tool: { toolName: "pose_card", description: "Posed only by code." },
	problemSchema: { type: "object", additionalProperties: false, required: ["card"], properties: { card: { type: "string" } } },
	submissionSchema: { type: "object", additionalProperties: false, required: ["answer", "hints"], properties: { answer: { type: "string" }, hints: { type: "integer", minimum: 0, maximum: 3 } } },
});
const accepted = validatePluginProblemInput(definition, { chatId: "c", input: { statement: "Inventory rises by $10. What happens to cash?", mode: "recall", modelSolution: "Cash falls by $10.", payload: { card: "acc-1" } } });
const pose = (problemId: string, cardFace: PracticeCardFace = face) =>
	cardPosePair(newPluginProblemSnapshot("ib", definition, (accepted as { value: PluginProblemInput }).value, problemId), "pose_card", cardFace);
const submission = (problemId: string, answer: string): LhMessage => ({
	id: `sub-${answer}`, role: "custom", customType: "plugin-problem-submission", display: true, content: "", timestamp: 1,
	details: { kind: "plugin-problem-submission", problemId, pluginId: "ib", typeId: "card", contractVersion: 1, submission: { answer, hints: 0 }, thinking: "", submittedAt: "" },
});
const graded = (id: string, cardFlip: object, text?: string): LhMessage[] => [
	{ ...fauxAssistantMessage([...(text ? [{ type: "text" as const, text }] : []), fauxToolCall("grade_card", {}, { id })], { stopReason: "toolUse" }), id: `a-${id}` } as LhMessage,
	{ id: `r-${id}`, role: "toolResult", toolCallId: id, toolName: "grade_card", content: [{ type: "text", text: "graded" }], isError: false, timestamp: 2, details: { cardFlip } } as LhMessage,
];
const retry = { state: "retry", line: "The cash went into stock.", hints: ["Where did the cash go?", "Stock is an asset.", "With $5 of stock, cash falls by $5."] };
const learner = (id: string, text: string): LhMessage => ({ id, role: "user", content: text, timestamp: 3 });
const tutor = (id: string, text: string): LhMessage => ({ ...fauxAssistantMessage(text), id } as LhMessage);

function cardSession(cardFace: PracticeCardFace = face) {
	const chat = chatStore.createChat("Accounting", "practice", "accounting" as never);
	chatStore.saveMessages(chat.id, [newCardSessionMessage(), ...pose("p1", cardFace), submission("p1", "It rises"), ...graded("g1", retry)]);
	return chatStore.getChat(chat.id)!;
}

const create = async (body: object) => {
	const res = await POST(new Request("http://test/api/chats", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
	return { status: res.status, body: await res.json() as { id?: string; error?: string } };
};
const pick = (id: string) => ({ id, name: `Name of ${id}`, statement: `Statement of ${id}.` });

describe("a card's Learn this", () => {
	it("rides the card's face, which refuses a Learn this with nothing to attach", () => {
		assert.deepEqual(readPracticeCardFace(face), face);
		assert.deepEqual(readPracticeCardFace({ tags: ["Easy"], progress: null }), { tags: ["Easy"], progress: null }, "a card without it has none");
		assert.equal(readPracticeCardFace({ ...face, learn: { ...learn, propositions: [] } }), null);
		assert.equal(readPracticeCardFace({ ...face, learn: { ...learn, label: " " } }), null);
	});

	it("names the card's Subtopics for the student and attaches only its Curriculum Graph Ideas", () => {
		const curriculum = {
			subtopics: [{ id: "accounting.working-capital", topic: "accounting", label: "Working capital" }, { id: "dcf.wacc", topic: "dcf", label: "WACC" }],
			ideas: [
				{ id: "wc-cash-direction", subtopic: "accounting.working-capital" }, { id: "wc-inventory", subtopic: "accounting.working-capital" },
				{ id: "wacc-weights", subtopic: "dcf.wacc" }, { id: "orphan", subtopic: "accounting.gone" },
			],
		} as unknown as Curriculum;
		const card = (ideas: string[]) => ({ topic: "accounting" as TopicId, ideas: ideas as IdeaId[] });
		assert.deepEqual(learnOnCard(card(["wc-cash-direction", "wc-inventory", "a written label"]), curriculum),
			{ topic: "accounting", propositions: ["wc-cash-direction", "wc-inventory"], label: "Accounting · Working capital" });
		assert.equal(learnOnCard(card(["wc-cash-direction", "wacc-weights"]), curriculum)?.label, "Accounting · Working capital and DCF · WACC");
		assert.equal(learnOnCard(card(["orphan"]), curriculum)?.label, "Accounting", "an Idea whose Subtopic is unknown falls back to the Topic");
		assert.equal(learnOnCard(card(["a written label"]), curriculum), undefined, "a card with no Curriculum Graph Idea has no Learn this");
	});

	it("the Learn draft carries the card's Idea IDs, its Topic and Subtopic, and the Practice session to return to", () => {
		const practice = cardSession();
		assert.deepEqual(learnThisDraft(practice), { ...learn, session: practice.id });
		const teach = chatStore.createChat("A Learn session", undefined, "accounting" as never);
		assert.equal(learnThisDraft(chatStore.getChat(teach.id)), undefined, "a Learn session has no card");
		assert.equal(learnThisDraft(cardSession({ tags: ["Easy"], progress: null })), undefined, "a card without Learn this has none");
		assert.equal(learnThisDraft(undefined), undefined);
	});

	it("starts a Learn session in the card's Topic, with the card's Ideas, that knows which Practice session to go back to", async () => {
		const practice = cardSession();
		const { status, body } = await create({ title: "Accounting · Working capital", topic: "dcf", graphContext: { propositions: [pick("a-pick-from-another-card")] }, cardSession: practice.id });
		assert.equal(status, 200);
		const created = chatStore.getChat(body.id!)!;
		assert.equal(created.kind, undefined, "a Learn session");
		assert.equal(created.topic, "accounting");
		const marker = created.messages[0]!;
		assert.ok(marker.role === "custom" && marker.customType === "graph-context");
		assert.deepEqual((marker.details as { propositions: { id: string }[] }).propositions.map(p => p.id), learn.propositions, "the card's Ideas are attached in order, whatever the draft sent");
		assert.deepEqual((marker.details as { card?: unknown }).card, { session: practice.id, label: learn.label });
		assert.equal(cardReturnOf(created.messages), practice.id);
	});

	it("only a session opened from a card knows a card to go back to", async () => {
		const { body } = await create({ title: "Working capital", topic: "accounting", graphContext: { propositions: [pick("wc-cash-direction")] } });
		assert.equal(cardReturnOf(chatStore.getChat(body.id!)!.messages), null, "Learn these and Pick nodes attach propositions with no card");
		assert.equal(cardReturnOf(chatStore.getChat(cardSession().id)!.messages), null, "a Practice session has none");
	});

	it("refuses a card that is not open, and Learn this into Practice", async () => {
		const before = chatStore.listChats().length;
		for (const stale of ["chat_gone", 7, chatStore.createChat("Plain Practice", "practice").id]) {
			const { status, body } = await create({ title: "Working capital", topic: "accounting", graphContext: { propositions: [pick("wc-cash-direction")] }, cardSession: stale });
			assert.equal(status, 400, String(stale));
			assert.match(body.error!, /no longer open/);
		}
		assert.equal((await create({ title: "x", kind: "practice", cardSession: cardSession().id })).status, 400, "Learn this opens Learn, never Practice");
		assert.equal((await create({ title: "x", topic: "accounting", level: "hard", cardSession: cardSession().id })).status, 400, "a Level narrows a Practice deck, so Learn this carries none");
		const unknown = await create({ title: "x", topic: "accounting", cardSession: cardSession({ ...face, learn: { ...learn, propositions: ["not-in-the-graph"] } }).id });
		assert.equal(unknown.status, 400, "a card whose Ideas are not in the graph has nothing to attach");
		assert.match(unknown.body.error!, /not in your knowledge graph/);
		assert.equal(chatStore.listChats().length, before + 4, "no Learn session was created, only the four Practice sessions the test made");
	});
});

describe("a Subtopic's Learn this on the graph page", () => {
	it("starts a Learn session with the Subtopic's Ideas that shows its label in their place and has no card to go back to", async () => {
		const { status, body } = await create({ title: learn.label, topic: "accounting", graphContext: { propositions: learn.propositions.map(pick) }, label: ` ${learn.label} ` });
		assert.equal(status, 200);
		const created = chatStore.getChat(body.id!)!;
		assert.equal(created.kind, undefined, "a Learn session");
		const marker = created.messages[0]!;
		assert.ok(marker.role === "custom" && marker.customType === "graph-context");
		assert.deepEqual((marker.details as { propositions: { id: string }[] }).propositions.map(p => p.id), learn.propositions);
		assert.deepEqual((marker.details as { card?: unknown }).card, { label: learn.label });
		assert.equal(cardReturnOf(created.messages), null);
	});

	it("refuses a label on Practice, beside a card's Learn this, or blank, and creates nothing", async () => {
		const practice = cardSession();
		const before = chatStore.listChats().length;
		for (const extra of [{ kind: "practice", label: learn.label }, { cardSession: practice.id, label: learn.label }, { label: " " }, { label: 7 }]) {
			const { status } = await create({ title: "x", topic: "accounting", graphContext: { propositions: [pick("wc-cash-direction")] }, ...extra });
			assert.equal(status, 400, JSON.stringify(extra));
		}
		assert.equal(chatStore.listChats().length, before);
	});
});

describe("chat on a flipped card", () => {
	it("lists the learner's messages and the tutor's replies after the pose, and keeps the card where it was", () => {
		const messages = [newCardSessionMessage(), ...pose("p1"), submission("p1", "It rises"), ...graded("g1", retry, "Not chat: text beside a grade."),
			learner("u1", "What does the first hint mean?"), tutor("t1", "Follow the cash you spent on stock.")];
		const card = practiceCardOf(messages)!;
		assert.equal(card.snapshot.problemId, "p1");
		assert.equal(card.phase.kind, "retry", "a chat turn neither grades nor ends the card");
		assert.deepEqual(card.chat, [{ id: "u1", from: "learner", text: "What does the first hint mean?" }, { id: "t1", from: "tutor", text: "Follow the cash you spent on stock." }]);
		const next = practiceCardOf([...messages, submission("p1", "It falls by $10")])!;
		assert.equal(next.phase.kind, "grading", "an answer after the chat is graded as usual");
		assert.equal(next.chat.length, 2);
		assert.deepEqual(practiceCardOf([...messages, ...pose("p2")])!.chat, [], "the next card starts with no chat");
	});
});
