#!/usr/bin/env node
// Seed a golden-seed instance for the bank-practice feature:
//   node .claude/skills/verify-acumen/scripts/seed-bank.mjs <instance dir>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const TEACH_CHAT = "chat_mv27rrra_feff23b6";
export const TAUGHT_CHAIN = { id: "arg_fa0cac1c36bd", propositions: ["n_465398b5356a", "n_83a70c800393"] };
const TOPICS = ["accounting", "ev-equity", "valuation", "dcf", "merger-model", "lbo", "restructuring", "market", "tech-banking"];

const SUBTOPIC = "accounting.seeded";
const idea = (id, name) => ({ id, subtopic: SUBTOPIC, name, statement: `Seeded statement for ${name}.`, prereqs: [] });
export const DUE = idea("seed-tax-shield", "Seeded tax shield");
const SOLID = idea("seed-solid", "Seeded solid idea");
const FRESH = idea("seed-fresh", "Seeded fresh idea");
export const CURRICULUM = { version: 1, subtopics: [{ id: SUBTOPIC, topic: "accounting", label: "Seeded subtopic" }], ideas: [DUE, SOLID, FRESH] };

const item = (id, level, kind, ideas, extra = {}) => ({
	id, topic: "accounting", level, kind, numeric: null, ideas,
	question: `Seeded question ${id}.`, modelAnswer: `Seeded model answer ${id}.`,
	rubric: [{ point: `Seeded point ${id}`, required: true }], commonWrongAnswers: [{ answer: `Seeded wrong answer ${id}`, why: "Seeded reason." }],
	source: { card: 1, fundamentals: true, reported: [], round: null },
	review: { status: "draft", drafted: [], reviewer: null, notes: "" },
	...extra,
});
export const ITEMS = [
	item("acc-0001", "easy", "numeric", [DUE.id], {
		question: "Depreciation rises by $10 and the tax rate is 25%. By how much does net income change?",
		modelAnswer: "Net income falls by $7.50: the $10 expense less the $2.50 tax saving.",
		numeric: [{ label: "Change in net income ($)", value: -7.5, unit: "$", tolerance: 0 }],
	}),
	item("acc-0002", "easy", "conceptual", [SOLID.id]),
	item("acc-0003", "easy", "conceptual", [FRESH.id]),
	item("acc-0004", "hard", "conceptual", [FRESH.id]),
];

const pad = (n) => String(n).padStart(2, "0");
const isoDay = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export function seedBank(instance) {
	const bank = path.join(instance, "content", "bank");
	fs.mkdirSync(bank, { recursive: true });
	for (const topic of TOPICS) fs.writeFileSync(path.join(bank, `${topic}.jsonl`), ITEMS.filter((i) => i.topic === topic).map((i) => JSON.stringify(i) + "\n").join(""));
	fs.mkdirSync(path.join(instance, "content", "curriculum"));
	fs.writeFileSync(path.join(instance, "content", "curriculum", "curriculum.json"), JSON.stringify(CURRICULUM, null, "\t"));

	const yesterday = isoDay(-1);
	const record = path.join(instance, "data", "core-plugin-data", "ib");
	fs.mkdirSync(record, { recursive: true });
	fs.writeFileSync(path.join(record, "practice-record.json"), JSON.stringify({ version: 1, recaps: [{ session: "chat_seed_earlier", at: yesterday, entries: [
		{ idea: { kind: "proposition", id: DUE.id }, name: DUE.name, topic: "accounting", outcome: "missed", at: yesterday, nextReturn: isoDay(0) },
		{ idea: { kind: "proposition", id: SOLID.id }, name: SOLID.name, topic: "accounting", outcome: "solid", at: yesterday, nextReturn: isoDay(2) },
	] }] }, null, "\t"));

	const chatFile = path.join(instance, "data", "chats", `${TEACH_CHAT}.json`);
	fs.writeFileSync(chatFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(chatFile, "utf8")), topic: "accounting" }, null, "\t"));
	const nodesFile = path.join(instance, "data", "graph", "nodes.jsonl");
	const lines = fs.readFileSync(nodesFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
	const links = TAUGHT_CHAIN.propositions.map((id) => {
		const { name, statement } = lines.find((n) => n.id === id);
		return JSON.stringify({ id, name, statement, aliases: [], createdAt: "2026-10-10T10:23:02.643Z", provenance: [{ chatId: TEACH_CHAT, messageId: "" }] });
	});
	fs.appendFileSync(nodesFile, links.join("\n") + "\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const instance = process.argv[2];
	if (!instance) { console.error("usage: seed-bank.mjs <instance dir>"); process.exit(2); }
	seedBank(instance);
	console.log(`seeded a ${CURRICULUM.ideas.length}-Idea curriculum, ${ITEMS.length} bank items, a Practice Record with ${DUE.id} due, and ${TAUGHT_CHAIN.propositions.length} propositions taught in ${TEACH_CHAT} (accounting)`);
}
