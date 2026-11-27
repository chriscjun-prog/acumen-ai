/**
 * Parse the Curriculum Graph and the whole Question Bank from the content
 * checkout, deliver the curriculum into a scratch Knowledge Graph twice, and
 * print counts, rejects and load times. Opt-in: CI has no content repo.
 *
 *   LH_CONTENT_DIR="/path/to/content" npx tsx scripts/check-bank.ts
 *
 * Exits 1 on any reject, on a Topic with no items, when the scratch graph
 * does not hold exactly the curriculum's Ideas, when the second delivery
 * writes anything, or when what server start pays on a fresh data dir (the
 * first curriculum and bank load plus the first delivery) passes 500 ms.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { EMPTY_BANK, loadBank, type Bank } from "../plugins/ib/src/bank.ts";
import { EMPTY_CURRICULUM, loadCurriculum, type Curriculum } from "../plugins/ib/src/curriculum.ts";
import { TOPICS } from "../plugins/ib/src/topics.ts";

const BUDGET_MS = 500;
const RUNS = 7;

const directory = process.env.LH_CONTENT_DIR;
if (!directory) {
	console.error("Set LH_CONTENT_DIR to the content checkout (the folder that holds bank/ and curriculum/).");
	process.exit(2);
}

const times: number[] = [];
let curriculum: Curriculum = EMPTY_CURRICULUM;
let bank: Bank = EMPTY_BANK;
for (let run = 0; run < RUNS; run++) {
	const started = performance.now();
	curriculum = loadCurriculum(directory);
	bank = loadBank(directory, curriculum);
	times.push(performance.now() - started);
}

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "check-curriculum-")));
process.env.LH_DATA_DIR = scratch;
const { PATHS } = await import("../config.ts");
if (PATHS.data !== scratch) throw new Error(`The graph store would write to ${PATHS.data}, not the scratch dir ${scratch}. Import config.ts only after setting LH_DATA_DIR.`);
const { graphStore } = await import("../src/store/graph.ts");
const { deliverCurriculum } = await import("../src/server/curriculum.ts");
const nodesFile = path.join(scratch, "graph", "nodes.jsonl");
const deliveryStarted = performance.now();
const delivered = deliverCurriculum(directory, graphStore);
const deliveryMs = performance.now() - deliveryStarted;
const ledger = fs.readFileSync(nodesFile, "utf8");
const graphIds = new Set(graphStore.readNodes().map(node => node.id));
const rerun = deliverCurriculum(directory, graphStore);
const rewritten = fs.readFileSync(nodesFile, "utf8") !== ledger;
fs.rmSync(scratch, { recursive: true, force: true });

const count = (key: (item: Bank["items"][number]) => string) =>
	Object.entries(Object.groupBy(bank.items, key)).map(([name, items]) => `${name} ${items!.length}`).join(", ");
console.log(`Content at ${directory}`);
console.log(`curriculum: version ${curriculum.version}, ${curriculum.subtopics.length} Subtopics, ${curriculum.ideas.length} Ideas, ${curriculum.ideas.reduce((n, idea) => n + idea.prereqs.length, 0)} prerequisite edges`);
console.log(`items: ${bank.items.length}`);
console.log(`by topic: ${count(item => item.topic)}`);
console.log(`by level: ${count(item => item.level)}`);
console.log(`by kind: ${count(item => item.kind)}`);
console.log(`walkthrough items with numeric answers: ${bank.items.filter(item => item.kind === "walkthrough" && item.numeric).length}`);
console.log(`rejects: ${bank.rejects.length}`);
for (const r of bank.rejects) console.log(`  ${r.file}:${r.line} ${r.id ?? "(no id)"}: ${r.errors.join("; ")}`);
console.log(`delivery into a fresh graph: ${delivered.added} of ${delivered.ideas} Ideas added; a rerun added ${rerun.added} and ${rewritten ? "changed" : "left"} nodes.jsonl`);

const [first, ...warm] = times as [number, ...number[]];
const sorted = [...warm].sort((a, b) => a - b);
const ms = (value: number) => `${value.toFixed(1)} ms`;
console.log(`server start: curriculum and bank ${ms(first)} + delivery ${ms(deliveryMs)} = ${ms(first + deliveryMs)} (budget ${BUDGET_MS} ms); later ${RUNS - 1} loads median ${ms(sorted[Math.floor(sorted.length / 2)]!)}, range ${ms(sorted[0]!)} to ${ms(sorted.at(-1)!)}`);

const empty = TOPICS.topics.filter(topic => !bank.items.some(item => item.topic === topic.id)).map(topic => topic.id);
const exact = graphIds.size === curriculum.ideas.length && curriculum.ideas.every(idea => graphIds.has(idea.id));
const failures = [
	bank.rejects.length ? `${bank.rejects.length} rejected item(s)` : "",
	empty.length ? `no items in ${empty.join(", ")}` : "",
	exact ? "" : "the fresh graph does not hold exactly the curriculum's Ideas",
	rerun.added || rewritten ? "the second delivery wrote to the graph" : "",
	first + deliveryMs > BUDGET_MS ? `server start over ${BUDGET_MS} ms` : "",
].filter(Boolean);
console.log(failures.length ? `FAIL: ${failures.join("; ")}` : "PASS");
process.exitCode = failures.length ? 1 : 0;
