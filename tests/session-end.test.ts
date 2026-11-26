import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-session-end-"));
process.env.LH_DATA_DIR = TMP_DATA;

const { POST: end } = await import("../app/api/chats/[id]/end/route.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { handleChatInput } = await import("../src/server/chat-handler.ts");
const { inputAppends, parseChatInput } = await import("../src/core/input-events.ts");
const { newProblemDismissedMarker, newUserMessage, toLlmMessages, asAgentMessages, PRACTICE_PROBLEM_TOOL } = await import("../src/core/native-messages.ts");
const { projectView } = await import("../src/core/index.ts");
const { END_SESSION_TEXT, SESSION_ENDED_ERROR } = await import("../src/core/contracts/chat.ts");
const { createPluginHost } = await import("../src/server/plugin-host.ts");
type LhMessage = import("../src/core/native-messages.ts").LhMessage;

after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

const endRoute = (id: string) => end(new Request(`http://test/api/chats/${id}/end`, { method: "POST" }), { params: Promise.resolve({ id }) });

describe("End session in Learn", () => {
	it("ends the session once, with no turn", async () => {
		const chat = chatStore.createChat("Accounting");
		chatStore.saveMessages(chat.id, [newUserMessage("teach me goodwill")]);
		const res = await endRoute(chat.id);
		assert.equal(res.status, 200);
		const { endedAt } = (await res.json()) as { endedAt: string };
		assert.ok(endedAt);
		const saved = chatStore.getChat(chat.id)!;
		assert.equal(saved.endedAt, endedAt);
		assert.equal(saved.messages.length, 1);
		assert.equal(((await (await endRoute(chat.id)).json()) as { endedAt: string }).endedAt, endedAt, "ending again keeps the first end");
		chatStore.saveMessages(chat.id, saved.messages);
		assert.equal(chatStore.getChat(chat.id)!.endedAt, endedAt, "a later message save keeps the mark");
	});

	it("refuses a Practice session, which ends with its Recap", async () => {
		const chat = chatStore.createChat("Accounting", "practice");
		assert.equal((await endRoute(chat.id)).status, 400);
		assert.equal(chatStore.getChat(chat.id)!.endedAt, undefined);
	});

	it("404s an unknown session", async () => {
		assert.equal((await endRoute("chat_missing")).status, 404);
	});
});

describe("an ended session", () => {
	it("refuses every input with 403, so the wake pipeline parks instead of retrying", async () => {
		const chat = chatStore.createChat("Accounting");
		chatStore.endChat(chat.id);
		const inputs: Array<import("../src/core/input-events.ts").TurnInput> = [{ type: "text", text: "one more thing" }, { type: "continue" }, { type: "steers", steers: [] }];
		for (const input of inputs) {
			const res = await handleChatInput(chat.id, input);
			assert.equal(res.status, 403, input.type);
			assert.equal(((await res.json()) as { error: string }).error, SESSION_ENDED_ERROR);
		}
		assert.equal(chatStore.getChat(chat.id)!.messages.length, 0);
	});
});

describe("End session in Practice", () => {
	const pose: LhMessage[] = [
		{ id: "m_p", role: "assistant", content: [{ type: "toolCall", id: "call_p", name: PRACTICE_PROBLEM_TOOL, arguments: { statement: "s", mode: "recall", modelSolution: "s" } }], api: "faux", provider: "t", model: "t", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "toolUse", timestamp: 1 },
		{ id: "m_r", role: "toolResult", toolCallId: "call_p", toolName: PRACTICE_PROBLEM_TOOL, content: [{ type: "text", text: "posed" }], details: null, isError: false, timestamp: 2 },
	] as LhMessage[];

	it("asks the Practitioner to wrap up, even mid-problem", () => {
		const input = parseChatInput({ type: "end" });
		const appends = inputAppends({ messages: pose, kind: "practice" }, input);
		assert.equal(appends.length, 1);
		const marker = appends[0] as { customType: string; content: string };
		assert.equal(marker.customType, "practice-end");
		assert.equal(marker.content, END_SESSION_TEXT);
		const [model] = toLlmMessages(asAgentMessages(appends)) as Array<{ role: string; content: Array<{ text: string }> }>;
		assert.equal(model!.role, "user");
		assert.match(model!.content[0]!.text, /^\[END SESSION\]/);
		assert.ok(projectView(appends)[0]!.parts.some(p => p.type === "data-practice-end"), "the transcript renders its line");
	});

	it("rides after a pending dismissal, like text", () => {
		const appends = inputAppends({ messages: [...pose, newProblemDismissedMarker("call_p")], kind: "practice" }, { type: "end" });
		assert.equal(appends.length, 3);
		assert.equal((appends[2] as { customType: string }).customType, "practice-end");
	});

	it("is refused outside Practice", () => {
		assert.throws(() => inputAppends({ messages: [] }, { type: "end" }), /practice-session/);
	});
});

describe("PluginBackendContext.endSession", () => {
	it("reaches the host while the plugin is live and refuses once it is disabled", async t => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "plugin-end-"));
		t.after(() => fs.rmSync(root, { recursive: true, force: true }));
		const dir = path.join(root, "plugins", "example", "dist");
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ apiVersion: 1, id: "example", name: "example", version: "1.0.0", minAppVersion: "0.3.0", backend: "backend.cjs" }));
		fs.writeFileSync(path.join(dir, "backend.cjs"), "exports.activate = ctx => { ctx.handle('end', id => { ctx.endSession(id); return true; }); ctx.handle('context', () => ctx); };");
		const ended: string[] = [];
		const host = createPluginHost({
			directory: path.join(root, "plugins"), appVersion: "0.3.7", endSession: id => { ended.push(id); },
			createServices: () => ({ learning: {}, inference: {}, agents: { dispose: async () => {} }, workers: { dispose: async () => {} }, createBackgroundTool() { throw new Error("unused"); } }) as never,
		});
		t.after(() => host.dispose());
		await host.initialize();
		await host.setEnabled("example", true);
		const ctx = await host.call("example", "context") as { endSession(id: string): void };
		assert.equal(await host.call("example", "end", "chat_a"), true);
		assert.deepEqual(ended, ["chat_a"]);
		await host.setEnabled("example", false);
		assert.throws(() => ctx.endSession("chat_b"), /no longer active/);
		assert.deepEqual(ended, ["chat_a"]);
	});
});
