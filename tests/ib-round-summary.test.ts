import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { cardDeck } from "../plugins/ib/src/cards.ts";
import type { Curriculum, SubtopicId } from "../plugins/ib/src/curriculum.ts";
import { RECORD_LOG_FILE, openRecord, type AnswerRow, type CardId, type IdeaId, type IsoDate, type RecordStore } from "../plugins/ib/src/practice-record.ts";
import { roundSummaryView, summarizeLeftOpen, writeRoundSummary } from "../plugins/ib/src/round-summary.ts";
import type { TopicId } from "../plugins/ib/src/topics.ts";

const scratchDirs: string[] = [];
after(() => { for (const dir of scratchDirs) fs.rmSync(dir, { recursive: true, force: true }); });
function scratchRecord(): { record: RecordStore; bytes: () => string } {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ib-round-summary-"));
	scratchDirs.push(dir);
	return { record: openRecord(dir), bytes: () => fs.readFileSync(path.join(dir, RECORD_LOG_FILE), "utf8") };
}

const TODAY = "2026-11-27" as IsoDate;
const now = () => new Date(2026, 10, 27, 9);
const subtopic = (id: string, topic: string, label: string) => ({ id: id as SubtopicId, topic: topic as TopicId, label });
const idea = (id: string, subtopicId: string) => ({ id: id as IdeaId, subtopic: subtopicId as SubtopicId, name: id, statement: "", prereqs: [] });
const curriculum = {
	version: 1,
	subtopics: [subtopic("accounting.working-capital", "accounting", "Working capital"), subtopic("accounting.deferred-taxes", "accounting", "Deferred taxes"), subtopic("dcf.discounting", "dcf", "Discounting")],
	ideas: [idea("wc-cash", "accounting.working-capital"), idea("dt-origin", "accounting.deferred-taxes"), idea("dt-reversal", "accounting.deferred-taxes"), idea("dcf-rate", "dcf.discounting")],
	isIdeaId: () => true,
} as unknown as Curriculum;

let rows = 0;
function row(session: string, ideas: string[], result: "right" | "missed" | "skipped"): AnswerRow {
	const fields = { id: `${session}:${rows++}`, session, card: `acc-${rows}` as CardId, ideas: ideas as IdeaId[], topic: "accounting" as TopicId, day: TODAY };
	return result === "missed" ? { ...fields, result, hints: 1, missClass: "execution", missedIdeas: [] } : { ...fields, result, hints: 0 };
}

describe("the round summary", () => {
	it("is written from the session's rows: one Subtopic improved, one to revisit with the Ideas its Learn this attaches", () => {
		const { record } = scratchRecord();
		record.append({ answer: row("chat_a", ["wc-cash"], "right") });
		record.append({ answer: row("chat_a", ["dt-origin"], "missed") });
		assert.equal(writeRoundSummary({ record, curriculum, now }, "chat_a"), true);
		const [summary] = record.read().currentSummaries;
		assert.deepEqual(summary, { session: "chat_a", day: TODAY, improved: ["accounting.working-capital"], revisit: ["accounting.deferred-taxes"] });
		assert.deepEqual(roundSummaryView({ record, curriculum }, "chat_a"), {
			improved: ["Accounting · Working capital"],
			revisit: [{ topic: "accounting", propositions: ["dt-origin"], label: "Accounting · Deferred taxes" }],
		});
	});

	it("written twice is stored once", () => {
		const { record, bytes } = scratchRecord();
		record.append({ answer: row("chat_a", ["dt-origin"], "missed") });
		writeRoundSummary({ record, curriculum, now }, "chat_a");
		const once = bytes();
		assert.equal(writeRoundSummary({ record, curriculum, now: () => new Date(2026, 10, 28, 9) }, "chat_a"), false, "nothing new was answered, so a later day rewrites nothing");
		assert.equal(bytes(), once);
		assert.equal(record.read().currentSummaries.length, 1);
	});

	it("is rewritten when the session answers more, and the record keeps the last one", () => {
		const { record } = scratchRecord();
		record.append({ answer: row("chat_a", ["dt-origin"], "missed") });
		writeRoundSummary({ record, curriculum, now }, "chat_a");
		record.append({ answer: row("chat_a", ["dcf-rate"], "right") });
		record.append({ answer: row("chat_a", ["dt-reversal"], "missed") });
		assert.equal(writeRoundSummary({ record, curriculum, now }, "chat_a"), true);
		assert.deepEqual(record.read().currentSummaries.map(s => [s.improved, s.revisit]), [[["dcf.discounting"], ["accounting.deferred-taxes"]]]);
		const view = roundSummaryView({ record, curriculum }, "chat_a");
		assert.deepEqual(view?.improved, ["DCF · Discounting"], "a Subtopic from another Topic is named with its own Topic");
		assert.deepEqual(view?.revisit.map(r => r.propositions), [["dt-origin", "dt-reversal"]], "Learn this attaches every Idea of the Subtopic the session left coming back");
	});

	it("in Mixed review, names each Subtopic with its own Topic, and each Learn this opens in that Topic", () => {
		const { record } = scratchRecord();
		record.append({ answer: row("chat_mixed", ["wc-cash"], "right") });
		record.append({ answer: { ...row("chat_mixed", ["dcf-rate"], "missed"), topic: "dcf" as TopicId } });
		record.append({ answer: row("chat_mixed", ["dt-origin"], "missed") });
		writeRoundSummary({ record, curriculum, now }, "chat_mixed");
		assert.deepEqual(roundSummaryView({ record, curriculum }, "chat_mixed"), {
			improved: ["Accounting · Working capital"],
			revisit: [
				{ topic: "accounting", propositions: ["dt-origin"], label: "Accounting · Deferred taxes" },
				{ topic: "dcf", propositions: ["dcf-rate"], label: "DCF · Discounting" },
			],
		});
	});

	it("shows none once the session answers again, so a moved-on or failed final write never shows an older one", () => {
		const { record } = scratchRecord();
		record.append({ answer: row("chat_a", ["dt-origin"], "missed") });
		writeRoundSummary({ record, curriculum, now }, "chat_a");
		record.append({ answer: row("chat_a", ["wc-cash"], "skipped") });
		assert.equal(roundSummaryView({ record, curriculum }, "chat_a"), null);
		assert.equal(writeRoundSummary({ record, curriculum, now }, "chat_a"), true, "the same lists are written again, since more was answered");
		assert.deepEqual(roundSummaryView({ record, curriculum }, "chat_a")?.revisit.map(r => r.label), ["Accounting · Deferred taxes"]);
	});

	it("writes nothing for a session with nothing to show, and shows none", () => {
		const { record } = scratchRecord();
		record.append({ answer: row("chat_a", ["wc-cash"], "skipped") });
		record.append({ answer: row("chat_other", ["wc-cash"], "right") });
		assert.equal(writeRoundSummary({ record, curriculum, now }, "chat_a"), false);
		assert.equal(writeRoundSummary({ record, curriculum, now }, "chat_never"), false);
		assert.deepEqual(record.read().currentSummaries, []);
		assert.equal(roundSummaryView({ record, curriculum }, "chat_a"), null);
	});

	it("drops a Subtopic the curriculum no longer has", () => {
		const { record } = scratchRecord();
		record.append({ summary: { session: "chat_a", day: TODAY, improved: ["accounting.retired" as SubtopicId], revisit: ["accounting.retired" as SubtopicId] } });
		assert.deepEqual(roundSummaryView({ record, curriculum }, "chat_a"), { improved: [], revisit: [] });
	});

	it("is what the card deck writes on Done for now and shows after", () => {
		const { record, bytes } = scratchRecord();
		const deck = cardDeck({ record, now, learning: { getSession: () => null }, taught: () => new Map() }, { curriculum, bank: { items: [], rejects: [] } });
		record.append({ answer: row("chat_a", ["wc-cash"], "right") });
		assert.equal(deck.summary({ chatId: "chat_a" }), null);
		deck.end({ chatId: "chat_a" });
		deck.end({ chatId: "chat_a" });
		assert.deepEqual(deck.summary({ chatId: "chat_a" }), { improved: ["Accounting · Working capital"], revisit: [] });
		assert.equal(bytes().split("\n").filter(line => line.startsWith('{"summary"')).length, 1, "a second Done for now writes nothing");
	});
});

