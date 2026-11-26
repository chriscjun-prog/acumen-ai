/**
 * The scripted model (build plan F1): LH_SCRIPTED_MODEL=<script.json>
 * answers every agent run from a script, with no provider key.
 *
 * The seams are set BEFORE any config-loading import (the birth-stamp
 * discipline): an isolated LH_DATA_DIR, a script file, and no ambient key,
 * so the Practice turns below can only have been answered by the script.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "lh-scripted-model-"));
process.env.LH_DATA_DIR = path.join(TMP, "data");
delete process.env.OPENROUTER_API_KEY;

const POSE = {
	statement: "A company records $10 of depreciation. What happens to net income at a 25% tax rate?",
	mode: "recall",
	modelSolution: "Net income falls by $7.50: $10 less the $2.50 tax saving.",
};
const CONCLUDE = { outcome: "solved", verdict: "Correct, with the tax shield.", rung: null, missClass: null, retest: false };
const SCRIPT = {
	steps: [
		{ content: [{ type: "text", text: "One to start." }, { type: "toolCall", name: "problem", arguments: POSE }] },
		{ content: [{ type: "toolCall", name: "conclude", arguments: CONCLUDE }] },
		{ content: [{ type: "text", text: "Recap: you used the tax shield." }] },
	],
};
const writeScript = (name: string, body: string) => {
	const file = path.join(TMP, name);
	fs.writeFileSync(file, body);
	return file;
};
process.env.LH_SCRIPTED_MODEL = writeScript("practice.json", JSON.stringify(SCRIPT));

const { EXHAUSTED_TEXT, SCRIPTED_MODEL, parseModelScript, scriptedModel } = await import("../src/agent/scripted-model.ts");
const { handleChatRequest } = await import("../src/server/chat-handler.ts");
const { runningTurn } = await import("../src/server/turn-runs.ts");
const { readSettingsRecord, writeSettingsRecord, stores } = await import("../src/server/stores.ts");
const { sideChats } = await import("../src/server/side-chat.ts");
const { readSettings } = await import("../src/store/settings.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { POST: createChat } = await import("../app/api/chats/route.ts");
const { activeProblemOf } = await import("../src/core/index.ts");

after(() => fs.rmSync(TMP, { recursive: true, force: true }));

describe("script loader", () => {
	const rejects = (raw: unknown, pattern: RegExp) => assert.throws(() => parseModelScript(raw), pattern);

	it("accepts the documented shape", () => {
		assert.deepEqual(parseModelScript(SCRIPT), SCRIPT);
	});

	it("rejects a malformed script with the path of the problem", () => {
		rejects([], /JSON object/);
		rejects({}, /steps must be a non-empty array/);
		rejects({ steps: [] }, /steps must be a non-empty array/);
		rejects({ steps: [{ content: [] }] }, /steps\[0\]\.content must be a non-empty array/);
		rejects({ steps: [{ content: [{ type: "image" }] }] }, /steps\[0\]\.content\[0\]\.type must be "text" or "toolCall"/);
		rejects({ steps: [{ content: [{ type: "text", text: 3 }] }] }, /steps\[0\]\.content\[0\]\.text must be a string/);
		rejects({ steps: [SCRIPT.steps[0], { content: [{ type: "toolCall", arguments: {} }] }] }, /steps\[1\]\.content\[0\]\.name/);
		rejects({ steps: [{ content: [{ type: "toolCall", name: "problem", arguments: [] }] }] }, /arguments must be an object/);
		rejects({ steps: [{ content: [{ type: "toolCall", name: "problem", args: {} }] }] }, /unknown field\(s\) args/);
		rejects({ steps: SCRIPT.steps, step: [] }, /unknown field\(s\) step/);
	});

	it("names the file when it is unreadable or not JSON", () => {
		const missing = path.join(TMP, "missing.json");
		assert.throws(() => scriptedModel({ LH_SCRIPTED_MODEL: missing }), new RegExp(`cannot read ${missing}`));
		const broken = writeScript("broken.json", "{ steps: ");
		assert.throws(() => scriptedModel({ LH_SCRIPTED_MODEL: broken }), new RegExp(`invalid script ${broken}`));
	});
});

describe("the switch", () => {
	const file = process.env.LH_SCRIPTED_MODEL!;

	it("is refused in hosted mode and in production", () => {
		assert.throws(() => scriptedModel({ LH_SCRIPTED_MODEL: file, LH_HOSTED: "1" }), /refused when LH_HOSTED=1/);
		assert.throws(() => scriptedModel({ LH_SCRIPTED_MODEL: file, NODE_ENV: "production" }), /refused when NODE_ENV=production/);
	});

	it("is off when unset", () => {
		assert.equal(scriptedModel({}), null);
	});

	it("puts the scripted model in every slot and drops role overrides; the stored selection is kept", () => {
		const stored = {
			version: 1,
			models: { strong: { model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" } } },
			agent: { models: { extractor: { model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" } } } },
			compaction: { thresholdTokens: 60000 },
		};
		fs.mkdirSync(process.env.LH_DATA_DIR!, { recursive: true });
		fs.writeFileSync(path.join(process.env.LH_DATA_DIR!, "settings.json"), JSON.stringify(stored));
		const seen = readSettingsRecord()!;
		for (const slot of ["strong", "cheap", "vision"] as const) assert.deepEqual(seen.models?.[slot]?.model, SCRIPTED_MODEL);
		assert.equal(seen.agent?.models, undefined);
		// A write of another section (the read-modify-write every route does)
		// leaves the stored selection on disk untouched.
		writeSettingsRecord({ ...seen, compaction: { thresholdTokens: 70000 } });
		const disk = readSettings()!;
		assert.deepEqual(disk.models, stored.models);
		assert.deepEqual(disk.agent?.models, stored.agent.models);
		assert.equal(disk.compaction?.thresholdTokens, 70000);
		fs.rmSync(path.join(process.env.LH_DATA_DIR!, "settings.json"));
	});
});

async function turn(chatId: string, input: unknown): Promise<void> {
	const ack = await handleChatRequest(new Request("http://test/api/chat", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ chatId, input }),
	}));
	assert.equal(ack.status, 200, await ack.clone().text());
	const handle = runningTurn(chatId);
	if (handle) await new Response(handle.subscribe()).text();
}
const assistantText = (chatId: string) => chatStore.getChat(chatId)!.messages
	.filter((m) => m.role === "assistant")
	.flatMap((m) => (m as { content: Array<{ type: string; text?: string }> }).content)
	.filter((block) => block.type === "text")
	.map((block) => block.text);

describe("a Practice session on the scripted model, with no key", () => {
	it("takes the steps in order, then replies with the error text", async () => {
		const res = await createChat(new Request("http://test/api/chats", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ title: "depreciation", kind: "practice" }),
		}));
		const { id } = (await res.json()) as { id: string };
		assert.deepEqual(stores.chatStore.getChat(id)!.settings?.model, SCRIPTED_MODEL, "the new session runs on the scripted model");
		assert.equal(chatStore.getChat(id)!.settings?.model, undefined, "its record keeps no scripted model for when the switch is off");

		await turn(id, { type: "text", text: "practice depreciation" });
		const posed = activeProblemOf(chatStore.getChat(id)!.messages);
		assert.ok(posed, "step 0 posed a problem");
		assert.deepEqual(assistantText(id), ["One to start."]);

		await turn(id, { type: "thinking", problemCallId: posed.toolCallId, text: "It falls by 7.50." });
		assert.equal(activeProblemOf(chatStore.getChat(id)!.messages), null, "step 1 concluded it");
		assert.deepEqual(assistantText(id), ["One to start.", "Recap: you used the tax shield."]);

		await turn(id, { type: "text", text: "next problem" });
		assert.deepEqual(assistantText(id).at(-1), EXHAUSTED_TEXT);
	});
});

describe("a golden-seed chat, which saved another model", () => {
	const golden = "chat_mv293wv5_10656952";
	const seeded = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "golden-data", "chats", `${golden}.json`), "utf8"));
	fs.mkdirSync(path.join(process.env.LH_DATA_DIR!, "chats"), { recursive: true });
	fs.writeFileSync(path.join(process.env.LH_DATA_DIR!, "chats", `${golden}.json`), JSON.stringify(seeded));
	type Assistant = { id: string; role: string; provider: string; content: Array<{ type: string; text?: string }> };
	const lastReply = () => chatStore.getChat(golden)!.messages.findLast((m) => m.role === "assistant") as Assistant;

	it("answers a side question from the script", async () => {
		const reply = lastReply();
		const blockText = reply.content.find((block) => block.type === "text")!.text!;
		const side = await sideChats.ask(golden, { anchor: { messageId: reply.id, partId: `${reply.id}-t0`, blockIndex: 0, blockText }, text: "why?", quotes: [] });
		assert.equal(side.status, 200, await side.clone().text());
		await side.text();
		const thread = chatStore.getChat(golden)!.sideChats![0]!;
		await sideChats.settled(golden, thread.id);
		assert.equal(chatStore.getChat(golden)!.sideChats![0]!.messages.at(-1)!.model, `${SCRIPTED_MODEL.provider}:${SCRIPTED_MODEL.id}`);
	});

	it("continues on the script and keeps its saved model", async () => {
		await turn(golden, { type: "text", text: "continue" });
		assert.equal(lastReply().provider, SCRIPTED_MODEL.provider);
		stores.chatStore.saveSettings(golden, { model: { ...SCRIPTED_MODEL } });
		assert.deepEqual(chatStore.getChat(golden)!.settings, seeded.settings);
	});
});
