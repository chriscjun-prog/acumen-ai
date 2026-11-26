import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage } from "@earendil-works/pi-ai";
import type { AgentBuildOptions } from "../src/agent/teacher-agent.ts";
import type { PiEngine } from "../src/agent/models.ts";
import type { TopicId } from "../src/core/contracts.ts";

assert.equal(process.env.NODE_ENV, "test", "Run with NODE_ENV=test; these tests must not invoke real providers.");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lh-topic-instruction-"));
process.env.LH_DATA_DIR = path.join(scratch, "data");
process.env.LH_AUTH_FILE = path.join(scratch, "auth.json");
process.env.OPENROUTER_API_KEY = "test-key-presence-gate";
fs.writeFileSync(process.env.LH_AUTH_FILE, "{}");

const { createPracticeAgent, createProberAgent, createTeacherAgent, topicLine } = await import("../src/agent/teacher-agent.ts");
const { handleChatRequest } = await import("../src/server/chat-handler.ts");
const { runningTurn } = await import("../src/server/turn-runs.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { findTopic } = await import("../src/core/topics.ts");

after(() => fs.rmSync(scratch, { recursive: true, force: true }));

/** A faux engine that records each request's system prompt. */
function recording() {
	const prompts: string[] = [];
	const faux = createFauxCore({});
	// The app's request seam moves the system prompt into a leading system message.
	faux.setResponses([(context) => { prompts.push(JSON.stringify(context.messages.filter(m => (m.role as string) === "system"))); return fauxAssistantMessage("ok"); }]);
	const engine: PiEngine = { model: faux.getModel(), streamFn: faux.streamSimple };
	return { engine, prompts };
}

const builders = {
	prober: (opts: AgentBuildOptions) => createProberAgent({ chatId: opts.chatId } as never, opts),
	teacher: (opts: AgentBuildOptions) => createTeacherAgent(undefined, opts),
	practice: (opts: AgentBuildOptions) => createPracticeAgent({ chatId: opts.chatId, chatStore: { getChat: () => null } } as never, opts),
};

describe("the session's Topic in every agent's prompt", () => {
	const lbo = findTopic("lbo")!;

	it("every agent kind gets one line naming the Topic, and a session with no Topic gets none", () => {
		for (const [kind, build] of Object.entries(builders)) {
			const opts: AgentBuildOptions = { engine: recording().engine, chatId: `chat-${kind}`, toolToggles: { research: false, pdf: false } };
			const scoped = build({ ...opts, topic: lbo }).state.systemPrompt;
			const plain = build(opts).state.systemPrompt;
			assert.equal(scoped, `${plain}\n\n---\n\n${topicLine(lbo)}`, kind);
			assert.ok(!plain.includes("This session's Topic"), kind);
		}
		assert.equal(topicLine(lbo), "This session's Topic is LBO. The Topic limits the session's goal, not the prerequisites that goal depends on.");
	});

	it("a turn in a session started in a Topic sends that Topic to the model", async () => {
		for (const [topic, expected] of [["accounting", "This session's Topic is Accounting."], [undefined, undefined]] as const) {
			const { engine, prompts } = recording();
			const chat = chatStore.createChat("teach me LBO returns", undefined, topic as TopicId | undefined);
			chatStore.saveSettings(chat.id, { model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" } });
			const ack = await handleChatRequest(
				new Request("http://test/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chatId: chat.id, input: { type: "text", text: "teach me LBO returns" } }) }),
				(opts) => createTeacherAgent(undefined, { ...opts, engine }),
			);
			assert.equal(ack.status, 200);
			const handle = runningTurn(chat.id);
			if (handle) await new Response(handle.subscribe()).text();
			assert.equal(prompts.length, 1);
			if (expected) assert.ok(prompts[0]!.includes(expected), "the Topic line reaches the model");
			else assert.ok(!prompts[0]!.includes("This session's Topic"), "no Topic, no line");
		}
	});
});
