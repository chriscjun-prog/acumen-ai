import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import {
	RECORD_FILE, RECORD_LOG_FILE, appendRecord, labelIdea, openRecord, readRecord,
	type AnswerRow, type CardId, type IdeaId, type IsoDate, type OwnCard, type RoundSummary,
} from "../plugins/ib/src/practice-record.ts";
import type { SubtopicId } from "../plugins/ib/src/curriculum.ts";
import { ideaStates } from "../plugins/ib/src/deck.ts";
import type { LevelId, TopicId } from "../plugins/ib/src/topics.ts";

const accounting = "accounting" as TopicId;
const scratchDirs: string[] = [];
const scratch = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ib-record-")); scratchDirs.push(dir); return dir; };
after(() => { for (const dir of scratchDirs) fs.rmSync(dir, { recursive: true, force: true }); });

const right = (id: string, card: string, day = "2026-11-27"): AnswerRow =>
	({ id, session: "chat_a", card: card as CardId, ideas: ["n_a" as IdeaId], topic: accounting, day: day as IsoDate, result: "right", hints: 0 });
const missed = (id: string, card: string): Extract<AnswerRow, { result: "missed" }> =>
	({ id, session: "chat_a", card: card as CardId, ideas: ["n_a" as IdeaId], topic: accounting, day: "2026-11-27" as IsoDate, result: "missed", hints: 1, missClass: "execution", missedIdeas: [] });
const ownCard = (id: string, question: string): OwnCard =>
	({ id: id as CardId, session: "chat_a", day: "2026-11-27" as IsoDate, topic: accounting, level: "easy" as LevelId, question, ideas: [labelIdea(question)] });
const summary = (session: string, improved: string[]): RoundSummary =>
	({ session, day: "2026-11-27" as IsoDate, improved: improved as SubtopicId[], revisit: [] });

describe("the Practice Record file", () => {
	it("is empty when nothing was ever written", () => {
		assert.deepEqual(readRecord(scratch()), { answers: [], cards: [], currentSummaries: [] });
	});

	it("keeps each row, and a rewritten row keeps its place with the new result", () => {
		const dir = scratch();
		appendRecord(dir, { answer: missed("chat_a:1", "acc-0001") });
		appendRecord(dir, { answer: right("chat_a:2", "acc-0002") });
		appendRecord(dir, { answer: right("chat_a:1", "acc-0001") });
		assert.deepEqual(readRecord(dir).answers.map(r => [r.id, r.result]), [["chat_a:1", "right"], ["chat_a:2", "right"]]);
	});

	it("keeps the first own card with an ID and the last round summary of a session", () => {
		const dir = scratch();
		appendRecord(dir, { card: ownCard("own-1", "What is EBITDA?") });
		appendRecord(dir, { card: ownCard("own-1", "Something else") });
		appendRecord(dir, { summary: summary("chat_a", ["st_wc"]) });
		appendRecord(dir, { summary: summary("chat_b", ["st_b"]) });
		appendRecord(dir, { summary: summary("chat_a", ["st_other"]) });
		const record = readRecord(dir);
		assert.deepEqual(record.cards.map(c => c.question), ["What is EBITDA?"]);
		assert.deepEqual(record.currentSummaries.map(s => [s.session, s.improved]), [["chat_a", ["st_other"]], ["chat_b", ["st_b"]]], "a left-open summary rewritten later keeps the rewrite");
	});

	it("keeps a round summary only until its session answers again, and a later one makes it current", () => {
		const dir = scratch();
		const store = openRecord(dir);
		store.append({ summary: summary("chat_a", ["st_wc"]) });
		store.append({ answer: { ...right("chat_b:1", "acc-0001"), session: "chat_b" } });
		assert.deepEqual(store.read().currentSummaries.map(s => s.session), ["chat_a"], "another session's answer leaves it");
		store.append({ answer: right("chat_a:9", "acc-0009") });
		assert.deepEqual(store.read().currentSummaries, [], "an answer after it, by this store or another, means the session moved on");
		assert.deepEqual(readRecord(dir).currentSummaries, []);
		store.append({ summary: summary("chat_a", ["st_wc"]) });
		assert.deepEqual(store.read().currentSummaries.map(s => s.improved), [["st_wc"]]);
	});

	it("writes a summary line the version before this one can still read", () => {
		const line = JSON.stringify({ summary: summary("chat_a", ["st_wc"]) });
		assert.deepEqual(JSON.parse(line).summary.revisit, []);
		const dir = scratch();
		appendRecord(dir, { summary: { ...summary("chat_a", []), revisit: ["st_dt" as SubtopicId] } });
		assert.match(fs.readFileSync(path.join(dir, RECORD_LOG_FILE), "utf8"), /"revisit":\["st_dt"\]/, "a revisit entry is a Subtopic ID, as D1's reader expects");
	});

	it("keeps the last round summary when a store that read the first one reads again", () => {
		const dir = scratch();
		const store = openRecord(dir);
		store.append({ summary: summary("chat_a", ["st_wc"]) });
		assert.deepEqual(store.read().currentSummaries.map(s => s.improved), [["st_wc"]]);
		appendRecord(dir, { summary: summary("chat_a", ["st_other"]) });
		assert.deepEqual(store.read().currentSummaries.map(s => s.improved), [["st_other"]]);
	});

	it("skips a torn append and reads the lines around it", () => {
		const dir = scratch();
		appendRecord(dir, { answer: right("chat_a:1", "acc-0001") });
		fs.appendFileSync(path.join(dir, RECORD_LOG_FILE), '{"answer":{"id":"chat_a:2"\n');
		appendRecord(dir, { answer: right("chat_a:3", "acc-0003") });
		assert.deepEqual(readRecord(dir).answers.map(r => r.id), ["chat_a:1", "chat_a:3"]);
	});

	it("starts a new line after a torn last line, so the next answer is kept", () => {
		const dir = scratch();
		appendRecord(dir, { answer: right("chat_a:1", "acc-0001") });
		fs.appendFileSync(path.join(dir, RECORD_LOG_FILE), '{"answer":{"id":"chat_a:2"');
		appendRecord(dir, { answer: right("chat_a:3", "acc-0003") });
		assert.deepEqual(readRecord(dir).answers.map(r => r.id), ["chat_a:1", "chat_a:3"]);
	});

	it("throws on a line that is JSON but not an entry, naming the line", () => {
		const dir = scratch();
		appendRecord(dir, { answer: right("chat_a:1", "acc-0001") });
		fs.appendFileSync(path.join(dir, RECORD_LOG_FILE), `${JSON.stringify({ answer: { ...right("chat_a:2", "acc-0002"), result: "solid" } })}\n`);
		assert.throws(() => readRecord(dir), /practice-record\.jsonl:2: /);
	});

	const invalid: Array<[string, AnswerRow]> = [
		["a miss on an Idea the card does not carry", { ...missed("chat_a:1", "acc-0001"), missedIdeas: ["n_other" as IdeaId] }],
		["a hinted answer with no hints", { ...missed("chat_a:1", "acc-0001"), result: "hinted", hints: 0 } as unknown as AnswerRow],
		["hints on a right answer", { ...right("chat_a:1", "acc-0001"), hints: 2 } as unknown as AnswerRow],
		["an unknown Topic", { ...right("chat_a:1", "acc-0001"), topic: "poetry" as TopicId }],
	];
	for (const [what, row] of invalid) {
		it(`refuses ${what} and writes nothing`, () => {
			const dir = scratch();
			assert.throws(() => appendRecord(dir, { answer: row }));
			assert.equal(fs.existsSync(path.join(dir, RECORD_LOG_FILE)), false);
		});
	}
});

