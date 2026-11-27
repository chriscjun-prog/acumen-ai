#!/usr/bin/env node
// Seed an instance for the deck-next feature: the curriculum seed, a synthetic
// Accounting bank in <instance>/content (never real bank text), and a Practice
// Record with a missed card and a skipped card from yesterday.
//   node .claude/skills/verify-acumen/scripts/seed-deck.mjs <instance dir>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TAUGHT, UNTAUGHT, seedCurriculum } from "./seed-curriculum.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const topics = JSON.parse(fs.readFileSync(path.resolve(here, "../../../../content/topics.json"), "utf8"));

export const EARLIER_SESSION = "chat_deck_earlier";
const [taxShield, accrual, , , freeCashFlow] = UNTAUGHT.map((p) => p.id);
const workingCapital = TAUGHT[2].id;
// File order is the reverse of the order deck-next must serve them in.
export const CARDS = [
	{ id: "acc-9004", ideas: [freeCashFlow], role: "unseen" },
	{ id: "acc-9003", ideas: [workingCapital], role: "taught in Learn, never practiced" },
	{ id: "acc-9002", ideas: [accrual], role: "skipped yesterday" },
	{ id: "acc-9001", ideas: [taxShield], role: "missed yesterday" },
	{ id: "acc-9005", ideas: [taxShield], role: "another question on the missed Idea" },
];

export const localDay = (offset = 0) => {
	const d = new Date();
	d.setDate(d.getDate() + offset);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** One Practice Record line, in the record's format (plugins/ib/src/practice-record.ts). */
export const answerLine = (id, session, card, result, day) => {
	const fields = { id, session, card: card.id, ideas: card.ideas, topic: "accounting", day };
	const answer = result === "missed" ? { ...fields, result, hints: 1, missClass: "execution", missedIdeas: [] } : { ...fields, result, hints: 0 };
	return `${JSON.stringify({ answer })}\n`;
};

const item = (card, level) => ({
	id: card.id, topic: "accounting", level, kind: "conceptual",
	question: `Synthetic deck card ${card.id} (${card.role}).`, modelAnswer: "Synthetic model answer.",
	rubric: [], commonWrongAnswers: [], ideas: card.ideas, numeric: null,
	source: { card: 0, fundamentals: false, reported: [], round: null },
	review: { status: "draft", drafted: [], reviewer: null, notes: "verify-acumen seed" },
});

export function seedDeck(instance) {
	const data = path.join(instance, "data");
	seedCurriculum(data);
	const bank = path.join(instance, "content", "bank");
	fs.mkdirSync(bank, { recursive: true });
	for (const topic of topics.topics) {
		const lines = topic.id === "accounting" ? CARDS.map((card) => `${JSON.stringify(item(card, topics.levels[0].id))}\n`).join("") : "";
		fs.writeFileSync(path.join(bank, `${topic.id}.jsonl`), lines);
	}
	const record = path.join(data, "core-plugin-data", "ib");
	fs.mkdirSync(record, { recursive: true });
	const byId = Object.fromEntries(CARDS.map((card) => [card.id, card]));
	fs.writeFileSync(path.join(record, "practice-record.jsonl"),
		answerLine(`${EARLIER_SESSION}:1`, EARLIER_SESSION, byId["acc-9001"], "missed", localDay(-1))
		+ answerLine(`${EARLIER_SESSION}:2`, EARLIER_SESSION, byId["acc-9002"], "skipped", localDay(-1)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const instance = process.argv[2];
	if (!instance) {
		console.error("usage: seed-deck.mjs <instance dir>");
		process.exit(2);
	}
	seedDeck(instance);
	console.log(`seeded the deck: ${CARDS.length} Accounting cards in ${path.join(instance, "content")}, a Practice Record with a miss and a skip from ${localDay(-1)}`);
}
