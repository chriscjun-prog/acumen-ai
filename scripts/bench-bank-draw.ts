/**
 * Time one Question Bank draw: the Practitioner's bank_questions tool on the
 * whole bank, with a heavy Practice Record (200 Recaps of 5 Ideas). Opt-in:
 * CI has no content repo, so tests/ib-bank-tools.test.ts bounds the same draw
 * on a generated bank of the same size.
 *
 *   LH_CONTENT_DIR="/path/to/content" npx tsx scripts/bench-bank-draw.ts [--calls N]
 *
 * Prints the time of each part per call and exits 1 when any whole call takes
 * longer than 50 ms.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ChatRecord, PluginBackendContext } from "../src/core/plugins.ts";
import { loadBank } from "../plugins/ib/src/bank.ts";
import { BANK_QUESTIONS, bankTools } from "../plugins/ib/src/bank-tools.ts";
import { drawFromBank } from "../plugins/ib/src/draw.ts";
import { addDays, readRecaps, writeRecap, type IsoDate } from "../plugins/ib/src/practice-record.ts";
import { TOPICS } from "../plugins/ib/src/topics.ts";

const DRAW_BUDGET_MS = 50;
const at = process.argv.indexOf("--calls");
const calls = at < 0 ? 200 : Number(process.argv[at + 1]);
const directory = process.env.LH_CONTENT_DIR;
if (!directory) {
	console.error("Set LH_CONTENT_DIR to the content checkout (the folder that holds bank/).");
	process.exit(2);
}

const bank = loadBank(directory);
const record = fs.mkdtempSync(path.join(os.tmpdir(), "bench-draw-"));
const start = "2026-05-01" as IsoDate;
for (let s = 0; s < 200; s++) {
	const ideas = Array.from({ length: 5 }, (_, i) => ({
		idea: { kind: "label" as const, text: `Idea ${(s * 5 + i) % 400}` }, name: `Idea ${i}`,
		topic: TOPICS.topics[s % TOPICS.topics.length]!.id, misses: i % 2 ? ["execution" as const] : [],
	}));
	writeRecap(record, `chat_${s}`, ideas, addDays(start, s));
}
const sessionFile = path.join(import.meta.dirname, "../tests/fixtures/golden-data/chats/chat_mv293wv5_10656952.json");
const host = {
	dataDirectory: record,
	learning: {
		getSession: () => ({ ...JSON.parse(fs.readFileSync(sessionFile, "utf8")), topic: "accounting" }) as ChatRecord,
		graph: () => ({ propositions: [] }) as unknown as ReturnType<PluginBackendContext["learning"]["graph"]>,
	},
};

function time(run: () => unknown): number[] {
	const out: number[] = [];
	for (let i = 0; i < calls; i++) {
		const started = performance.now();
		run();
		out.push(performance.now() - started);
	}
	return out;
}
const stats = (ms: number[]) => {
	const sorted = [...ms].sort((a, b) => a - b);
	const pick = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!.toFixed(2);
	return `first ${ms[0]!.toFixed(2)}, median ${pick(0.5)}, p95 ${pick(0.95)}, max ${sorted.at(-1)!.toFixed(2)} ms`;
};

const recaps = readRecaps(record);
const request = { topic: null, level: null, today: "2026-11-26" as IsoDate, drawn: new Set<string>(), random: Math.random };
const whole: number[] = [];
for (let i = 0; i < calls; i++) {
	const tool = bankTools(host, bank, { chatId: "chat_bench", agent: "practice" }).find(t => t.name === BANK_QUESTIONS)!;
	const started = performance.now();
	await tool.execute("call", {});
	whole.push(performance.now() - started);
}
console.log(`bank: ${bank.items.length} items; record: ${recaps.length} Recaps, ${recaps.reduce((n, r) => n + r.entries.length, 0)} entries; ${calls} calls each`);
console.log(`draw only (Free for all): ${stats(time(() => drawFromBank(bank.items, recaps, request)))}`);
console.log(`read the Practice Record: ${stats(time(() => readRecaps(record)))}`);
console.log(`read the session: ${stats(time(() => host.learning.getSession()))}`);
console.log(`whole bank_questions call: ${stats(whole)}`);
fs.rmSync(record, { recursive: true, force: true });
const worst = Math.max(...whole);
console.log(worst > DRAW_BUDGET_MS ? `FAIL: a call took ${worst.toFixed(1)} ms, over ${DRAW_BUDGET_MS} ms` : "PASS");
process.exit(worst > DRAW_BUDGET_MS ? 1 : 0);
