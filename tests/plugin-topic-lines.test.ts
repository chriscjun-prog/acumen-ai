import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createPluginHost } from "../src/server/plugin-host.ts";
import type { PluginInference, PluginLearningData } from "../src/core/plugins.ts";
import type { PluginAgentService } from "../src/core/plugin-agents.ts";
import type { PluginWorkerService } from "../src/core/plugin-workers.ts";

const CARDS = ["accounting", "dcf", "lbo"];

function fixture(t: TestContext) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "plugin-topic-lines-"));
	const directory = path.join(root, "plugins"); fs.mkdirSync(directory);
	const host = createPluginHost({ directory, appVersion: "0.3.7", createServices: () => ({
		learning: {} as PluginLearningData, inference: {} as PluginInference,
		agents: { dispose: async () => {} } as PluginAgentService,
		workers: { dispose: async () => {} } as PluginWorkerService,
		createBackgroundTool() { throw new Error("Unexpected background tool"); },
	}) });
	t.after(async () => { await host.dispose(); fs.rmSync(root, { recursive: true, force: true }); });
	function plugin(id: string, lines: string) {
		const dir = path.join(directory, id, "dist"); fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ apiVersion: 1, id, name: id, version: "1.0.0", minAppVersion: "0.3.0", backend: "backend.cjs" }));
		fs.writeFileSync(path.join(dir, "backend.cjs"), `exports.activate = ctx => { const off = ctx.registerTopicLines({ lines: ${lines} }); ctx.handle("off", () => { off(); }); };`);
	}
	async function enable(...ids: string[]) { for (const id of ids) await host.setEnabled(id, true); }
	return { host, plugin, enable };
}

test("a plugin whose lines throw is skipped for that render, and other plugins' lines still show", async t => {
	const { host, plugin, enable } = fixture(t);
	plugin("a-throws", `() => { throw new Error("record unreadable"); }`);
	plugin("b-progress", `ids => Object.fromEntries(ids.map(id => [id, "2 Ideas to revisit in " + id]))`);
	await enable("a-throws", "b-progress");
	const warn = t.mock.method(console, "warn", () => {});
	assert.deepEqual(host.topicLines(CARDS), { accounting: "2 Ideas to revisit in accounting", dcf: "2 Ideas to revisit in dcf", lbo: "2 Ideas to revisit in lbo" });
	assert.match(String(warn.mock.calls[0]?.arguments[0]), /a-throws/);
});

test("a thrown value that cannot become a string still skips only that plugin", async t => {
	const { host, plugin, enable } = fixture(t);
	plugin("a-throws", `() => { throw Object.create(null); }`);
	plugin("b-progress", `() => ({ accounting: "from b" })`);
	await enable("a-throws", "b-progress");
	t.mock.method(console, "warn", () => {});
	assert.deepEqual(host.topicLines(CARDS), { accounting: "from b" });
});

test("a promise, a non-object or a throwing getter gives no lines from that plugin", async t => {
	const { host, plugin, enable } = fixture(t);
	plugin("a-async", `async () => ({ accounting: "late" })`);
	plugin("b-array", `() => ["accounting"]`);
	plugin("c-getter", `() => ({ accounting: "partial", get dcf() { throw new Error("getter"); } })`);
	await enable("a-async", "b-array", "c-getter");
	t.mock.method(console, "warn", () => {});
	assert.deepEqual(host.topicLines(CARDS), {});
});

test("the first plugin by ID wins a Topic; blank, non-string and unasked lines are dropped; whitespace collapses", async t => {
	const { host, plugin, enable } = fixture(t);
	plugin("b-second", `() => ({ accounting: "second", dcf: "  Not practiced\\n yet  ", lbo: 3, "free-for-all": "never asked" })`);
	plugin("a-first", `() => ({ accounting: "first", lbo: "   " })`);
	await enable("b-second", "a-first");
	assert.deepEqual(host.topicLines(CARDS), { accounting: "first", dcf: "Not practiced yet" });
});

test("unregistering or disabling a plugin removes its lines from the next render", async t => {
	const { host, plugin, enable } = fixture(t);
	plugin("a-progress", `() => ({ accounting: "from a" })`);
	plugin("b-progress", `() => ({ accounting: "from b" })`);
	await enable("a-progress", "b-progress");
	await host.call("a-progress", "off");
	assert.deepEqual(host.topicLines(CARDS), { accounting: "from b" });
	await host.setEnabled("b-progress", false);
	assert.deepEqual(host.topicLines(CARDS), {});
});
