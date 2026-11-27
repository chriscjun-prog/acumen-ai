import assert from "node:assert/strict";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { loadBank } from "../plugins/ib/src/bank.ts";
import { readContent } from "../plugins/ib/src/backend.ts";
import { EMPTY_CURRICULUM, loadCurriculum } from "../plugins/ib/src/curriculum.ts";
import { TOPICS, parseTopics } from "../plugins/ib/src/topics.ts";

const fixture = path.join(import.meta.dirname, "fixtures", "ib-content");

test("Topics come from content/topics.json in home-page order, with brand guards", () => {
	assert.deepEqual(TOPICS.topics.map(t => t.id), ["accounting", "ev-equity", "valuation", "dcf", "merger-model", "lbo", "restructuring", "market", "tech-banking"]);
	assert.deepEqual(TOPICS.levels.map(l => [l.id, l.label]), [["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"]]);
	assert.equal(TOPICS.isTopicId("lbo"), true);
	for (const value of ["LBO", "brain-teasers", "", 1, null]) assert.equal(TOPICS.isTopicId(value), false);
	assert.equal(TOPICS.isLevelId("medium"), true);
	for (const value of ["basic", "advanced", "Easy"]) assert.equal(TOPICS.isLevelId(value), false);
});

test("parseTopics refuses a malformed config", () => {
	const ok = { version: 1, levels: [{ id: "easy", label: "Easy" }], topics: [{ id: "accounting", label: "Accounting" }] };
	assert.equal(parseTopics(ok).topics.length, 1);
	for (const bad of [
		{ ...ok, version: 2 },
		{ ...ok, topics: [] },
		{ ...ok, topics: [...ok.topics, { id: "accounting", label: "Again" }] },
		{ ...ok, topics: [{ id: "accounting", label: " " }] },
		{ ...ok, extra: true },
	]) assert.throws(() => parseTopics(bad));
});

test("the loader keeps valid items of every kind and rejects each broken line by file, line and id", () => {
	const bank = loadBank(fixture, loadCurriculum(fixture));
	assert.deepEqual(bank.items.map(i => [i.id, i.kind, i.numeric?.length ?? null]), [
		["acc-0001", "conceptual", null],
		["acc-0002", "numeric", 1],
		["acc-0003", "walkthrough", 2],
		["acc-0004", "walkthrough", null],
		["acc-0005", "conceptual", null],
		["dcf-0001", "numeric", 1],
		["dcf-0002", "conceptual", null],
	]);
	assert.deepEqual(bank.items[1]!.numeric, [{ label: "Change in cash ($)", value: -6, unit: "$", tolerance: 0 }]);
	assert.deepEqual(bank.items.map(i => i.level), ["easy", "hard", "easy", "medium", "easy", "hard", "easy"]);
	assert.deepEqual(bank.items.find(i => i.id === "dcf-0001")!.ideas, ["fx-unlevered-fcf", "fx-cash-direction"], "an item keeps its Ideas in order, from any Topic");
	const expected: [number, string | null, RegExp][] = [
		[5, "acc-0101", /^numeric:/], // numeric item without numeric answers
		[6, "acc-0102", /^numeric:/], // conceptual item with numeric answers
		[7, "acc-0103", /^numeric:/], // numeric item with an empty list
		[8, null, /not valid JSON/],
		[9, "acc-0104", /^level:/],
		[10, "acc-0105", /^kind:/],
		[11, "acc-0106", /difficulty/],
		[12, "dcf-0105", /topic is dcf, but the item is in accounting\.jsonl/],
		[13, "acc-0001", /duplicate id, first seen at accounting\.jsonl:1/],
		[14, null, /^id:/],
		[15, "lbo-0002", /^id:/],
		[16, "acc-", /^id:/],
		[17, "acc 0108", /^id:/],
		[18, " acc-0109", /^id:/],
		[19, "acc-0110", /^review\.reviewer:/],
		[20, "acc-0111", /^kind:/],
		[21, "acc-0112", /^rubric:/],
		[23, "acc-0113", /^ideas: unknown Idea fx-no-such-idea$/],
		[24, "acc-0114", /^ideas: needs at least one Idea/],
	];
	assert.deepEqual(bank.rejects.map(r => [r.file, r.line, r.id]), expected.map(([line, id]) => ["accounting.jsonl", line, id]));
	bank.rejects.forEach((reject, i) => assert.ok(reject.errors.some(e => expected[i]![2].test(e)), `line ${reject.line}: ${reject.errors.join("; ")}`));
});

test("a Topic with no bank file fails the load instead of silently shrinking the bank", t => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "ib-bank-")); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	fs.mkdirSync(path.join(root, "bank"));
	fs.copyFileSync(path.join(fixture, "bank", "accounting.jsonl"), path.join(root, "bank", "accounting.jsonl"));
	assert.throws(() => loadBank(root, loadCurriculum(fixture)), { code: "ENOENT" });
});

