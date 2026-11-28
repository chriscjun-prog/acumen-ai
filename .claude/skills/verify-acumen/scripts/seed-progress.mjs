#!/usr/bin/env node
// Seed an instance for the progress-line feature: a synthetic curriculum and a
// bank with cards in every Topic in <instance>/content (never real bank text),
// and a Practice Record from yesterday on DCF and Valuation. Accounting has
// every Level and no record, so the drive's own answers move its line.
//   node .claude/skills/verify-acumen/scripts/seed-progress.mjs <instance dir>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { localDay } from "./seed-deck.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const topics = JSON.parse(fs.readFileSync(path.resolve(here, "../../../../content/topics.json"), "utf8"));
const PREFIX = { accounting: "acc", "ev-equity": "eve", valuation: "val", dcf: "dcf", "merger-model": "mrg", lbo: "lbo", restructuring: "rst", market: "mkt", "tech-banking": "tec" };

const card = (topic, n, level) => ({ id: `${PREFIX[topic]}-${9200 + n}`, topic, level, ideas: [`progress-${PREFIX[topic]}-${n}`] });
/** Accounting: two Easy, one Medium, two Hard. DCF three, Valuation two, every other Topic one. */
export const CARDS = [
	card("accounting", 1, "easy"), card("accounting", 2, "easy"), card("accounting", 3, "medium"), card("accounting", 4, "hard"), card("accounting", 5, "hard"),
	card("dcf", 1, "easy"), card("dcf", 2, "easy"), card("dcf", 3, "medium"),
	card("valuation", 1, "easy"), card("valuation", 2, "medium"),
	...topics.topics.filter((t) => !["accounting", "dcf", "valuation"].includes(t.id)).map((t) => card(t.id, 1, "easy")),
];
const byId = Object.fromEntries(CARDS.map((c) => [c.id, c]));
const EARLIER_SESSION = "chat_progress_earlier";
/** Yesterday: a DCF miss on one Idea, a right DCF card, a skipped DCF card, and a right Valuation card. */
const RECORD = [["dcf-9201", "missed"], ["dcf-9202", "right"], ["dcf-9203", "skipped"], ["val-9201", "right"]];
/** What each Topic card reads before the drive answers anything. */
export const LINES = Object.fromEntries(topics.topics.map((t) => [t.id, `0 / ${CARDS.filter((c) => c.topic === t.id).length} cards`]));
LINES.dcf = "2 / 3 cards · 1 to revisit";
LINES.valuation = "1 / 2 cards";

const item = (c) => ({
	...c, kind: "conceptual", question: `Synthetic progress card ${c.id} (${c.level}).`, modelAnswer: `Synthetic model answer for ${c.id}.`,
	rubric: [], commonWrongAnswers: [], numeric: null,
	source: { card: 0, fundamentals: false, reported: [], round: null },
	review: { status: "draft", drafted: [], reviewer: null, notes: "verify-acumen seed" },
});

export function seedProgress(instance) {
	const content = path.join(instance, "content");
	const subtopics = topics.topics.map((t) => ({ id: `${t.id}.progress-seed`, topic: t.id, label: "Progress seed" }));
	const ideas = CARDS.flatMap((c) => c.ideas.map((id) => ({ id, subtopic: `${c.topic}.progress-seed`, name: `Synthetic ${id}`, statement: `Synthetic statement for ${id}.`, prereqs: [] })));
	fs.mkdirSync(path.join(content, "curriculum"), { recursive: true });
	fs.writeFileSync(path.join(content, "curriculum", "curriculum.json"), JSON.stringify({ version: 1, subtopics, ideas }, null, "\t"));
	fs.mkdirSync(path.join(content, "bank"), { recursive: true });
	for (const t of topics.topics) fs.writeFileSync(path.join(content, "bank", `${t.id}.jsonl`), CARDS.filter((c) => c.topic === t.id).map((c) => `${JSON.stringify(item(c))}\n`).join(""));
	const record = path.join(instance, "data", "core-plugin-data", "ib");
	fs.mkdirSync(record, { recursive: true });
	fs.writeFileSync(path.join(record, "practice-record.jsonl"), RECORD.map(([id, result], i) => {
		const { topic, ideas } = byId[id];
		const fields = { id: `${EARLIER_SESSION}:${i}`, session: EARLIER_SESSION, card: id, ideas, topic, day: localDay(-1) };
		const answer = result === "missed" ? { ...fields, result, hints: 1, missClass: "execution", missedIdeas: [] } : { ...fields, result, hints: 0 };
		return `${JSON.stringify({ answer })}\n`;
	}).join(""));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const instance = process.argv[2];
	if (!instance) {
		console.error("usage: seed-progress.mjs <instance dir>");
		process.exit(2);
	}
	seedProgress(instance);
	console.log(`seeded ${CARDS.length} synthetic cards across every Topic in ${path.join(instance, "content")}, and a Practice Record on DCF and Valuation from ${localDay(-1)}`);
}
