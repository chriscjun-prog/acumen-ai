/**
 * Time the deck's nextCard over a synthetic year: 1,877 cards and 36,500
 * answer rows (100 a day), with no content checkout.
 *
 *   npx tsx scripts/bench-deck.ts [--calls N]
 *
 * Prints each scope's first, median, p95 and max milliseconds, the part spent
 * deriving Idea states, what reading and appending the record file costs at
 * that size, and the card deck's whole next(), the plugin's part of Next on
 * the card screen. Exits 1 when any nextCard call takes longer than 50 ms.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { BankItem } from "../plugins/ib/src/bank.ts";
import { cardDeck } from "../plugins/ib/src/cards.ts";
import { EMPTY_CURRICULUM } from "../plugins/ib/src/curriculum.ts";
import { ideaStates, nextCard, taughtIdeas, type DeckCard, type DeckInput, type DeckScope } from "../plugins/ib/src/deck.ts";
import { RECORD_LOG_FILE, addDays, appendRecord, openRecord, readRecord, type AnswerRow, type CardId, type IdeaId, type IsoDate } from "../plugins/ib/src/practice-record.ts";
import { TOPICS, type LevelId } from "../plugins/ib/src/topics.ts";

const BUDGET_MS = 50;
const CARDS = 1_877, IDEAS = 400, DAYS = 365, PER_DAY = 100, PER_SESSION = 25;
const at = process.argv.indexOf("--calls");
const calls = at < 0 ? 200 : Number(process.argv[at + 1]);

let seed = 1;
const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
const levels = ["easy", "medium", "hard"] as LevelId[];
const topics = TOPICS.topics.map(t => t.id);
const cards: DeckCard[] = Array.from({ length: CARDS }, (_, i) => ({
	id: `c-${i}` as CardId, topic: topics[i % topics.length]!, level: pick(levels),
	ideas: Array.from(new Set(Array.from({ length: 1 + Math.floor(random() * 3) }, () => `n_${Math.floor(random() * IDEAS)}` as IdeaId))),
	own: false,
}));
const start = "2025-11-27" as IsoDate, today = addDays(start, DAYS);
const answers: AnswerRow[] = [];
for (let d = 0; d < DAYS; d++) for (let n = 0; n < PER_DAY; n++) {
	const card = pick(cards), roll = random();
	const session = `chat_${d}_${Math.floor(n / PER_SESSION)}`;
	const fields = { id: `${session}:${n}`, session, card: card.id, ideas: card.ideas, topic: card.topic, day: addDays(start, d) };
	answers.push(roll < 0.6 ? { ...fields, result: "right", hints: 0 }
		: roll < 0.72 ? { ...fields, result: "hinted", hints: 1, missClass: null, missedIdeas: [] }
		: roll < 0.9 ? { ...fields, result: "missed", hints: 2, missClass: "execution", missedIdeas: [] }
		: { ...fields, result: "skipped", hints: 0 });
}
for (let n = 0; n < 10; n++) {
	const card = pick(cards);
	answers.push({ id: `chat_today:${n}`, session: "chat_today", card: card.id, ideas: card.ideas, topic: card.topic, day: today, result: "right", hints: 0 });
}
const taught = new Map(Array.from({ length: 150 }, () => [`n_${Math.floor(random() * IDEAS)}` as IdeaId, addDays(start, Math.floor(random() * DAYS))]));
const base: Omit<DeckInput, "scope"> = { cards, answers, curriculum: { subtopics: [], ideas: [] }, levels, taught, session: "chat_today", today };

const time = (run: () => unknown, n = calls) => Array.from({ length: n }, () => {
	const cpu = process.cpuUsage(), wall = performance.now();
	run();
	const used = process.cpuUsage(cpu);
	return { wall: performance.now() - wall, cpu: (used.user + used.system) / 1000 };
});
const stats = (runs: { wall: number; cpu: number }[]) => {
	const line = (ms: number[]) => {
		const sorted = [...ms].sort((a, b) => a - b);
		const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!.toFixed(2);
		return `first ${ms[0]!.toFixed(2)}, median ${q(0.5)}, p95 ${q(0.95)}, max ${sorted.at(-1)!.toFixed(2)} ms`;
	};
	return `wall ${line(runs.map(r => r.wall))} | cpu ${line(runs.map(r => r.cpu))}`;
};

console.log(`${cards.length} cards, ${IDEAS} Ideas, ${answers.length} rows, ${taught.size} taught Ideas, ${calls} calls per line`);
const scopes: Array<[string, DeckScope]> = [
	["Mixed review", { kind: "mixed" }],
	["one Topic", { kind: "topic", topic: topics[0]! }],
	["one Topic at one Level", { kind: "level", topic: topics[0]!, level: levels[1]! }],
];
let worst = 0;
for (const [label, scope] of scopes) {
	const runs = time(() => nextCard({ ...base, scope }));
	worst = Math.max(worst, ...runs.map(r => r.wall));
	console.log(`nextCard, ${label}: ${stats(runs)}`);
}
console.log(`  of which ideaStates: ${stats(time(() => ideaStates(answers)))}`);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bench-deck-"));
fs.writeFileSync(path.join(dir, RECORD_LOG_FILE), answers.map(answer => `${JSON.stringify({ answer })}\n`).join(""));
console.log(`record file: ${(fs.statSync(path.join(dir, RECORD_LOG_FILE)).size / 1e6).toFixed(1)} MB`);
console.log(`readRecord, the whole file: ${stats(time(() => readRecord(dir), 20))}`);
let appended = 0;
console.log(`appendRecord, one row: ${stats(time(() => appendRecord(dir, { answer: { ...answers[0]!, id: `bench:${appended++}` } }), 20))}`);
const store = openRecord(dir);
store.read();
console.log(`an open record, read again after one appended row: ${stats(time(() => { store.append({ answer: { ...answers[0]!, id: `bench:${appended++}` } }); store.read(); }, 20))}`);
const items = cards.map(card => ({ id: card.id, topic: card.topic, level: card.level, ideas: card.ideas, kind: "conceptual", numeric: null, question: `Question ${card.id}?`, modelAnswer: "Answer.", rubric: [], commonWrongAnswers: [], review: { notes: "" } }) as unknown as BankItem);
const propositions = Array.from({ length: IDEAS }, (_, i) => ({ id: `n_${i}`, name: `Idea ${i}`, provenance: [] }));
const session = { id: "chat_today", topic: topics[0], messages: [] };
const deck = cardDeck({
	record: openRecord(dir), now: () => new Date(`${today}T12:00:00`),
	learning: { getSession: () => session } as never, taught: () => taughtIdeas(propositions, new Map()),
}, { curriculum: EMPTY_CURRICULUM, bank: { items, rejects: [] } });
console.log(`the card deck's next(), one Topic (the first call reads the whole record): ${stats(time(() => deck.next({ chatId: "chat_today" }), 50))}`);
fs.rmSync(dir, { recursive: true, force: true });

console.log(worst > BUDGET_MS ? `FAIL: a nextCard call took ${worst.toFixed(1)} ms, over ${BUDGET_MS} ms` : `PASS: every nextCard call under ${BUDGET_MS} ms`);
process.exit(worst > BUDGET_MS ? 1 : 0);
