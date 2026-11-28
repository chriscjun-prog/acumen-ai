import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Subtopic, SubtopicId } from "../plugins/ib/src/curriculum.ts";
import { graphPage, type GraphPageInput, type GraphSubtopic } from "../plugins/ib/src/graph-page.ts";
import { loadBank } from "../plugins/ib/src/bank.ts";
import { loadCurriculum } from "../plugins/ib/src/curriculum.ts";
import { deckCards } from "../plugins/ib/src/deck.ts";
import type { AnswerRow, CardId, IdeaId, IsoDate } from "../plugins/ib/src/practice-record.ts";
import type { TopicId } from "../plugins/ib/src/topics.ts";

const TODAY = "2026-11-28" as IsoDate;
const day = (offset: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10) as IsoDate;
const I = (id: string) => id as IdeaId;

const subtopic = (id: string, topic: string, label: string): Subtopic => ({ id: id as SubtopicId, topic: topic as TopicId, label });
const curriculum: GraphPageInput["curriculum"] = {
	subtopics: [
		subtopic("dcf.fcf", "dcf", "Free cash flow"),
		subtopic("accounting.basics", "accounting", "Statement basics"),
		subtopic("accounting.wc", "accounting", "Working capital"),
		subtopic("accounting.tax", "accounting", "Taxes"),
		subtopic("accounting.da", "accounting", "D&A"),
		subtopic("accounting.leases", "accounting", "Leases"),
	],
	ideas: [
		{ id: I("basics-1"), subtopic: "accounting.basics" as SubtopicId, prereqs: [] },
		{ id: I("basics-2"), subtopic: "accounting.basics" as SubtopicId, prereqs: [I("basics-1")] },
		{ id: I("wc-1"), subtopic: "accounting.wc" as SubtopicId, prereqs: [I("basics-1"), I("basics-2")] },
		{ id: I("tax-1"), subtopic: "accounting.tax" as SubtopicId, prereqs: [] },
		{ id: I("da-1"), subtopic: "accounting.da" as SubtopicId, prereqs: [] },
		{ id: I("leases-1"), subtopic: "accounting.leases" as SubtopicId, prereqs: [] },
		{ id: I("fcf-1"), subtopic: "dcf.fcf" as SubtopicId, prereqs: [I("wc-1"), I("tax-1")] },
	],
};

let rows = 0;
function answer(ideas: string[], on: IsoDate, result: AnswerRow["result"], card = `card-${rows}`): AnswerRow {
	const fields = { id: `row-${rows++}`, session: "chat_1", card: card as CardId, ideas: ideas.map(I), topic: "accounting" as TopicId, day: on };
	if (result === "right" || result === "skipped") return { ...fields, result, hints: 0 };
	if (result === "hinted") return { ...fields, result, hints: 1, missClass: null, missedIdeas: [] };
	return { ...fields, result, hints: 1, missClass: "execution", missedIdeas: [] };
}

function page(answers: AnswerRow[], taught: Record<string, IsoDate> = {}, cards: { ideas: IdeaId[] }[] = []) {
	return graphPage({ curriculum, cards, answers, taught: new Map(Object.entries(taught).map(([id, on]) => [I(id), on])), today: TODAY });
}
function node(result: ReturnType<typeof page>, id: string): GraphSubtopic {
	const found = result.topics.flatMap(topic => topic.subtopics).find(s => s.id === id);
	assert.ok(found, `${id} is on the page`);
	return found;
}

