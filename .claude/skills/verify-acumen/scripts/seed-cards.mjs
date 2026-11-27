#!/usr/bin/env node
// Seed an instance for the practice-cards feature: a synthetic Accounting bank
// in <instance>/content (never real bank text) with three cards on three
// Ideas, and no Practice Record, so the deck starts on unseen cards.
//   node .claude/skills/verify-acumen/scripts/seed-cards.mjs <instance dir>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const topics = JSON.parse(fs.readFileSync(path.resolve(here, "../../../../content/topics.json"), "utf8"));
const [easy, harder] = topics.levels.map((level) => level.id);

const item = (id, level, ideas, fields) => ({
	id, topic: "accounting", level, kind: "conceptual", numeric: null, ideas,
	rubric: [{ point: `Synthetic rubric point for ${id}.`, required: true }],
	commonWrongAnswers: [{ answer: `Synthetic wrong answer for ${id}.`, why: "Synthetic reason." }],
	source: { card: 0, fundamentals: false, reported: [], round: null },
	review: { status: "draft", drafted: [], reviewer: null, notes: "verify-acumen seed" },
	...fields,
});
/** In the order the deck serves them to a new session: Easy first, the harder Level last. */
export const CARDS = [
	item("acc-9101", easy, ["n_card_tax"], {
		kind: "numeric",
		question: "Synthetic card: depreciation rises by $10 and the tax rate is 25%. How does net income change?",
		modelAnswer: "Synthetic model answer: net income falls by $7.50, the $10 expense less a $2.50 tax saving.",
		numeric: [{ label: "Change in net income ($)", value: -7.5, unit: "$", tolerance: 0 }],
	}),
	item("acc-9102", easy, ["n_card_wc"], { question: "Synthetic card: why does a rise in inventory reduce cash flow from operations?", modelAnswer: "Synthetic model answer: buying inventory uses cash before any sale." }),
	item("acc-9103", harder, ["n_card_fcf"], { question: "Synthetic card: how does a deferred tax liability arise?", modelAnswer: "Synthetic model answer: book tax expense runs ahead of cash taxes." }),
];

export function seedCards(instance) {
	const bank = path.join(instance, "content", "bank");
	fs.mkdirSync(bank, { recursive: true });
	for (const topic of topics.topics) {
		fs.writeFileSync(path.join(bank, `${topic.id}.jsonl`), CARDS.filter((card) => card.topic === topic.id).map((card) => `${JSON.stringify(card)}\n`).join(""));
	}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const instance = process.argv[2];
	if (!instance) {
		console.error("usage: seed-cards.mjs <instance dir>");
		process.exit(2);
	}
	seedCards(instance);
	console.log(`seeded ${CARDS.length} synthetic Accounting cards in ${path.join(instance, "content")} and no Practice Record`);
}
