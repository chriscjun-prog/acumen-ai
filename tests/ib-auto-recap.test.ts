import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { AUTO_RECAP_PROMPT, autoRecap, createAutoRecap, idleMilliseconds, type AutoRecapHost } from "../plugins/ib/src/auto-recap.ts";
import { RECORD_FILE, readRecaps, writeRecap, type IsoDate } from "../plugins/ib/src/practice-record.ts";
import { recapTool } from "../plugins/ib/src/recap.ts";
import type { TopicId } from "../plugins/ib/src/topics.ts";

const scratchDirs: string[] = [];
after(() => { for (const dir of scratchDirs) fs.rmSync(dir, { recursive: true, force: true }); });
const W = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function until(check: () => boolean, ms = 2000) {
	for (const start = Date.now(); !check(); await W(5)) if (Date.now() - start > ms) throw new Error("timed out");
}

const practiced = [
	{ role: "custom", customType: "graph-context", content: "Propositions: the whole knowledge map" },
	{ role: "user", content: "Practice Accounting" },
	{ role: "assistant", provider: "openrouter", model: "deepseek/flash", content: [
		{ type: "text", text: "One problem." },
		{ type: "toolCall", id: "t1", name: "problem", arguments: { statement: "Depreciation rises by 10.", target: ["n_tax"] } },
	] },
	{ role: "toolResult", toolName: "problem", content: [{ type: "text", text: "Problem posed" }] },
	{ role: "custom", customType: "practice-thinking", content: "Your thinking:\nnet income falls by 10" },
	{ role: "assistant", provider: "openrouter", model: "deepseek/flash", content: [
		{ type: "toolCall", id: "t2", name: "conclude", arguments: { outcome: "solved", missClass: "execution" } },
	] },
];
const recapReply = (ideas: unknown[]) => ({ role: "assistant", content: [{ type: "toolCall", id: "r1", name: "write_recap", arguments: { ideas } }], stopReason: "toolUse" });
const taxShield = [{ proposition: "n_tax", misses: ["execution"] }];

type Request = Parameters<AutoRecapHost["inference"]["complete"]>[0];
function harness(reply: (request: Request) => unknown = () => recapReply(taxShield)) {
	const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "ib-auto-recap-"));
	scratchDirs.push(dataDirectory);
	const sessions = new Map<string, Record<string, unknown>>();
	const calls: Request[] = [];
	const host = {
		dataDirectory,
		endSession: (id: string) => { sessions.get(id)!.endedAt ??= "2026-11-26T21:30:00.000Z"; },
		learning: { getSession: (id: string) => sessions.get(id) ?? null, graph: () => ({ propositions: [{ id: "n_tax", name: "D&A tax shield" }] }) },
		inference: { complete: async (request: Request) => { calls.push(request); return reply(request); } },
		now: () => new Date(2026, 10, 26, 21, 30),
	} as unknown as AutoRecapHost;
	const session = (id: string, fields: Record<string, unknown> = {}) => { sessions.set(id, { id, kind: "practice", topic: "accounting", messages: practiced, ...fields }); };
	const recaps = () => fs.existsSync(path.join(dataDirectory, RECORD_FILE)) ? readRecaps(dataDirectory) : [];
	const names = () => recaps().map(r => [r.session, r.entries.map(e => e.name)]);
	return { host, calls, session, sessions, recaps, names };
}
const settled = (chatId: string) => ({ type: "turn-settled", chatId }) as const;
const started = (chatId: string) => ({ type: "turn-started", chatId }) as const;
const live = () => new AbortController().signal;

