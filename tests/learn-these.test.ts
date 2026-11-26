import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage } from "@earendil-works/pi-ai";
import { parseHTML } from "linkedom";
import type { PiEngine } from "../src/agent/models.ts";
import type { IsoDate, RecapIdea } from "../plugins/ib/src/practice-record.ts";
import type { TopicId } from "../plugins/ib/src/topics.ts";

assert.equal(process.env.NODE_ENV, "test", "Run with NODE_ENV=test; these tests must not invoke real providers.");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lh-learn-these-"));
process.env.LH_DATA_DIR = path.join(scratch, "data");
process.env.LH_AUTH_FILE = path.join(scratch, "auth.json");
process.env.OPENROUTER_API_KEY = "test-key-presence-gate";
fs.writeFileSync(process.env.LH_AUTH_FILE, "{}");

const { POST } = await import("../app/api/chats/route.ts");
const { createProberAgent } = await import("../src/agent/teacher-agent.ts");
const { proberGraphTools } = await import("../src/agent/tools/graph.ts");
const { handleChatRequest } = await import("../src/server/chat-handler.ts");
const { propositionPicks } = await import("../src/server/graph.ts");
const { runningTurn } = await import("../src/server/turn-runs.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { graphStore } = await import("../src/store/graph.ts");
const { writeRecap } = await import("../plugins/ib/src/practice-record.ts");
const { learnThese, learnTheseDraft } = await import("../plugins/ib/src/learn-these.ts");
const { recapTool } = await import("../plugins/ib/src/recap.ts");
const { TOPICS } = await import("../plugins/ib/src/topics.ts");
const { renderRecap } = await import("../plugins/ib/src/main.ts");

after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const node = (id: string, name: string, statement: string, chatId: string) => ({
	id, name, statement, aliases: [] as string[], createdAt: "2026-10-01T00:00:00.000Z", provenance: [{ chatId, messageId: "" }],
});
// One proposition a past session taught, one only the Curriculum Graph holds.
const past = chatStore.createChat("A past Accounting lesson");
const TAUGHT = node("n_taught", "Depreciation lowers net income", "A rise in depreciation lowers net income by the expense less its tax saving.", past.id);
const UNTAUGHT = node("n_untaught", "Depreciation tax shield", "Each dollar of depreciation lowers taxes by the tax rate.", "src_curriculum");
graphStore.appendNode(TAUGHT);
graphStore.appendNode(UNTAUGHT);
const pick = ({ id, name, statement }: typeof TAUGHT) => ({ id, name, statement });

const DAY = "2026-11-26" as IsoDate;
const accounting = "accounting" as TopicId, valuation = "valuation" as TopicId;
const idea = (kind: "proposition" | "label", text: string, topic: TopicId, misses: RecapIdea["misses"]): RecapIdea =>
	({ idea: kind === "proposition" ? { kind, id: text } : { kind, text }, name: text, topic, misses });

describe("a Learn session started with attached propositions", () => {
	it("the draft page resolves attached IDs against the graph, in order, once each, dropping unknown ones", () => {
		assert.deepEqual(propositionPicks(["n_untaught", "n_gone", "n_taught", "n_untaught"]), [pick(UNTAUGHT), pick(TAUGHT)]);
		assert.deepEqual(propositionPicks([]), []);
	});

	it("the attached propositions reach the Prober's context on its first turn, ahead of the goal, and are not read as taught", async () => {
		const res = await POST(new Request("http://test/api/chats", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ title: "Sign of the change in cash", topic: "accounting", graphContext: { propositions: [pick(UNTAUGHT), pick(TAUGHT)] } }),
		}));
		const { id } = await res.json() as { id: string };
		const created = chatStore.getChat(id)!;
		assert.equal(created.kind, undefined, "a Learn session");
		assert.equal(created.topic, "accounting");
		chatStore.saveSettings(id, { model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" } });

		const seen: string[][] = [];
		const faux = createFauxCore({});
		faux.setResponses([(context) => {
			seen.push(context.messages.filter(m => m.role === "user").map(m => typeof m.content === "string" ? m.content : m.content.map(c => c.type === "text" ? c.text : "").join("")));
			return fauxAssistantMessage("Scripted Prober reply.");
		}]);
		const engine: PiEngine = { model: faux.getModel(), streamFn: faux.streamSimple };
		let built = "";
		const ack = await handleChatRequest(
			new Request("http://test/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chatId: id, input: { type: "text", text: "Sign of the change in cash" } }) }),
			(opts) => { built = "prober"; return createProberAgent({ chatId: id, chatStore, graphStore } as never, { ...opts, engine }); },
		);
		assert.equal(ack.status, 200);
		const handle = runningTurn(id);
		if (handle) await new Response(handle.subscribe()).text();
		assert.equal(built, "prober");
		assert.equal(seen.length, 1, "one model call: the Prober's first turn");
		const [context, goal] = seen[0]!;
		assert.ok(context!.startsWith("[Session context] — attached when starting this session: the learner wants to learn these propositions, so the probe starts at them."), context);
		assert.ok(context!.includes(`- [n_untaught] Depreciation tax shield: ${UNTAUGHT.statement}`));
		assert.ok(context!.includes(`- [n_taught] Depreciation lowers net income: ${TAUGHT.statement}`));
		assert.doesNotMatch(context!, /problem tool/, "Learn has no problem tool");
		assert.equal(goal, "Sign of the change in cash", "the goal follows as the learner's own message");

		const tools = proberGraphTools({ chatStore, graphStore });
		const read = async (name: string, input: object) =>
			(await tools[name]!.execute("t", input as never)).content.map((c) => c.type === "text" ? c.text : "").join("");
		const sessions = await read("list_sessions", {});
		assert.ok(!sessions.includes(id), "the new session taught nothing by attaching");
		assert.ok((await read("list_propositions", { session: past.id })).includes("Depreciation lowers net income"));
		assert.ok(![sessions, await read("list_propositions", { session: "src_curriculum" })].some(out => out.includes("Depreciation tax shield")), "the Prober's graph reads still leave out the untaught proposition");
	});
});

describe("the Recap's Learn these", () => {
	const topics = TOPICS.topics;
	const recapOf = (ideas: RecapIdea[], session = "chat_r") => writeRecap(fs.mkdtempSync(path.join(scratch, "rec-")), session, ideas, DAY).recap;
	const mixed = () => recapOf([
		idea("label", "Held", accounting, []),
		idea("proposition", "n_untaught", accounting, ["structural"]),
		idea("label", "Sign of the change in cash", accounting, ["discrimination"]),
		idea("label", "WACC weights", valuation, ["cue", "cue"]),
		idea("label", "One execution slip", accounting, ["execution"]),
	]);

	it("a Topic session gets one button for every Learn next Idea, in its own Topic", () => {
		const groups = learnThese(mixed(), accounting, topics);
		assert.deepEqual(groups.map(g => [g.topic.id, g.ideas.map(i => i.name)]), [["accounting", ["n_untaught", "Sign of the change in cash", "WACC weights"]]]);
		assert.deepEqual(learnTheseDraft(groups[0]!), { topic: "accounting", goal: "Sign of the change in cash; WACC weights", propositions: ["n_untaught"] });
	});

	it("Free for all gets one button per Topic, in home-page order", () => {
		const groups = learnThese(mixed(), undefined, topics);
		assert.deepEqual(groups.map(g => [g.topic.id, g.ideas.map(i => i.name)]), [["accounting", ["n_untaught", "Sign of the change in cash"]], ["valuation", ["WACC weights"]]]);
		assert.deepEqual(groups.map(learnTheseDraft), [
			{ topic: "accounting", goal: "Sign of the change in cash", propositions: ["n_untaught"] },
			{ topic: "valuation", goal: "WACC weights" },
		]);
		assert.deepEqual(learnThese(recapOf([idea("label", "Held", accounting, [])]), undefined, topics), [], "nothing to learn, no button");
		assert.deepEqual(learnTheseDraft({ topic: topics[0]!, ideas: [{ idea: { kind: "proposition", id: "n_taught" }, name: "x" }] }), { topic: "accounting", propositions: ["n_taught"] });
	});

	it("the Recap tool hands the card its buttons and whether it is Free for all", async () => {
		const host = (topic?: string) => ({
			dataDirectory: fs.mkdtempSync(path.join(scratch, "host-")),
			endSession: () => true,
			learning: {
				getSession: () => ({ id: "c", ...(topic ? { topic } : {}), messages: [] }) as never,
				graph: () => ({ propositions: [{ id: "n_untaught", name: "Depreciation tax shield" }] }) as never,
			},
			now: () => new Date(`${DAY}T12:00:00`),
		});
		const input = { ideas: [{ proposition: "n_untaught", topic: "accounting", misses: ["structural"] }, { label: "WACC weights", topic: "valuation", misses: ["discrimination"] }] };
		const run = async (topic?: string) => (await recapTool(host(topic) as never, { chatId: "c" } as never).execute("call", input)).details as unknown as { learnThese: { topic: { id: string } }[]; freeForAll: boolean };
		const scoped = await run("accounting");
		assert.deepEqual([scoped.freeForAll, scoped.learnThese.map(g => g.topic.id)], [false, ["accounting"]]);
		const free = await run(undefined);
		assert.deepEqual([free.freeForAll, free.learnThese.map(g => g.topic.id)], [true, ["accounting", "valuation"]]);
	});

	function show(details: object) {
		const { document } = parseHTML("<body><div></div></body>");
		const container = document.querySelector("div") as unknown as HTMLElement;
		const opened: unknown[] = [];
		const ctx = {
			ui: {
				mountButton(slot: HTMLElement, props: { label: string; onClick: () => void }) {
					const button = slot.ownerDocument.createElement("button");
					button.textContent = props.label;
					button.addEventListener("click", () => props.onClick());
					slot.append(button);
					return {};
				},
			},
			app: { openNewSession: (options: unknown) => opened.push(options) },
		};
		renderRecap(ctx as never, container, { toolName: "write_recap", toolCallId: "c", input: {}, state: "output-available", result: { content: [], details, isError: false }, signal: new AbortController().signal } as never);
		const learnNext = container.querySelector('[data-testid="recap-learn-next"]')!;
		const click = (topic: string) => (container.querySelector(`[data-testid="learn-these-${topic}"] button`) as unknown as { click(): void }).click();
		return { learnNext, opened, click, buttons: [...learnNext.querySelectorAll("[data-testid^='learn-these-'] button")].map(b => b.textContent) };
	}

	it("a Topic session's card puts one Learn these under Learn next, and it opens the Topic's Learn draft with the Ideas", () => {
		const recap = mixed();
		const { learnNext, opened, click, buttons } = show({ recap, learnThese: learnThese(recap, accounting, topics), freeForAll: false });
		assert.deepEqual(buttons, ["Learn these"]);
		assert.deepEqual([...learnNext.querySelectorAll("li")].map(li => li.textContent), ["n_untaught", "Sign of the change in cash", "WACC weights"]);
		assert.equal(learnNext.querySelector("h5"), null, "no Topic headings in a Topic session");
		click("accounting");
		assert.deepEqual(opened, [{ topic: "accounting", goal: "Sign of the change in cash; WACC weights", propositions: ["n_untaught"] }]);
	});

	it("a Free for all card groups Learn next by Topic, with a button each", () => {
		const recap = mixed();
		const { learnNext, opened, click, buttons } = show({ recap, learnThese: learnThese(recap, undefined, topics), freeForAll: true });
		assert.deepEqual([...learnNext.querySelectorAll("h5")].map(h => h.textContent), ["Accounting", "Valuation"]);
		assert.deepEqual(buttons, ["Learn these", "Learn these"]);
		click("valuation");
		assert.deepEqual(opened, [{ topic: "valuation", goal: "WACC weights" }]);
	});

	it("a Recap written before Learn these keeps its plain list and has no button", () => {
		const { learnNext, buttons } = show({ recap: mixed() });
		assert.deepEqual([...learnNext.querySelectorAll("li")].map(li => li.textContent), ["n_untaught", "Sign of the change in cash", "WACC weights"]);
		assert.deepEqual(buttons, []);
	});
});
