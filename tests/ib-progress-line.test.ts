import assert from "node:assert/strict";
import { it } from "node:test";
import { EMPTY_CURRICULUM } from "../plugins/ib/src/curriculum.ts";
import type { AnswerRow, CardId, IdeaId, IsoDate, OwnCard } from "../plugins/ib/src/practice-record.ts";
import { progressLines } from "../plugins/ib/src/progress-line.ts";
import { TOPICS, type LevelId, type TopicId } from "../plugins/ib/src/topics.ts";

const TOPIC_IDS = TOPICS.topics.map(topic => topic.id);
const DAY = "2026-11-27" as IsoDate;
const item = (id: string, ideas: [string, ...string[]], topic = "accounting", level = "easy") =>
	({ id, topic: topic as TopicId, level: level as LevelId, ideas: ideas as [IdeaId, ...IdeaId[]] });
const BANK = [
	item("acc-1", ["shield"]), item("acc-2", ["shield"], "accounting", "hard"), item("acc-3", ["accrual"], "accounting", "medium"),
	item("dcf-1", ["wacc"], "dcf"), item("dcf-2", ["terminal"], "dcf"),
];
const content = { bank: { items: BANK }, curriculum: EMPTY_CURRICULUM };
let rows = 0;
const row = (card: string, ideas: string[], result: "right" | "missed" | "skipped", topic = "accounting"): AnswerRow => {
	const fields = { id: `row-${rows++}`, session: "chat_a", card: card as CardId, ideas: ideas as IdeaId[], topic: topic as TopicId, day: DAY };
	return result === "missed" ? { ...fields, result, hints: 1, missClass: "execution", missedIdeas: [] } : { ...fields, result, hints: 0 };
};
const lines = (answers: AnswerRow[], cards: OwnCard[] = []) => progressLines({ answers, cards }, content, [...TOPIC_IDS, "free-for-all"]);

it("a Topic never practiced shows 0 of its cards, and a Topic with no cards or an ID that is not a Topic gets no line", () => {
	assert.deepEqual(lines([]), { accounting: "0 / 3 cards", dcf: "0 / 2 cards" });
});

it("one missed Accounting card on one Idea reads 1 / N cards · 1 to revisit", () => {
	assert.equal(lines([row("acc-1", ["shield"], "missed")]).accounting, "1 / 3 cards · 1 to revisit");
});

it("revisit counts Ideas, not cards; skips count for nothing; a clean answer adds no revisit", () => {
	const answers = [row("acc-1", ["shield"], "missed"), row("acc-2", ["shield"], "missed"), row("acc-3", ["accrual"], "skipped"), row("dcf-1", ["wacc"], "right", "dcf")];
	assert.deepEqual(lines(answers), { accounting: "2 / 3 cards · 1 to revisit", dcf: "1 / 2 cards" });
});

it("the student's own cards count in their Topic", () => {
	const own: OwnCard = { id: "own-1" as CardId, session: "chat_a", day: DAY, topic: "dcf" as TopicId, level: "easy" as LevelId, question: "Pasted", ideas: ["wacc" as IdeaId] };
	assert.equal(lines([row("own-1", ["wacc"], "missed", "dcf")], [own]).dcf, "1 / 3 cards · 1 to revisit");
});
