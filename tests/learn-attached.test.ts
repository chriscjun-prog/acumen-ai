import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage } from "@earendil-works/pi-ai";
import type { PiEngine } from "../src/agent/models.ts";

assert.equal(process.env.NODE_ENV, "test", "Run with NODE_ENV=test; these tests must not invoke real providers.");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lh-learn-attached-"));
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

after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const node = (id: string, name: string, statement: string, chatId: string) => ({
	id, name, statement, aliases: [] as string[], createdAt: "2026-10-01T00:00:00.000Z", provenance: [{ chatId, messageId: "" }],
});
const past = chatStore.createChat("A past Accounting lesson");
const TAUGHT = node("n_taught", "Depreciation lowers net income", "A rise in depreciation lowers net income by the expense less its tax saving.", past.id);
const UNTAUGHT = node("n_untaught", "Depreciation tax shield", "Each dollar of depreciation lowers taxes by the tax rate.", "src_curriculum");
graphStore.appendNode(TAUGHT);
graphStore.appendNode(UNTAUGHT);
const pick = ({ id, name, statement }: typeof TAUGHT) => ({ id, name, statement });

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
