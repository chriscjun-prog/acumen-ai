#!/usr/bin/env node
// Seed an instance for the practice-cards and round-summary features: a synthetic
// curriculum and Accounting bank in <instance>/content (never real bank text),
// three cards on three Ideas in three Subtopics, and no Practice Record, so the
// deck starts on unseen cards.
//   node .claude/skills/verify-acumen/scripts/seed-cards.mjs <instance dir>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const topics = JSON.parse(fs.readFileSync(path.resolve(here, "../../../../content/topics.json"), "utf8"));

/** One Subtopic per card, in curriculum order, so a round summary can name each. */
export const SUBTOPICS = [
	{ id: "accounting.seeded-taxes", topic: "accounting", label: "Synthetic taxes" },
	{ id: "accounting.seeded-cash", topic: "accounting", label: "Synthetic cash" },
	{ id: "accounting.seeded-deferred", topic: "accounting", label: "Synthetic deferred tax" },
];
const idea = (id, subtopic, name) => ({ id, subtopic: subtopic.id, name, statement: `Synthetic statement for ${name}.`, prereqs: [] });
const IDEAS = [idea("card-tax-shield", SUBTOPICS[0], "Synthetic tax shield"), idea("card-inventory-cash", SUBTOPICS[1], "Synthetic inventory cash"), idea("card-deferred-tax", SUBTOPICS[2], "Synthetic deferred tax")];
export const CURRICULUM = { version: 1, subtopics: SUBTOPICS, ideas: IDEAS };

const item = (id, level, ideaId, fields) => ({
	id, topic: "accounting", level, kind: "conceptual", numeric: null, ideas: [ideaId],
	rubric: [{ point: `Synthetic rubric point for ${id}.`, required: true }],
	commonWrongAnswers: [{ answer: `Synthetic wrong answer for ${id}.`, why: "Synthetic reason." }],
	source: { card: 0, fundamentals: false, reported: [], round: null },
	review: { status: "draft", drafted: [], reviewer: null, notes: "verify-acumen seed" },
	...fields,
});
/** In the order the deck serves them to a new session: Easy first, Medium last. */
export const CARDS = [
	item("acc-9101", "easy", IDEAS[0].id, {
		kind: "numeric",
		question: "Synthetic card: depreciation rises by $10 and the tax rate is 25%. How does net income change?",
		modelAnswer: "Synthetic model answer: net income falls by $7.50, the $10 expense less a $2.50 tax saving.",
		numeric: [{ label: "Change in net income ($)", value: -7.5, unit: "$", tolerance: 0 }],
	}),
	item("acc-9102", "easy", IDEAS[1].id, { question: "Synthetic card: why does a rise in inventory reduce cash flow from operations?", modelAnswer: "Synthetic model answer: buying inventory uses cash before any sale." }),
	item("acc-9103", "medium", IDEAS[2].id, { question: "Synthetic card: how does a deferred tax liability arise?", modelAnswer: "Synthetic model answer: book tax expense runs ahead of cash taxes." }),
];

export function seedCards(instance) {
	const bank = path.join(instance, "content", "bank");
	fs.mkdirSync(bank, { recursive: true });
	for (const topic of topics.topics) {
		fs.writeFileSync(path.join(bank, `${topic.id}.jsonl`), CARDS.filter((card) => card.topic === topic.id).map((card) => `${JSON.stringify(card)}\n`).join(""));
	}
	fs.mkdirSync(path.join(instance, "content", "curriculum"));
	fs.writeFileSync(path.join(instance, "content", "curriculum", "curriculum.json"), JSON.stringify(CURRICULUM, null, "\t"));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const instance = process.argv[2];
	if (!instance) {
		console.error("usage: seed-cards.mjs <instance dir>");
		process.exit(2);
	}
	seedCards(instance);
	console.log(`seeded ${CARDS.length} synthetic Accounting cards and their curriculum in ${path.join(instance, "content")}, and no Practice Record`);
}
