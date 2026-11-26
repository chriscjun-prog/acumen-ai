/**
 * Time the Prober's list_propositions tool through the real file stores.
 *
 *   npx tsx scripts/bench-list-propositions.ts [--repo DIR] [--data DIR] [--calls N]
 *
 * --data defaults to a scratch copy of tests/fixtures/golden-data. --repo
 * times another checkout's source (a baseline) with this checkout's packages.
 * The session is the data's largest birth session. Prints one JSON line: the
 * median and p90 microseconds per call, and a hash of the tool's output so two
 * runs can show they did the same work.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const arg = (name: string): string | undefined => {
	const at = process.argv.indexOf(name);
	return at < 0 ? undefined : process.argv[at + 1];
};
const here = import.meta.dirname;
const repo = path.resolve(arg("--repo") ?? path.join(here, ".."));
const calls = Number(arg("--calls") ?? 300);
let data = arg("--data");
if (!data) {
	data = fs.mkdtempSync(path.join(os.tmpdir(), "bench-graph-"));
	fs.cpSync(path.join(here, "../tests/fixtures/golden-data"), data, { recursive: true });
}
process.env.LH_DATA_DIR = path.resolve(data);

const load = (file: string) => import(pathToFileURL(path.join(repo, file)).href);
const { proberGraphTools } = await load("src/agent/tools/graph.ts");
const { getGraph } = await load("src/core/graph.ts");
const { graphStore } = await load("src/store/graph.ts");
const { chatStore } = await load("src/store/chats.ts");

const born = new Map<string, number>();
for (const node of getGraph(graphStore).nodes) {
	const birth = node.provenance[0]?.chatId;
	if (birth) born.set(birth, (born.get(birth) ?? 0) + 1);
}
const session = [...born].sort((a, b) => b[1] - a[1])[0]?.[0];
if (!session) throw new Error(`no birth session in ${data}`);

const tool = proberGraphTools({ chatStore, graphStore }).list_propositions;
const run = async (): Promise<string> => (await tool.execute("bench", { session })).details;
const output = await run();
for (let i = 0; i < 50; i++) await run();
const times: number[] = [];
for (let i = 0; i < calls; i++) {
	const started = process.hrtime.bigint();
	await run();
	times.push(Number(process.hrtime.bigint() - started) / 1000);
}
times.sort((a, b) => a - b);
console.log(JSON.stringify({
	repo,
	session,
	calls,
	medianUs: Math.round(times[Math.floor(calls / 2)]!),
	p90Us: Math.round(times[Math.floor(calls * 0.9)]!),
	output: { lines: output.split("\n").length, sha: createHash("sha256").update(output).digest("hex").slice(0, 12) },
}));