test("the bundled backend keeps readable reject reasons", async t => {
	const plugin = path.join(import.meta.dirname, "..", "plugins", "ib");
	const pluginRequire = createRequire(path.join(plugin, "package.json"));
	const { build } = pluginRequire("esbuild") as typeof import("esbuild");
	const out = await build({ absWorkingDir: plugin, entryPoints: ["src/backend.ts"], bundle: true, minify: true, format: "cjs", platform: "node", target: "es2022", write: false });
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "ib-bundle-")); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	const bundle = path.join(root, "backend.cjs");
	fs.writeFileSync(bundle, out.outputFiles[0]!.text);
	// A fresh process: zod keeps its message config on globalThis, which this process already set.
	const run = spawnSync(process.execPath, ["-e", "console.info = console.warn = () => {}; process.stdout.write(JSON.stringify(require(process.argv[1]).readContent(process.argv[2]).bank.rejects))", bundle, fixture], { encoding: "utf8" });
	assert.equal(run.status, 0, run.stderr);
	const rejects = JSON.parse(run.stdout) as { line: number; errors: string[] }[];
	const reasons = new Map(rejects.map(r => [r.line, r.errors.join("; ")]));
	assert.match(reasons.get(5)!, /expected array, received null/);
	assert.match(reasons.get(11)!, /Unrecognized key: "difficulty"/);
	assert.match(reasons.get(24)!, /needs at least one Idea/);
});

test("plugin start logs one line and empty content without LH_CONTENT_DIR, and every reject with it", t => {
	const info = t.mock.method(console, "info", () => {}), warn = t.mock.method(console, "warn", () => {});
	assert.deepEqual(readContent(undefined), { curriculum: EMPTY_CURRICULUM, bank: { items: [], rejects: [] } });
	assert.equal(info.mock.callCount(), 1);
	assert.match(String(info.mock.calls[0]!.arguments[0]), /LH_CONTENT_DIR is not set/);
	assert.equal(warn.mock.callCount(), 0);

	const { curriculum, bank } = readContent(fixture);
	assert.equal(curriculum.ideas.length, 3);
	assert.equal(bank.items.length, 7);
	assert.deepEqual(info.mock.calls.slice(1).map(c => String(c.arguments[0]).replace(/\d+ ms/, "N ms")), [
		`[ib] Curriculum Graph v1: 3 Subtopics, 3 Ideas, from ${fixture}`,
		"[ib] Question Bank: 7 items, 19 rejected. Curriculum and bank loaded in N ms.",
	]);
	assert.equal(warn.mock.callCount(), 19);
	assert.match(String(warn.mock.calls[0]!.arguments[0]), /accounting\.jsonl:5 acc-0101/);
});

test("check-bank fails a bank with an empty Topic, and passes a complete one", t => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "ib-check-")); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	fs.mkdirSync(path.join(root, "bank"));
	fs.cpSync(path.join(fixture, "curriculum"), path.join(root, "curriculum"), { recursive: true });
	const prefix: Record<string, string> = { accounting: "acc", "ev-equity": "eve", valuation: "val", dcf: "dcf", "merger-model": "mrg", lbo: "lbo", restructuring: "rst", market: "mkt", "tech-banking": "tec" };
	const item = JSON.parse(fs.readFileSync(path.join(fixture, "bank", "accounting.jsonl"), "utf8").split("\n")[0]!);
	const write = (topic: string, lines: string) => fs.writeFileSync(path.join(root, "bank", `${topic}.jsonl`), lines);
	const check = () => spawnSync(process.execPath, ["--import", "tsx", path.join(import.meta.dirname, "..", "scripts", "check-bank.ts")], { encoding: "utf8", env: { ...process.env, LH_CONTENT_DIR: root } });

	for (const topic of TOPICS.topics) write(topic.id, "");
	let run = check();
	assert.equal(run.status, 1, run.stdout);
	assert.match(run.stdout, /^FAIL: .*no items in accounting, ev-equity, valuation, dcf, merger-model, lbo, restructuring, market, tech-banking/m);

	for (const topic of TOPICS.topics) write(topic.id, `${JSON.stringify({ ...item, id: `${prefix[topic.id]}-0001`, topic: topic.id })}\n`);
	run = check();
	assert.equal(run.status, 0, run.stdout);
	assert.match(run.stdout, /^PASS$/m);

	write("lbo", "");
	run = check();
	assert.equal(run.status, 1, run.stdout);
	assert.match(run.stdout, /^FAIL: .*no items in lbo$/m);
});
