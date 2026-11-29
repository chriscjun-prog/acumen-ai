/**
 * Time the graph page's data on the content checkout's curriculum and bank,
 * with an empty Practice Record and with a synthetic year of 36,500 answer
 * rows (100 a day) on its cards.
 *
 *   LH_CONTENT_DIR=/path/to/content npx tsx scripts/bench-graph-page.ts [--calls N]
 *
 * Prints the first, median, p95 and max milliseconds for each record size.
 */
import { loadBank } from "../plugins/ib/src/bank.ts";
import { loadCurriculum } from "../plugins/ib/src/curriculum.ts";
import { deckCards } from "../plugins/ib/src/deck.ts";
import { graphPage } from "../plugins/ib/src/graph-page.ts";
import { addDays, type AnswerRow, type IdeaId, type IsoDate } from "../plugins/ib/src/practice-record.ts";

const directory = process.env.LH_CONTENT_DIR;
if (!directory) throw new Error("Set LH_CONTENT_DIR to a content checkout");
const at = process.argv.indexOf("--calls");
const calls = at < 0 ? 200 : Number(process.argv[at + 1]);

const curriculum = loadCurriculum(directory);
const bank = loadBank(directory, curriculum);
const cards = deckCards(bank.items, []);
let seed = 1;
const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
const start = "2025-11-28" as IsoDate, today = addDays(start, 365);
const year: AnswerRow[] = [];
for (let d = 0; d < 365; d++) for (let n = 0; n < 100; n++) {
	const card = cards[Math.floor(random() * cards.length)]!, roll = random();
	const fields = { id: `chat_${d}:${n}`, session: `chat_${d}`, card: card.id, ideas: card.ideas, topic: card.topic, day: addDays(start, d) };
	year.push(roll < 0.6 ? { ...fields, result: "right", hints: 0 }
		: roll < 0.72 ? { ...fields, result: "hinted", hints: 1, missClass: null, missedIdeas: [] }
		: roll < 0.9 ? { ...fields, result: "missed", hints: 2, missClass: "execution", missedIdeas: [] }
		: { ...fields, result: "skipped", hints: 0 });
}
const taught = new Map(curriculum.ideas.slice(0, 120).map(idea => [idea.id as IdeaId, addDays(start, 30)]));

function line(label: string, answers: readonly AnswerRow[]) {
	const ms = Array.from({ length: calls }, () => {
		const started = performance.now();
		graphPage({ curriculum, cards, answers, taught, today });
		return performance.now() - started;
	});
	const sorted = [...ms].sort((a, b) => a - b);
	const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!.toFixed(2);
	console.log(`${label}: first ${ms[0]!.toFixed(2)}, median ${q(0.5)}, p95 ${q(0.95)}, max ${sorted.at(-1)!.toFixed(2)} ms`);
}

console.log(`${curriculum.subtopics.length} Subtopics, ${curriculum.ideas.length} Ideas, ${cards.length} cards, ${calls} calls per line`);
line("no Practice Record", []);
line(`a year of answers (${year.length} rows)`, year);
