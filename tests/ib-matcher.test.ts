import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SubtopicId } from "../plugins/ib/src/curriculum.ts";
import { questionMatcher, type MatcherContent } from "../plugins/ib/src/matcher.ts";
import type { IdeaId } from "../plugins/ib/src/practice-record.ts";
import type { LevelId, TopicId } from "../plugins/ib/src/topics.ts";

const idea = (id: string, subtopic: string, name: string, statement: string) => ({ id: id as IdeaId, subtopic: subtopic as SubtopicId, name, statement, prereqs: [] });
const item = (topic: string, level: string, ideas: string[], question: string) => ({ topic: topic as TopicId, level: level as LevelId, ideas: ideas as [IdeaId, ...IdeaId[]], question });
const content: MatcherContent = {
	curriculum: {
		subtopics: [
			{ id: "accounting.da" as SubtopicId, topic: "accounting" as TopicId, label: "D&A" },
			{ id: "dcf.tv" as SubtopicId, topic: "dcf" as TopicId, label: "Terminal value" },
			{ id: "dcf.wacc" as SubtopicId, topic: "dcf" as TopicId, label: "WACC" },
		],
		ideas: [
			idea("da-tax-shield", "accounting.da", "Depreciation tax shield", "Depreciation lowers taxable income, so taxes fall by depreciation times the tax rate."),
			idea("tv-gordon", "dcf.tv", "Perpetuity growth terminal value", "Terminal value is next year's free cash flow over WACC less the growth rate."),
			idea("wacc-weights", "dcf.wacc", "Market value weights", "WACC weights debt and equity at market value."),
			idea("fcf-build", "dcf.tv", "Free cash flow build", "Unlevered free cash flow starts from EBIT after tax."),
		],
	},
	bank: {
		items: [
			item("dcf", "medium", ["tv-gordon", "wacc-weights"], "How do you calculate terminal value with the perpetuity growth method?"),
			item("dcf", "medium", ["tv-gordon", "fcf-build"], "Why must the perpetuity growth rate stay below WACC in a terminal value?"),
			item("dcf", "hard", ["wacc-weights"], "Why do you weight debt and equity at market value in WACC?"),
			item("accounting", "easy", ["da-tax-shield"], "Depreciation rises by $10. How do the three statements change?"),
			item("valuation", "easy", ["da-tax-shield"], "Why does depreciation create a tax shield in a valuation?"),
		],
	},
};
const match = questionMatcher(content);

describe("matching a pasted question", () => {
	it("takes the Ideas, the Level and the main Idea's Topic from the bank questions nearest it", () => {
		const placed = match("How do you calculate a terminal value with the perpetuity growth method?");
		assert.equal(placed?.ideas[0], "tv-gordon");
		assert.equal(placed.topic, "dcf");
		assert.equal(placed.level, "medium");
		assert.ok(placed.ideas.length <= 3);
		assert.ok(placed.ideas.every(id => content.curriculum.ideas.some(i => i.id === id)), `only curriculum Ideas (${placed.ideas.join(", ")})`);
	});

	it("files the card under its main Idea's Topic, not under the near question's", () => {
		const placed = match("Why does depreciation create a tax shield in a valuation?");
		assert.deepEqual([placed?.ideas[0], placed?.topic], ["da-tax-shield", "accounting"]);
	});

	it("falls back to a written label, with the near questions' Topic and Level, when the nearest one shares too little of its wording", () => {
		const question = "What is your favorite memory of growing up near the ocean, and what did it teach you about growth?";
		const placed = match(question);
		assert.equal(placed?.ideas.length, 1);
		assert.match(placed.ideas[0], /^label:what is your favorite memory of growing up near the ocean, and #[0-9a-f]{8}$/, "its opening words and a digest of the whole question");
		assert.equal(placed.topic, "dcf");
		assert.equal(placed.level, "medium");
	});

	it("places a paste that shares no word with the bank but names an Idea, at that Idea's usual Level", () => {
		assert.deepEqual(match("What is unlevered EBIT?"), { topic: "dcf", level: "medium", ideas: ["fcf-build"] });
	});

	it("places nothing that shares no word with any bank question or Idea", () => {
		assert.equal(match("Explain photosynthesis."), null);
		assert.equal(match("   "), null);
	});
});