describe("the automatic Recap", () => {
	it("running it twice converges to one Recap", async () => {
		const h = harness();
		h.session("chat_a");
		assert.equal(await autoRecap(h.host, "chat_a", live()), "written");
		assert.equal(await autoRecap(h.host, "chat_a", live()), "skipped");
		assert.deepEqual(h.names(), [["chat_a", ["D&A tax shield"]]]);
		assert.equal(h.calls.length, 1);

		const twice = harness();
		twice.session("chat_a");
		await Promise.all([autoRecap(twice.host, "chat_a", live()), autoRecap(twice.host, "chat_a", live())]);
		assert.deepEqual(twice.names(), [["chat_a", ["D&A tax shield"]]]);
	});

	it("records a miss that was never retested as missed, and leaves earlier entries as they were", async () => {
		const h = harness();
		const earlier = writeRecap(h.host.dataDirectory, "chat_old", [{ idea: { kind: "label", text: "Goodwill" }, name: "Goodwill", topic: "accounting" as TopicId, misses: [] }], "2026-11-20" as IsoDate).recap;
		h.session("chat_a");
		await autoRecap(h.host, "chat_a", live());
		const [old, recap] = h.recaps();
		assert.deepEqual(old, earlier);
		assert.deepEqual(recap!.entries.map(e => [e.name, e.outcome, e.nextReturn]), [["D&A tax shield", "missed", "2026-11-27"]]);
		assert.ok(h.sessions.get("chat_a")!.endedAt, "the Recap ends the session");
	});

	it("asks the session's own model in the background, once, with the transcript and only the write_recap tool", async () => {
		const h = harness();
		h.session("chat_a");
		await autoRecap(h.host, "chat_a", live());
		const [request] = h.calls;
		assert.deepEqual(request!.model, { provider: "openrouter", id: "deepseek/flash" });
		assert.equal(request!.purpose, "background");
		assert.equal(request!.context.systemPrompt, AUTO_RECAP_PROMPT);
		assert.deepEqual(request!.context.tools?.map(t => t.name), ["write_recap"]);
		const transcript = request!.context.messages[0]!.content as string;
		assert.match(transcript, /^Topic: Accounting\./);
		assert.match(transcript, /Learner: Practice Accounting/);
		assert.match(transcript, /Practitioner called problem: .*"target":\["n_tax"\]/);
		assert.match(transcript, /\[practice-thinking\] Your thinking:\nnet income falls by 10/);
		assert.doesNotMatch(transcript, /whole knowledge map|Problem posed/);
	});

	it("writes nothing from a reply that ended in an error, even one that carries a write_recap call", async () => {
		const h = harness(() => ({ ...recapReply([]), stopReason: "error", errorMessage: "the stream dropped" }));
		h.session("chat_a");
		await assert.rejects(autoRecap(h.host, "chat_a", live()), /the stream dropped/);
		assert.deepEqual(h.recaps(), []);
		assert.equal(h.sessions.get("chat_a")!.endedAt, undefined);
	});

	it("shows the model which calls the host rejected", async () => {
		const h = harness();
		const rejected = [
			{ role: "assistant", provider: "openrouter", model: "deepseek/flash", content: [{ type: "toolCall", id: "t3", name: "problem", arguments: { statement: "Goodwill?", target: ["n_missing"] } }] },
			{ role: "toolResult", toolName: "problem", isError: true, content: [{ type: "text", text: "target [\"n_missing\"] is not a known proposition" }] },
		];
		h.session("chat_a", { messages: [...practiced, ...rejected] });
		await autoRecap(h.host, "chat_a", live());
		const transcript = h.calls[0]!.context.messages[0]!.content as string;
		assert.match(transcript, /The host rejected problem: target \["n_missing"\] is not a known proposition/);
	});

	it("writes an empty Recap with no model call when no model ever answered", async () => {
		const h = harness();
		h.session("chat_a", { messages: [] });
		assert.equal(await autoRecap(h.host, "chat_a", live()), "written");
		assert.equal(h.calls.length, 0);
		assert.deepEqual(h.names(), [["chat_a", []]]);
	});
});

