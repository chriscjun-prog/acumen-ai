import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { createPluginHost } from "../src/server/plugin-host.ts";
import { STOP_DEADLINE_MS } from "../src/server/server-stop.ts";
import packageJson from "../package.json" with { type: "json" };

function stop(task: string, { deadline = 5000, signals = ["SIGTERM"] } = {}) {
	const script = `
		const { installServerStopHook, onServerStop } = await import('./src/server/server-stop.ts');
		const nextCleanup = signal => { console.log('next cleanup on ' + signal); process.exit(signal === 'SIGINT' ? 130 : 143); };
		process.on('SIGTERM', nextCleanup);
		process.on('SIGINT', nextCleanup);
		installServerStopHook(process, ${deadline});
		onServerStop(${task});
		setInterval(() => {}, 1000);
		for (const signal of ${JSON.stringify(signals)}) process.kill(process.pid, signal);
	`;
	const started = Date.now();
	const child = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], { cwd: process.cwd(), encoding: "utf8", timeout: 15000, env: { PATH: process.env.PATH, NODE_ENV: "test" } });
	return { status: child.status, lines: child.stdout.trim().split("\n").filter(line => !line.startsWith("[server-stop]")), stderr: child.stderr, ms: Date.now() - started };
}

describe("the server stop hook", () => {
	it("finishes its tasks before Next's own cleanup stops the server", () => {
		const result = stop("async () => { await new Promise(r => setTimeout(r, 300)); console.log('task done'); }");
		assert.deepEqual(result.lines, ["task done", "next cleanup on SIGTERM"], result.stderr);
		assert.equal(result.status, 143);
	});

	it("runs its tasks once when SIGTERM and SIGINT both arrive", () => {
		const result = stop("(() => { let runs = 0; return async () => { runs++; await new Promise(r => setTimeout(r, 200)); console.log('runs ' + runs); }; })()", { signals: ["SIGTERM", "SIGINT"] });
		assert.deepEqual(result.lines, ["runs 1", "next cleanup on SIGTERM"], result.stderr);
	});

	it("stops at the deadline when a task hangs, and aborts the task's signal", () => {
		const result = stop("signal => new Promise(() => { signal.addEventListener('abort', () => console.log('task aborted')); })", { deadline: 300 });
		assert.deepEqual(result.lines, ["task aborted", "next cleanup on SIGTERM"], result.stderr);
		assert.match(result.stderr, /stopping after the 300 ms deadline/);
		assert.ok(result.ms < 10_000, `${result.ms} ms`);
	});

	it("gets its deadline under npm run dev: the next dev parent waits longer than that before it kills its child", () => {
		const wait = Number(/\bNEXT_EXIT_TIMEOUT_MS=(\d+) next dev\b/.exec(packageJson.scripts.dev)?.[1]);
		assert.ok(wait > STOP_DEADLINE_MS, `NEXT_EXIT_TIMEOUT_MS=${wait}, deadline ${STOP_DEADLINE_MS}`);
	});
});

describe("PluginBackendContext.beforeStop", () => {
	it("registers a task that runs only while the plugin is live, and disabling removes it", async t => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), "plugin-stop-"));
		t.after(() => fs.rmSync(root, { recursive: true, force: true }));
		const dir = path.join(root, "plugins", "example", "dist");
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ apiVersion: 1, id: "example", name: "example", version: "1.0.0", minAppVersion: "0.3.0", backend: "backend.cjs" }));
		fs.writeFileSync(path.join(dir, "backend.cjs"), "exports.activate = ctx => { globalThis.stopRuns = 0; ctx.beforeStop(async () => { globalThis.stopRuns++; }); ctx.handle('context', () => ctx); };");
		const tasks = new Set<(signal: AbortSignal) => Promise<void>>();
		const runAll = () => Promise.all([...tasks].map(task => task(new AbortController().signal)));
		const host = createPluginHost({
			directory: path.join(root, "plugins"), appVersion: "0.3.7",
			beforeStop: task => { tasks.add(task); return () => { tasks.delete(task); }; },
			createServices: () => ({ learning: {}, inference: {}, agents: { dispose: async () => {} }, workers: { dispose: async () => {} }, createBackgroundTool() { throw new Error("unused"); } }) as never,
		});
		t.after(() => host.dispose());
		await host.initialize();
		await host.setEnabled("example", true);
		const ctx = await host.call("example", "context") as { beforeStop(task: () => void): () => void };
		await runAll();
		assert.equal((globalThis as { stopRuns?: number }).stopRuns, 1);
		await host.setEnabled("example", false);
		assert.equal(tasks.size, 0);
		assert.throws(() => ctx.beforeStop(() => {}), /no longer active/);
	});
});
