/**
 * Parse the whole Question Bank from the content checkout and print counts,
 * rejects and load time. Opt-in: CI has no content repo.
 *
 *   LH_CONTENT_DIR="/path/to/content" npx tsx scripts/check-bank.ts
 *
 * Exits 1 on any reject, on a Topic with no items, or when the first load
 * (the one plugin start pays) takes longer than 500 ms.
 */
import { EMPTY_BANK, loadBank, type Bank } from "../plugins/ib/src/bank.ts";
import { loadCurriculum } from "../plugins/ib/src/curriculum.ts";
import { TOPICS } from "../plugins/ib/src/topics.ts";

const BUDGET_MS = 500;
const RUNS = 7;

const directory = process.env.LH_CONTENT_DIR;
if (!directory) {
	console.error("Set LH_CONTENT_DIR to the content checkout (the folder that holds bank/ and curriculum/).");
	process.exit(2);
}

const times: number[] = [];
let bank: Bank = EMPTY_BANK;
for (let run = 0; run < RUNS; run++) {
	const started = performance.now();
	bank = loadBank(directory, loadCurriculum(directory));
	times.push(performance.now() - started);
}

const count = (key: (item: Bank["items"][number]) => string) =>
	Object.entries(Object.groupBy(bank.items, key)).map(([name, items]) => `${name} ${items!.length}`).join(", ");
console.log(`Question Bank at ${directory}`);
console.log(`items: ${bank.items.length}`);
console.log(`by topic: ${count(item => item.topic)}`);
console.log(`by level: ${count(item => item.level)}`);
console.log(`by kind: ${count(item => item.kind)}`);
console.log(`walkthrough items with numeric answers: ${bank.items.filter(item => item.kind === "walkthrough" && item.numeric).length}`);
console.log(`rejects: ${bank.rejects.length}`);
for (const r of bank.rejects) console.log(`  ${r.file}:${r.line} ${r.id ?? "(no id)"}: ${r.errors.join("; ")}`);

const [first, ...warm] = times as [number, ...number[]];
const sorted = [...warm].sort((a, b) => a - b);
const ms = (value: number) => `${value.toFixed(1)} ms`;
console.log(`load: first ${ms(first)} (budget ${BUDGET_MS} ms); later ${RUNS - 1} runs median ${ms(sorted[Math.floor(sorted.length / 2)]!)}, range ${ms(sorted[0]!)} to ${ms(sorted.at(-1)!)}`);

const empty = TOPICS.topics.filter(topic => !bank.items.some(item => item.topic === topic.id)).map(topic => topic.id);
const failures = [
	bank.rejects.length ? `${bank.rejects.length} rejected item(s)` : "",
	empty.length ? `no items in ${empty.join(", ")}` : "",
	first > BUDGET_MS ? `first load over ${BUDGET_MS} ms` : "",
].filter(Boolean);
console.log(failures.length ? `FAIL: ${failures.join("; ")}` : "PASS");
process.exitCode = failures.length ? 1 : 0;