describe("the idle timer", () => {
	it("writes the Recap of a Practice session left idle", async () => {
		const h = harness();
		h.session("chat_a");
		const idle = createAutoRecap(h.host, 10);
		idle.observe(settled("chat_a"));
		await until(() => h.recaps().length === 1);
		assert.deepEqual(h.names(), [["chat_a", ["D&A tax shield"]]]);
		idle.dispose();
	});

	it("never runs beside a turn: a turn that starts cancels the timer", async () => {
		const h = harness();
		h.session("chat_a");
		const idle = createAutoRecap(h.host, 10);
		idle.observe(settled("chat_a"));
		idle.observe(started("chat_a"));
		await W(40);
		assert.equal(h.calls.length, 0);
		idle.dispose();
	});

	it("gives End session the only Recap when it is pressed while the idle Recap runs", async () => {
		let answer!: (reply: unknown) => void;
		const h = harness(() => new Promise(resolve => { answer = resolve; }));
		h.session("chat_a");
		const idle = createAutoRecap(h.host, 5);
		idle.observe(settled("chat_a"));
		await until(() => h.calls.length === 1);
		idle.observe(started("chat_a"));
		assert.equal(h.calls[0]!.signal?.aborted, true, "the End session turn cancels the idle Recap's model call");
		await recapTool(h.host, { chatId: "chat_a", agent: "practice" }).execute("end", { ideas: [{ label: "Goodwill", misses: ["cue"] }] });
		answer(recapReply(taxShield));
		await W(20);
		assert.deepEqual(h.names(), [["chat_a", ["Goodwill"]]]);
	});

	it("leaves the session open for a learner who comes back while the idle Recap runs", async () => {
		let answer!: (reply: unknown) => void;
		const h = harness(() => new Promise(resolve => { answer = resolve; }));
		h.session("chat_a");
		const idle = createAutoRecap(h.host, 5);
		idle.observe(settled("chat_a"));
		await until(() => h.calls.length === 1);
		idle.observe(started("chat_a"));
		answer(recapReply(taxShield));
		await W(20);
		assert.deepEqual(h.recaps(), []);
		assert.equal(h.sessions.get("chat_a")!.endedAt, undefined);
		idle.observe(settled("chat_a"));
		await until(() => h.calls.length === 2);
		answer(recapReply(taxShield));
		await until(() => h.recaps().length === 1);
	});

	it("never Recaps a Learn session", async () => {
		const h = harness();
		h.session("chat_learn", { kind: undefined });
		h.session("chat_teach", { kind: "teach" });
		const idle = createAutoRecap(h.host, 5);
		idle.observe(settled("chat_learn"));
		idle.observe(settled("chat_teach"));
		await W(40);
		await idle.flush(AbortSignal.timeout(1000));
		assert.equal(h.calls.length, 0);
		assert.deepEqual(h.recaps(), []);
	});

	it("tries a failed Recap again after another idle period", async () => {
		const replies = [{ role: "assistant", content: [{ type: "text", text: "Here is a summary." }], stopReason: "stop" }, recapReply(taxShield)];
		const h = harness(() => replies.shift());
		h.session("chat_a");
		const idle = createAutoRecap(h.host, 10);
		idle.observe(settled("chat_a"));
		await until(() => h.recaps().length === 1);
		assert.equal(h.calls.length, 2);
		idle.dispose();
	});
});

describe("stopping the server", () => {
	it("writes every pending Recap at once and skips a session whose turn is running", async () => {
		const h = harness();
		for (const id of ["chat_a", "chat_b", "chat_busy"]) h.session(id);
		const idle = createAutoRecap(h.host, 60 * 60_000);
		for (const id of ["chat_a", "chat_b", "chat_busy"]) idle.observe(settled(id));
		idle.observe(started("chat_busy"));
		await idle.flush(AbortSignal.timeout(1000));
		assert.deepEqual(h.names().map(([id]) => id).sort(), ["chat_a", "chat_b"]);
		assert.equal(h.sessions.get("chat_busy")!.endedAt, undefined);
		await idle.flush(AbortSignal.timeout(1000));
		assert.equal(h.recaps().length, 2, "a second stop writes nothing more");
	});

	it("waits for an idle Recap that is already running", async () => {
		let answer!: (reply: unknown) => void;
		const h = harness(() => new Promise(resolve => { answer = resolve; }));
		h.session("chat_a");
		const idle = createAutoRecap(h.host, 5);
		idle.observe(settled("chat_a"));
		await until(() => h.calls.length === 1);
		const stopped = idle.flush(AbortSignal.timeout(1000));
		answer(recapReply(taxShield));
		await stopped;
		assert.equal(h.recaps().length, 1);
		assert.equal(h.calls.length, 1);
	});
});

describe("the idle timeout", () => {
	it("is 30 minutes unless LH_AUTO_RECAP_IDLE_SECONDS sets a positive number of seconds", () => {
		assert.equal(idleMilliseconds(undefined), 30 * 60_000);
		assert.equal(idleMilliseconds("2"), 2000);
		assert.equal(idleMilliseconds("0.5"), 500);
		for (const bad of ["", "0", "-5", "soon"]) assert.equal(idleMilliseconds(bad), 30 * 60_000, bad);
	});
});