describe("a card session left open", () => {
	type Listed = { id: string; kind?: "practice"; cardProgress?: { done: number; total: number } | null; endedAt?: string; busy?: boolean };
	function leftOpen(sessions: Listed[]) {
		const { record, bytes } = scratchRecord();
		for (const s of sessions) record.append({ answer: row(s.id, ["dt-origin"], "missed") });
		const host = { record, curriculum, now, learning: { listSessions: () => sessions.map(s => ({ kind: "teach", busy: false, ...s })) } } as unknown as Parameters<typeof summarizeLeftOpen>[0];
		const summarized = () => record.read().currentSummaries.map(s => s.session);
		return { host, summarized, bytes };
	}
	const card = (id: string, fields: Partial<Listed> = {}): Listed => ({ id, kind: "practice", cardProgress: { done: 1, total: 3 }, ...fields });

	it("gets its round summary when the learner opens Home, with no model call, and stays open", () => {
		const { host, summarized } = leftOpen([card("chat_cards")]);
		summarizeLeftOpen(host, { type: "home-opened" });
		assert.deepEqual(summarized(), ["chat_cards"]);
	});

	it("gets it when the learner starts another session, and the new session does not", () => {
		const { host, summarized } = leftOpen([card("chat_cards"), card("chat_new", { cardProgress: { done: 0, total: 3 } })]);
		summarizeLeftOpen(host, { type: "chat-created", chatId: "chat_new" });
		assert.deepEqual(summarized(), ["chat_cards"]);
	});

	it("writes once when Home opens again with nothing more answered", () => {
		const { host, bytes } = leftOpen([card("chat_cards")]);
		summarizeLeftOpen(host, { type: "home-opened" });
		const once = bytes();
		summarizeLeftOpen(host, { type: "home-opened" });
		assert.equal(bytes(), once);
	});

	it("leaves a Learn session, a Practice session without cards, an ended session and one still grading", () => {
		const { host, summarized } = leftOpen([
			{ id: "chat_learn" }, { id: "chat_model_posed", kind: "practice" },
			card("chat_ended", { endedAt: "2026-11-27T08:00:00.000Z" }), card("chat_grading", { busy: true }),
		]);
		summarizeLeftOpen(host, { type: "home-opened" });
		assert.deepEqual(summarized(), []);
	});

	it("needs no timer: no other event writes it", () => {
		const { host, summarized } = leftOpen([card("chat_cards")]);
		for (const type of ["turn-started", "turn-settled", "chats-changed", "record-changed"]) summarizeLeftOpen(host, { type, chatId: "chat_cards" });
		assert.deepEqual(summarized(), []);
	});
});