describe("the graph page's data", () => {
	it("groups the Subtopics under their Topics in Home's order, whatever order the curriculum file lists them", () => {
		assert.deepEqual(page([]).topics.map(topic => [topic.id, topic.label, topic.subtopics.map(s => s.id)]), [
			["accounting", "Accounting", ["accounting.basics", "accounting.wc", "accounting.tax", "accounting.da", "accounting.leases"]],
			["dcf", "DCF", ["dcf.fcf"]],
		]);
	});

	it("draws the whole curriculum gray for a student with no record and nothing taught", () => {
		const result = page([]);
		assert.equal(result.topics.flatMap(topic => topic.subtopics).length, curriculum.subtopics.length);
		for (const s of result.topics.flatMap(topic => topic.subtopics)) {
			assert.equal(s.state, null, `${s.id} is gray`);
			assert.equal(s.history, null, `${s.id} has no history`);
		}
	});

	it("shows a Subtopic as Shaky after one missed card on it, with 0 right, 1 missed · today", () => {
		const shaky = node(page([answer(["wc-1"], TODAY, "missed")]), "accounting.wc");
		assert.equal(shaky.state, "shaky");
		assert.equal(shaky.history, "0 right, 1 missed · today");
	});

	it("gives each label its Subtopic and leaves the untouched ones gray", () => {
		const result = page([
			answer(["wc-1"], day(-2), "missed"),
			answer(["da-1"], day(-1), "right"),
			answer(["basics-1", "basics-2"], day(-3), "right"),
			answer(["basics-1", "basics-2"], day(-2), "right"),
			answer(["leases-1"], TODAY, "skipped"),
		], { "tax-1": day(-4) });
		assert.deepEqual(result.topics[0]!.subtopics.map(s => [s.id, s.state]), [
			["accounting.basics", "solid"],
			["accounting.wc", "shaky"],
			["accounting.tax", "taught"],
			["accounting.da", "holding"],
			["accounting.leases", null],
		]);
		assert.equal(node(result, "dcf.fcf").state, null);
	});

	it("counts the history by card, with the last day it was answered", () => {
		const result = page([
			answer(["basics-1", "basics-2"], day(-9), "right"),
			answer(["basics-1"], day(-5), "missed"),
			answer(["basics-2"], day(-3), "hinted"),
			answer(["basics-1"], day(-2), "right"),
			answer(["basics-1"], day(-1), "skipped"),
		]);
		assert.equal(node(result, "accounting.basics").history, "2 right, 1 with a hint, 1 missed · 2 days ago");
		assert.equal(node(page([answer(["da-1"], day(-1), "right")]), "accounting.da").history, "1 right, 0 missed · yesterday");
		assert.equal(node(page([answer(["da-1"], day(-1), "hinted"), answer(["da-1"], TODAY, "hinted")]), "accounting.da").history, "0 right, 2 with hints, 0 missed · today");
	});

	it("counts a card on Ideas from two Subtopics once in each", () => {
		const result = page([answer(["wc-1", "fcf-1"], TODAY, "right")], {}, [{ ideas: [I("wc-1"), I("fcf-1")] }, { ideas: [I("wc-1")] }]);
		assert.equal(node(result, "accounting.wc").history, "1 right, 0 missed · today");
		assert.equal(node(result, "dcf.fcf").history, "1 right, 0 missed · today");
		assert.equal(node(result, "accounting.wc").cards, 2);
		assert.equal(node(result, "dcf.fcf").cards, 1);
		assert.equal(node(result, "accounting.tax").cards, 0);
	});

	it("draws one edge per pair of Subtopics whose Ideas are prerequisites, across Topics, and none inside a Subtopic", () => {
		assert.deepEqual(page([]).edges, [
			{ from: "accounting.basics", to: "accounting.wc" },
			{ from: "accounting.wc", to: "dcf.fcf" },
			{ from: "accounting.tax", to: "dcf.fcf" },
		]);
	});

	it("hands Learn this each Subtopic's Ideas", () => {
		assert.deepEqual(node(page([]), "accounting.basics").ideas, ["basics-1", "basics-2"]);
	});
});

describe("the graph page on the content checkout", { skip: !process.env.LH_CONTENT_DIR && "set LH_CONTENT_DIR to a content checkout" }, () => {
	it("holds every Subtopic once, under its Topic, and every Idea once", () => {
		const content = loadCurriculum(process.env.LH_CONTENT_DIR!);
		const bank = loadBank(process.env.LH_CONTENT_DIR!, content);
		const result = graphPage({ curriculum: content, cards: deckCards(bank.items, []), answers: [], taught: new Map(), today: TODAY });
		const drawn = result.topics.flatMap(topic => topic.subtopics);
		assert.equal(drawn.length, content.subtopics.length);
		assert.deepEqual(drawn.flatMap(s => s.ideas).sort(), content.ideas.map(i => i.id).sort());
		const topicOf = new Map(content.subtopics.map(s => [s.id, s.topic]));
		for (const topic of result.topics) for (const s of topic.subtopics) assert.equal(topicOf.get(s.id), topic.id);
		assert.ok(drawn.every(s => s.cards > 0), "every Subtopic has a card to practice");
	});
});