describe("the version 1 conversion", () => {
	const DAY = "2026-11-20" as IsoDate;
	const entry = (idea: { kind: "proposition"; id: string } | { kind: "label"; text: string }, outcome: "solid" | "missed" | "careless", at: string = DAY) =>
		({ idea, name: "An Idea", topic: accounting, outcome, at, nextReturn: null, ...(outcome === "missed" ? { learnNext: true } : {}) });
	const writeV1 = (dir: string, recaps: unknown[]) => fs.writeFileSync(path.join(dir, RECORD_FILE), JSON.stringify({ version: 1, recaps }));
	const v1 = (dir: string) => writeV1(dir, [
		{ session: "chat_old", at: DAY, entries: [entry({ kind: "proposition", id: "n_465398b5356a" }, "solid"), entry({ kind: "label", text: "  Tax   SHIELD " }, "missed"), entry({ kind: "label", text: "Sign of the change" }, "careless")] },
		{ session: "chat_open", at: DAY, entries: [entry({ kind: "label", text: "Left open" }, "missed")], leftOpenThrough: "reply-2" },
	]);
	const converted = [
		{ id: "v1:chat_old:0", session: "chat_old", card: null, topic: accounting, day: DAY, ideas: ["n_465398b5356a"], result: "right", hints: 0 },
		{ id: "v1:chat_old:1", session: "chat_old", card: null, topic: accounting, day: DAY, ideas: ["label:tax shield"], result: "missed", hints: 0, missClass: null, missedIdeas: [] },
		{ id: "v1:chat_old:2", session: "chat_old", card: null, topic: accounting, day: DAY, ideas: ["label:sign of the change"], result: "missed", hints: 0, missClass: "careless", missedIdeas: [] },
		{ id: "v1:chat_open:0", session: "chat_open", card: null, topic: accounting, day: DAY, ideas: ["label:left open"], result: "missed", hints: 0, missClass: null, missedIdeas: [] },
	];

	it("reads each Recap entry as a row with no card: solid is right, missed and careless are missed, a left-open Recap too", () => {
		const dir = scratch();
		v1(dir);
		assert.deepEqual(readRecord(dir).answers, converted);
	});

	it("reads the Recaps before the log's card answers, and never writes them into the log", () => {
		const dir = scratch();
		v1(dir);
		appendRecord(dir, { answer: right("chat_a:1", "acc-0001") });
		assert.deepEqual(openRecord(dir).read().answers.map(r => r.id), ["v1:chat_old:0", "v1:chat_old:1", "v1:chat_old:2", "v1:chat_open:0", "chat_a:1"]);
		assert.equal(fs.readFileSync(path.join(dir, RECORD_LOG_FILE), "utf8").trimEnd().split("\n").length, 1, "the log holds only card answers");
	});

	it("reads Recaps and card answers in day order, so older clean cards never clear a newer Recap's miss", () => {
		const dir = scratch();
		appendRecord(dir, { answer: { ...missed("chat_a:1", "acc-0001"), day: "2026-11-21" as IsoDate } });
		appendRecord(dir, { answer: right("chat_b:1", "acc-0002", "2026-11-22") });
		appendRecord(dir, { answer: right("chat_c:1", "acc-0003", "2026-11-23") });
		assert.equal(ideaStates(readRecord(dir).answers).get("n_a" as IdeaId)?.kind, "clear", "two clean days cleared the card miss");
		writeV1(dir, [{ session: "chat_later", at: "2026-11-24", entries: [entry({ kind: "proposition", id: "n_a" }, "missed", "2026-11-24")] }]);
		const answers = readRecord(dir).answers;
		assert.deepEqual(answers.map(r => r.day), ["2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24"]);
		assert.equal(ideaStates(answers).get("n_a" as IdeaId)?.kind, "returning", "the Recap's later miss brings the Idea back");
	});
});
