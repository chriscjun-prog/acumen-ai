import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage } from "@earendil-works/pi-ai";
import type { AgentBuildOptions } from "../src/agent/teacher-agent.ts";
import type { PiEngine } from "../src/agent/models.ts";
import type { TopicId } from "../src/core/contracts.ts";
import type { ChatRecord, PluginBackendContext, PluginInstructions, PluginTools } from "../src/core/plugins.ts";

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
const { findTopic, TOPICS } = await import("../src/core/topics.ts");
const ib = await import("../plugins/ib/src/backend.ts");
const { OFF_TOPIC_INSTRUCTIONS } = await import("../plugins/ib/src/off-topic.ts");

after(() => fs.rmSync(scratch, { recursive: true, force: true }));

function recording() {
	const prompts: string[] = [];
	const faux = createFauxCore({});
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

describe("the IB plugin's off-topic check", () => {
	function activate(sessions: Record<string, Partial<ChatRecord>>) {
		const instructions: PluginInstructions[] = [], tools: PluginTools[] = [];
		const learning = { getSession: (id: string) => (sessions[id] ?? null) as ChatRecord | null };
		void ib.activate({
			learning,
			dataDirectory: os.tmpdir(),
			registerInstructions: (c: PluginInstructions) => { instructions.push(c); return () => {}; },
			registerTools: (c: PluginTools) => { tools.push(c); return () => {}; },
			handle: () => () => {},
			events: { on: () => () => {} },
			beforeStop: () => () => {},
			cleanup: () => {},
		} as unknown as PluginBackendContext);
		const prober = <T extends { agents: string[] }>(list: T[]) => list.filter(c => c.agents.includes("prober"));
		return { instructions, tools: prober(tools), all: { instructions, tools } };
	}
	const offer = (tools: PluginTools[], chatId: string, topic: string) =>
		tools[0]!.create({ chatId, agent: "prober" })[0]!.execute("call-1", { topic });

	it("registers the instruction and the Switch tool for the Prober only", () => {
		const { all } = activate({});
		const proberInstructions = all.instructions.filter(i => i.agents.includes("prober"));
		assert.deepEqual(all.instructions.filter(i => i.text === OFF_TOPIC_INSTRUCTIONS).map(i => i.agents), [["prober"]]);
		assert.deepEqual(proberInstructions.map(i => i.text), [OFF_TOPIC_INSTRUCTIONS]);
		const switchTools = all.tools.filter(t => t.agents.includes("prober"));
		assert.deepEqual(switchTools.map(t => t.agents), [["prober"]]);
		assert.deepEqual(switchTools[0]!.create({ chatId: "c", agent: "prober" }).map(tool => tool.name), ["offer_topic_switch"]);
		const listed = OFF_TOPIC_INSTRUCTIONS.split("\n").filter(line => line.startsWith("- "));
		assert.deepEqual(listed, TOPICS.map(t => `- ${t.id}: ${t.label}`), "the instruction lists every Topic, as ID: name");
	});

	it("the Prober's prompt holds the host line that the instruction quotes", () => {
		const { instructions } = activate({});
		const quoted = OFF_TOPIC_INSTRUCTIONS.match(/The line "(.+) \.\.\." names this session's Topic\./)?.[1];
		assert.ok(quoted, "the instruction quotes the start of the host's Topic line");
		const prompt = createProberAgent({ chatId: "c" } as never, {
			engine: recording().engine, chatId: "c", toolToggles: { research: false, pdf: false }, topic: findTopic("accounting")!,
			pluginContributions: () => ({ instructions: instructions.filter(i => i.agents.includes("prober")).map(i => i.text), tools: [] }),
		}).state.systemPrompt;
		assert.ok(prompt.includes(`${quoted} Accounting.`) && prompt.includes(OFF_TOPIC_INSTRUCTIONS));
	});

	it("the Switch carries both Topics and the student's latest goal, and refuses an offer that cannot apply", async () => {
		const said = (text: string) => ({ role: "user", content: text, timestamp: 0 }) as ChatRecord["messages"][number];
		const { tools } = activate({
			accounting: { topic: "accounting" as TopicId, messages: [said("teach me Spanish"), said("teach me LBO returns")] },
			untagged: { messages: [said("teach me LBO returns")] },
			unstated: { topic: "accounting" as TopicId, messages: [] },
		});
		const result = await offer(tools, "accounting", "lbo");
		assert.deepEqual(result.details, { from: { id: "accounting", label: "Accounting" }, to: { id: "lbo", label: "LBO" }, goal: "teach me LBO returns" });
		await assert.rejects(offer(tools, "accounting", "accounting"), /Accounting is this session's Topic/);
		await assert.rejects(offer(tools, "accounting", "brain-teasers"), /Unknown Topic ID/);
		await assert.rejects(offer(tools, "untagged", "lbo"), /no Topic/);
		await assert.rejects(offer(tools, "unstated", "lbo"), /not stated a goal/);
	});

	it("a goal made concrete through ask_user_question carries its answers, but not quiz answers", async () => {
		const said = (text: string) => ({ role: "user", content: text, timestamp: 0 }) as ChatRecord["messages"][number];
		const answered = (toolName: string, details: unknown) => ({ role: "toolResult", toolName, toolCallId: toolName, content: [], details, isError: false, timestamp: 0 }) as unknown as ChatRecord["messages"][number];
		const { tools } = activate({
			clarified: { topic: "accounting" as TopicId, messages: [
				said("Help me prepare"),
				answered("ask_user_question", { kind: "ask", answers: [{ index: 2, label: "LBO returns" }], other: "mostly IRR", dontKnow: false }),
				answered("quiz", { kind: "quiz", answers: [{ index: 1, label: "Debt paydown" }], dontKnow: false }),
			] },
		});
		const result = await offer(tools, "clarified", "lbo");
		assert.equal((result.details as { goal: string }).goal, "Help me prepare\nLBO returns\nmostly IRR");
	});
});
