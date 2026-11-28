import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { AUTO_RECAP_PROMPT, autoRecap, createLeftOpenTrigger, type AutoRecapHost } from "../plugins/ib/src/auto-recap.ts";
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
	{ id: "m1", role: "custom", customType: "graph-context", content: "Propositions: the whole knowledge map" },
	{ id: "m2", role: "user", content: "Practice Accounting" },
	{ id: "m3", role: "assistant", provider: "openrouter", model: "deepseek/flash", stopReason: "toolUse", content: [
		{ type: "text", text: "One problem." },
		{ type: "toolCall", id: "t1", name: "problem", arguments: { statement: "Depreciation rises by 10.", target: ["n_tax"] } },
	] },
	{ id: "m4", role: "toolResult", toolName: "problem", content: [{ type: "text", text: "Problem posed" }] },
	{ id: "m5", role: "custom", customType: "practice-thinking", content: "Your thinking:\nnet income falls by 10" },
	{ id: "m6", role: "assistant", provider: "openrouter", model: "deepseek/flash", stopReason: "toolUse", content: [
		{ type: "toolCall", id: "t2", name: "conclude", arguments: { outcome: "solved", missClass: "execution" } },
	] },
];
const answeredMore = [
	...practiced,
	{ id: "m7", role: "custom", customType: "practice-thinking", content: "Your thinking:\nnet income falls by 7.50" },
	{ id: "m8", role: "assistant", provider: "openrouter", model: "deepseek/flash", stopReason: "stop", content: [{ type: "text", text: "Right this time." }] },
];
const failedReply = (stopReason: "error" | "aborted") => [
	{ id: "f1", role: "user", content: "Practice Accounting" },
	{ id: "f2", role: "assistant", provider: "openrouter", model: "deepseek/flash", stopReason, content: [] },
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
		learning: {
			getSession: (id: string) => sessions.get(id) ?? null,
			listSessions: () => [...sessions.values()].map(s => ({ id: s.id, kind: s.kind === "practice" ? "practice" : "teach", updatedAt: s.updatedAt ?? "2026-11-26T21:00:00.000Z", endedAt: s.endedAt, busy: s.busy === true, messageCount: (s.messages as unknown[]).length, ...(s.cardProgress !== undefined ? { cardProgress: s.cardProgress } : {}) })),
			graph: () => ({ propositions: [{ id: "n_tax", name: "D&A tax shield" }] }),
		},
		inference: { complete: async (request: Request) => { calls.push(request); return reply(request); } },
		now: () => new Date(2026, 10, 26, 21, 30),
	} as unknown as AutoRecapHost;
	const session = (id: string, fields: Record<string, unknown> = {}) => { sessions.set(id, { id, kind: "practice", topic: "accounting", messages: practiced, ...fields }); };
	const recaps = () => fs.existsSync(path.join(dataDirectory, RECORD_FILE)) ? readRecaps(dataDirectory) : [];
	const bytes = () => fs.readFileSync(path.join(dataDirectory, RECORD_FILE), "utf8");
	const names = () => recaps().map(r => [r.session, r.entries.map(e => e.name)]);
	const summarized: string[] = [];
	const summarize = (id: string) => { summarized.push(id); };
	return { host, calls, session, sessions, recaps, names, bytes, summarize, summarized };
}
const settled = (chatId: string) => ({ type: "turn-settled", chatId }) as const;
const started = (chatId: string) => ({ type: "turn-started", chatId }) as const;
const created = (chatId: string) => ({ type: "chat-created", chatId }) as const;
type ObservedEvent = Parameters<ReturnType<typeof createLeftOpenTrigger>["observe"]>[0];
const homeOpened = { type: "home-opened" } as ObservedEvent;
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

	it("records a miss that was never retested as missed, leaves earlier entries as they were, and leaves the session open", async () => {
		const h = harness();
		const earlier = writeRecap(h.host.dataDirectory, "chat_old", [{ idea: { kind: "label", text: "Goodwill" }, name: "Goodwill", topic: "accounting" as TopicId, misses: [] }], "2026-11-20" as IsoDate).recap;
		h.session("chat_a");
		await autoRecap(h.host, "chat_a", live());
		const [old, recap] = h.recaps();
		assert.deepEqual(old, earlier);
		assert.deepEqual(recap!.entries.map(e => [e.name, e.outcome, e.nextReturn]), [["D&A tax shield", "missed", "2026-11-27"]]);
		assert.equal(h.sessions.get("chat_a")!.endedAt, undefined, "only End session ends a Practice session");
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

	it("leaves a reply that failed out of the transcript and asks the model of the last completed reply", async () => {
		const h = harness();
		const aborted = [
			{ id: "m7", role: "custom", customType: "practice-thinking", content: "Your thinking:\nnet income falls by 7.50" },
			{ id: "m8", role: "assistant", provider: "anthropic", model: "claude-x", stopReason: "aborted", content: [
				{ type: "toolCall", id: "t3", name: "conclude", arguments: { outcome: "solved", verdict: "never executed" } },
			] },
		];
		h.session("chat_a", { messages: [...practiced, ...aborted] });
		assert.equal(await autoRecap(h.host, "chat_a", live()), "written");
		const [request] = h.calls;
		assert.deepEqual(request!.model, { provider: "openrouter", id: "deepseek/flash" });
		assert.doesNotMatch(request!.context.messages[0]!.content as string, /never executed/);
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

	it("writes nothing for a session with no completed reply", async () => {
		const h = harness();
		h.session("chat_empty", { messages: [] });
		h.session("chat_error", { messages: failedReply("error") });
		h.session("chat_aborted", { messages: failedReply("aborted") });
		for (const id of ["chat_empty", "chat_error", "chat_aborted"]) assert.equal(await autoRecap(h.host, id, live()), "skipped");
		assert.equal(h.calls.length, 0);
		assert.deepEqual(h.recaps(), []);
	});
});

describe("a session left open", () => {
	it("gets its Recap the next time the learner opens Home, and stays open", async () => {
		const h = harness();
		h.session("chat_a");
		const left = createLeftOpenTrigger(h.host, h.summarize);
		left.observe(homeOpened);
		await until(() => h.recaps().length === 1);
		assert.deepEqual(h.names(), [["chat_a", ["D&A tax shield"]]]);
		assert.equal(h.sessions.get("chat_a")!.endedAt, undefined, "the learner can go back and keep working");
		left.dispose();
	});

	it("writes the Recaps of several sessions one at a time, the least recently used first", async () => {
		const answers: Array<(reply: unknown) => void> = [];
		const h = harness(() => new Promise(resolve => { answers.push(resolve); }));
		h.session("chat_newer", { messages: answeredMore, updatedAt: "2026-11-26T21:00:00.000Z" });
		h.session("chat_older", { updatedAt: "2026-11-26T20:00:00.000Z" });
		const left = createLeftOpenTrigger(h.host, h.summarize);
		left.observe(homeOpened);
		await until(() => h.calls.length === 1);
		await W(20);
		assert.equal(h.calls.length, 1, "one model call at a time");
		assert.doesNotMatch(h.calls[0]!.context.messages[0]!.content as string, /Right this time/, "the older session goes first");
		answers[0]!(recapReply([{ proposition: "n_tax", misses: [] }]));
		await until(() => h.calls.length === 2);
		answers[1]!(recapReply([{ proposition: "n_tax", misses: ["cue"] }]));
		await until(() => h.recaps().length === 2);
		assert.deepEqual(h.recaps().map(r => [r.session, r.entries.map(e => e.outcome)]), [["chat_older", ["solid"]], ["chat_newer", ["missed"]]], "the newest practice is the latest entry for the Idea");
	});

	it("writes nothing on a later Home open when nothing more was answered", async () => {
		const h = harness();
		h.session("chat_a");
		const left = createLeftOpenTrigger(h.host, h.summarize);
		left.observe(homeOpened);
		await until(() => h.recaps().length === 1);
		const written = h.bytes();
		left.observe(homeOpened);
		left.observe(created("chat_new"));
		await W(40);
		assert.equal(h.calls.length, 1);
		assert.equal(h.bytes(), written);
	});

	it("rewrites it once after the learner comes back and answers more, as the newest Recap", async () => {
		const replies = [recapReply([{ proposition: "n_tax", misses: [] }]), recapReply([{ proposition: "n_tax", misses: [] }])];
		const h = harness(() => replies.shift());
		h.session("chat_a");
		const left = createLeftOpenTrigger(h.host, h.summarize);
		left.observe(homeOpened);
		await until(() => h.recaps().length === 1);
		writeRecap(h.host.dataDirectory, "chat_b", [{ idea: { kind: "label", text: "Goodwill" }, name: "Goodwill", topic: "accounting" as TopicId, misses: [] }], "2026-11-26" as IsoDate);
		h.sessions.get("chat_a")!.messages = answeredMore;
		left.observe(homeOpened);
		await until(() => h.calls.length === 2);
		await until(() => h.recaps().at(-1)?.session === "chat_a");
		const rewritten = h.bytes();
		left.observe(homeOpened);
		await W(40);
		assert.equal(h.calls.length, 2, "the rewrite happens once");
		assert.equal(h.bytes(), rewritten);
		assert.deepEqual(h.recaps().map(r => r.session), ["chat_b", "chat_a"]);
		assert.deepEqual(h.recaps()[1]!.entries.map(e => [e.name, e.outcome, e.nextReturn]), [["D&A tax shield", "solid", "2026-11-29"]], "the summary it replaced is not counted as an earlier session");
		assert.equal(h.sessions.get("chat_a")!.endedAt, undefined);
	});

	it("gives End session the last word: it replaces the summary and ends the session, and Home leaves it", async () => {
		const h = harness();
		h.session("chat_a");
		const left = createLeftOpenTrigger(h.host, h.summarize);
		left.observe(homeOpened);
		await until(() => h.recaps().length === 1);
		h.sessions.get("chat_a")!.messages = answeredMore;
		await recapTool(h.host, { chatId: "chat_a", agent: "practice" }).execute("end", { ideas: [{ label: "Goodwill", misses: ["cue"] }] });
		assert.deepEqual(h.names(), [["chat_a", ["Goodwill"]]]);
		assert.ok(h.sessions.get("chat_a")!.endedAt);
		const ended = h.bytes();
		left.observe(homeOpened);
		await W(40);
		assert.equal(h.calls.length, 1);
		assert.equal(h.bytes(), ended);
	});

	it("finishes an End session the server stopped between its Recap and the end, writing nothing", async () => {
		const h = harness();
		h.session("chat_a");
		writeRecap(h.host.dataDirectory, "chat_a", [{ idea: { kind: "label", text: "Goodwill" }, name: "Goodwill", topic: "accounting" as TopicId, misses: [] }], "2026-11-26" as IsoDate);
		const written = h.bytes();
		const left = createLeftOpenTrigger(h.host, h.summarize);
		left.observe(homeOpened);
		await until(() => h.sessions.get("chat_a")!.endedAt !== undefined);
		assert.equal(h.calls.length, 0);
		assert.equal(h.bytes(), written);
	});

	it("gets its Recap when the learner starts another session, and the new one does not", async () => {
		const h = harness();
		h.session("chat_a");
		h.session("chat_new");
		const left = createLeftOpenTrigger(h.host, h.summarize);
		left.observe(created("chat_new"));
		await until(() => h.recaps().length === 1);
		await W(20);
		assert.deepEqual(h.names().map(([id]) => id), ["chat_a"]);
		assert.equal(h.sessions.get("chat_a")!.endedAt, undefined);
		assert.equal(h.sessions.get("chat_new")!.endedAt, undefined);
	});

	it("gives a card session its round summary from code, with no model call, and leaves it open", async () => {
		const h = harness();
		h.session("chat_cards", { cardProgress: { done: 1, total: 3 } });
		h.session("chat_new", { cardProgress: { done: 0, total: 3 } });
		h.session("chat_cards_ended", { cardProgress: { done: 2, total: 3 }, endedAt: "2026-11-26T20:00:00.000Z" });
		h.session("chat_cards_grading", { cardProgress: { done: 2, total: 3 }, busy: true });
		const left = createLeftOpenTrigger(h.host, h.summarize);
		left.observe(homeOpened);
		left.observe(created("chat_new"));
		await W(40);
		assert.deepEqual(h.summarized, ["chat_cards", "chat_new", "chat_cards"], "Home writes every open card session's summary, and a new session writes the others'");
		assert.equal(h.calls.length, 0);
		assert.deepEqual(h.recaps(), []);
		assert.equal(h.sessions.get("chat_cards")!.endedAt, undefined);
	});

	it("needs no timer: nothing is written until Home opens or a session starts", async () => {
		const h = harness();
		h.session("chat_a");
		const left = createLeftOpenTrigger(h.host, h.summarize);
		for (const event of [started("chat_a"), settled("chat_a"), { type: "chats-changed" } as ObservedEvent]) left.observe(event);
		await W(40);
		assert.equal(h.calls.length, 0);
		assert.deepEqual(h.recaps(), []);
	});

	it("leaves a Learn session, an ended session, a session with a turn running, one never answered and one whose only reply failed", async () => {
		const h = harness();
		h.session("chat_learn", { kind: "teach" });
		h.session("chat_ended", { endedAt: "2026-11-26T20:00:00.000Z" });
		h.session("chat_busy", { busy: true });
		h.session("chat_unanswered", { messages: [{ role: "user", content: "Practice Accounting" }] });
		h.session("chat_empty", { messages: [] });
		h.session("chat_failed", { messages: failedReply("error") });
		const left = createLeftOpenTrigger(h.host, h.summarize);
		left.observe(homeOpened);
		await W(40);
		assert.equal(h.calls.length, 0);
		assert.deepEqual(h.recaps(), []);
	});

	it("writes once when Home opens twice while the Recap is being written", async () => {
		let answer!: (reply: unknown) => void;
		const h = harness(() => new Promise(resolve => { answer = resolve; }));
		h.session("chat_a");
		const left = createLeftOpenTrigger(h.host, h.summarize);
		left.observe(homeOpened);
		left.observe(homeOpened);
		await until(() => h.calls.length === 1);
		answer(recapReply(taxShield));
		await until(() => h.recaps().length === 1);
		left.observe(homeOpened);
		await W(20);
		assert.equal(h.calls.length, 1, "nothing more was answered");
	});

	it("gives End session the only Recap when it is pressed while the automatic Recap runs", async () => {
		let answer!: (reply: unknown) => void;
		const h = harness(() => new Promise(resolve => { answer = resolve; }));
		h.session("chat_a");
		const left = createLeftOpenTrigger(h.host, h.summarize);
		left.observe(homeOpened);
		await until(() => h.calls.length === 1);
		left.observe(started("chat_a"));
		assert.equal(h.calls[0]!.signal?.aborted, true, "the End session turn cancels the automatic Recap's model call");
		await recapTool(h.host, { chatId: "chat_a", agent: "practice" }).execute("end", { ideas: [{ label: "Goodwill", misses: ["cue"] }] });
		answer(recapReply(taxShield));
		await W(20);
		assert.deepEqual(h.names(), [["chat_a", ["Goodwill"]]]);
	});

	it("leaves the session open for a learner who comes back while the Recap runs, and tries again on the next Home open", async () => {
		let answer!: (reply: unknown) => void;
		const h = harness(() => new Promise(resolve => { answer = resolve; }));
		h.session("chat_a");
		const left = createLeftOpenTrigger(h.host, h.summarize);
		left.observe(homeOpened);
		await until(() => h.calls.length === 1);
		left.observe(started("chat_a"));
		answer(recapReply(taxShield));
		await W(20);
		assert.deepEqual(h.recaps(), []);
		assert.equal(h.sessions.get("chat_a")!.endedAt, undefined);
		left.observe(homeOpened);
		await until(() => h.calls.length === 2);
		answer(recapReply(taxShield));
		await until(() => h.recaps().length === 1);
	});

	it("tries a failed Recap again on the next Home open", async () => {
		const replies = [{ role: "assistant", content: [{ type: "text", text: "Here is a summary." }], stopReason: "stop" }, recapReply(taxShield)];
		const h = harness(() => replies.shift());
		h.session("chat_a");
		const left = createLeftOpenTrigger(h.host, h.summarize);
		left.observe(homeOpened);
		await until(() => h.calls.length === 1);
		await W(20);
		assert.deepEqual(h.recaps(), []);
		assert.equal(h.sessions.get("chat_a")!.endedAt, undefined);
		left.observe(homeOpened);
		await until(() => h.recaps().length === 1);
		assert.equal(h.calls.length, 2);
	});
});
