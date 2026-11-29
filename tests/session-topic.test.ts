import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-session-topic-"));
process.env.LH_DATA_DIR = TMP_DATA;

const { POST } = await import("../app/api/chats/route.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { newUserMessage } = await import("../src/core/native-messages.ts");
const { TOPICS } = await import("../src/core/topics.ts");
const { orderByTopic, topicHeading, UNGROUPED_HEADING } = await import("../components/sidebar.tsx");

after(() => {
	fs.rmSync(TMP_DATA, { recursive: true, force: true });
});

const create = (body: Record<string, unknown>) =>
	POST(new Request("http://test/api/chats", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));

describe("a session's Topic", () => {
	it("round-trips from the create request through the record and the session list", async () => {
		const res = await create({ title: "Accounting", kind: "practice", topic: "accounting" });
		assert.equal(res.status, 200);
		const { id } = (await res.json()) as { id: string };
		assert.equal(chatStore.getChat(id)?.topic, "accounting");
		assert.equal(chatStore.listChats().find((c) => c.id === id)?.topic, "accounting");
		const onDisk = JSON.parse(fs.readFileSync(path.join(TMP_DATA, "chats", `${id}.json`), "utf8")) as { topic?: string };
		assert.equal(onDisk.topic, "accounting");
	});

	it("survives later writes to the record", async () => {
		const { id } = (await (await create({ title: "what is goodwill?", topic: "accounting" })).json()) as { id: string };
		chatStore.saveMessages(id, [newUserMessage("what is goodwill?")]);
		chatStore.renameChat(id, "Goodwill");
		assert.equal(chatStore.getChat(id)?.topic, "accounting");
	});

	it("is absent when the request names none, as for Mixed review", async () => {
		const { id } = (await (await create({ title: "Mixed review", kind: "practice" })).json()) as { id: string };
		assert.equal("topic" in chatStore.getChat(id)!, false);
	});

	it("an unknown Topic is refused and creates nothing", async () => {
		const before = chatStore.listChats().length;
		for (const topic of ["brain-teasers", "Accounting", "", 7]) {
			const res = await create({ title: "x", topic });
			assert.equal(res.status, 400, `topic ${JSON.stringify(topic)}`);
		}
		assert.equal(chatStore.listChats().length, before);
	});

	it("a Level round-trips with its Topic on a Practice session", async () => {
		const res = await create({ title: "Accounting · Hard", kind: "practice", topic: "accounting", level: "hard" });
		assert.equal(res.status, 200);
		const { id } = (await res.json()) as { id: string };
		assert.equal(chatStore.getChat(id)?.level, "hard");
		assert.equal(chatStore.listChats().find((c) => c.id === id)?.level, "hard");
		const plain = (await (await create({ title: "Accounting", kind: "practice", topic: "accounting" })).json()) as { id: string };
		assert.equal("level" in chatStore.getChat(plain.id)!, false);
	});

	it("an unknown Level, or a Level with no Topic, on a Learn session or with a pasted question, is refused and creates nothing", async () => {
		const before = chatStore.listChats().length;
		for (const body of [{ kind: "practice", topic: "accounting", level: "advanced" }, { kind: "practice", level: "hard" }, { topic: "accounting", level: "hard" }, { kind: "practice", deck: true, topic: "accounting", level: "hard", question: "A synthetic pasted question?" }]) {
			const res = await create({ title: "x", ...body });
			assert.equal(res.status, 400, JSON.stringify(body));
		}
		assert.equal(chatStore.listChats().length, before);
	});

	it("Subtopics round-trip on a Practice deck session, with or without a Topic", async () => {
		const res = await create({ title: "Accounting · Taxes and DCF · WACC", kind: "practice", deck: true, subtopics: ["accounting.taxes", "dcf.wacc", "accounting.taxes"] });
		assert.equal(res.status, 200);
		const { id } = (await res.json()) as { id: string };
		assert.deepEqual(chatStore.getChat(id)?.subtopics, ["accounting.taxes", "dcf.wacc"], "in the order given, once each");
		assert.deepEqual(chatStore.listChats().find((c) => c.id === id)?.subtopics, ["accounting.taxes", "dcf.wacc"]);
		assert.equal("topic" in chatStore.getChat(id)!, false);
		const filed = (await (await create({ title: "Accounting · Taxes", kind: "practice", deck: true, topic: "accounting", subtopics: ["accounting.taxes"] })).json()) as { id: string };
		assert.equal(chatStore.getChat(filed.id)?.topic, "accounting");
		const plain = (await (await create({ title: "Accounting", kind: "practice", deck: true, topic: "accounting" })).json()) as { id: string };
		assert.equal("subtopics" in chatStore.getChat(plain.id)!, false);
	});

	it("Subtopics anywhere but a Practice deck session, with a Level, or malformed, are refused and create nothing", async () => {
		const before = chatStore.listChats().length;
		for (const body of [
			{ subtopics: ["accounting.taxes"] },
			{ kind: "practice", subtopics: ["accounting.taxes"] },
			{ kind: "practice", deck: true, topic: "accounting", level: "hard", subtopics: ["accounting.taxes"] },
			{ kind: "practice", deck: true, subtopics: [] },
			{ kind: "practice", deck: true, subtopics: "accounting.taxes" },
			{ kind: "practice", deck: true, subtopics: ["accounting taxes"] },
			{ kind: "practice", deck: true, subtopics: Array.from({ length: 65 }, (_, i) => `s.${i}`) },
		]) {
			const res = await create({ title: "x", ...body });
			assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80));
		}
		assert.equal(chatStore.listChats().length, before);
	});

	it("an old session with no Topic lists without one and shows under the ungrouped heading", () => {
		fs.writeFileSync(path.join(TMP_DATA, "chats", "chat_old.json"), JSON.stringify({
			id: "chat_old", title: "an old session", createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z", messages: [],
		}));
		const old = chatStore.listChats().find((c) => c.id === "chat_old");
		assert.ok(old);
		assert.equal(old.topic, undefined);
		assert.equal(topicHeading(old), UNGROUPED_HEADING);
		assert.equal(UNGROUPED_HEADING, "Other sessions");
	});
});

describe("sidebar groups", () => {
	const row = (id: string, topic?: string) => ({ id, ...(topic ? { topic } : {}) }) as { id: string; topic?: import("../src/core/contracts.ts").TopicId };

	it("put Topic groups in home-page order, then the ungrouped sessions, keeping each group's order", () => {
		const list = [row("a"), row("b", "lbo"), row("c", "accounting"), row("d", "retired-topic"), row("e", "lbo"), row("f", "accounting")];
		const ordered = orderByTopic(list);
		assert.deepEqual(ordered.map((c) => c.id), ["c", "f", "b", "e", "a", "d"]);
		assert.deepEqual(ordered.map(topicHeading), ["Accounting", "Accounting", "LBO", "LBO", "Other sessions", "Other sessions"]);
	});

	it("label each Topic group with its label from content/topics.json", () => {
		for (const t of TOPICS) assert.equal(topicHeading({ topic: t.id }), t.label);
	});
});
