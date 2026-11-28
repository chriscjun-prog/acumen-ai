#!/usr/bin/env node
// Seed an instance for the ways-in feature: a synthetic curriculum and bank
// in <instance>/content across Accounting, DCF and LBO (never real bank text),
// and a Practice Record with two Ideas due back. The LBO Idea was missed three
// times and is the weakest; the Accounting one was missed once, earlier, so it
// has been due longer.
//   node .claude/skills/verify-acumen/scripts/seed-ways-in.mjs <instance dir>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { localDay } from "./seed-deck.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const topics = JSON.parse(fs.readFileSync(path.resolve(here, "../../../../content/topics.json"), "utf8"));

export const EARLIER_SESSION = "chat_ways_earlier";
const subtopic = (topic) => ({ id: `${topic}.ways-in`, topic, label: "Ways in" });
const idea = (id, topic, name) => ({ id, subtopic: `${topic}.ways-in`, name, statement: `Synthetic statement for ${name}.`, prereqs: [] });
export const IDEAS = {
	weakest: idea("ways-lbo-returns", "lbo", "Synthetic buyout returns"),
	longest: idea("ways-acc-accrual", "accounting", "Synthetic accrual timing"),
	terminal: idea("ways-dcf-terminal", "dcf", "Synthetic terminal value"),
	other: idea("ways-acc-other", "accounting", "Synthetic other accounting"),
	lboOther: idea("ways-lbo-other", "lbo", "Synthetic other buyout"),
};
const item = (id, topic, ideaId, question) => ({
	id, topic, level: "easy", kind: "conceptual", numeric: null, ideas: [ideaId], question,
	modelAnswer: `Synthetic model answer for ${id}.`, rubric: [], commonWrongAnswers: [],
	source: { card: 0, fundamentals: false, reported: [], round: null },
	review: { status: "draft", drafted: [], reviewer: null, notes: "verify-acumen seed" },
});
export const CARDS = {
	weakest: item("lbo-9101", "lbo", IDEAS.weakest.id, "Synthetic card: what drives the equity returns of a leveraged buyout?"),
	longest: item("acc-9201", "accounting", IDEAS.longest.id, "Synthetic card: why does accrued revenue differ from the cash received?"),
	terminal: item("dcf-9301", "dcf", IDEAS.terminal.id, "Synthetic card: in a DCF, how do you calculate terminal value with the perpetuity growth method?"),
	terminalOther: item("dcf-9302", "dcf", IDEAS.terminal.id, "Synthetic card: why must the perpetuity growth rate stay below the discount rate in a terminal value?"),
	other: item("acc-9202", "accounting", IDEAS.other.id, "Synthetic card: where does a prepaid expense sit on the balance sheet?"),
	lboOther: item("lbo-9102", "lbo", IDEAS.lboOther.id, "Synthetic card: why does a buyout sponsor want a stable cash flow?"),
};
/** What the feature pastes: a DCF question close to dcf-9301's wording, and one that shares no word with the bank. */
export const PASTE = "In a DCF, how would you calculate terminal value using the perpetuity growth method?";
export const UNPLACEABLE = "Explain photosynthesis.";

const missed = (n, card, day) => `${JSON.stringify({ answer: { id: `${EARLIER_SESSION}:${n}`, session: EARLIER_SESSION, card: card.id, ideas: card.ideas, topic: card.topic, day, result: "missed", hints: 1, missClass: "execution", missedIdeas: [] } })}\n`;

export function seedWaysIn(instance) {
	const curriculum = path.join(instance, "content", "curriculum");
	fs.mkdirSync(curriculum, { recursive: true });
	fs.writeFileSync(path.join(curriculum, "curriculum.json"), JSON.stringify({ version: 1, subtopics: ["accounting", "dcf", "lbo"].map(subtopic), ideas: Object.values(IDEAS) }, null, "\t"));
	const bank = path.join(instance, "content", "bank");
	fs.mkdirSync(bank, { recursive: true });
	for (const topic of topics.topics) {
		fs.writeFileSync(path.join(bank, `${topic.id}.jsonl`), Object.values(CARDS).filter((card) => card.topic === topic.id).map((card) => `${JSON.stringify(card)}\n`).join(""));
	}
	const record = path.join(instance, "data", "core-plugin-data", "ib");
	fs.mkdirSync(record, { recursive: true });
	fs.writeFileSync(path.join(record, "practice-record.jsonl"),
		missed(1, CARDS.longest, localDay(-5))
		+ missed(2, CARDS.weakest, localDay(-4)) + missed(3, CARDS.weakest, localDay(-3)) + missed(4, CARDS.weakest, localDay(-2)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const instance = process.argv[2];
	if (!instance) {
		console.error("usage: seed-ways-in.mjs <instance dir>");
		process.exit(2);
	}
	seedWaysIn(instance);
	console.log(`seeded ${Object.keys(CARDS).length} synthetic cards in Accounting, DCF and LBO in ${path.join(instance, "content")}, and a Practice Record with two Ideas due back`);
}
