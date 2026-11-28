/**
 * Time the session list at a year of sessions: N copies of the 382 KB golden
 * chat in a scratch data dir, read cold and then again with nothing changed,
 * as Practice on Home reads it to find a Topic's open card session.
 *
 *   npx tsx scripts/bench-list-chats.ts [--sessions N] [--runs N]
 *
 * Prints the median and max milliseconds for each read. Exits 1 when a read
 * with nothing changed takes longer than 50 ms.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BUDGET_MS = 50;
const arg = (name: string, fallback: number) => { const at = process.argv.indexOf(name); return at < 0 ? fallback : Number(process.argv[at + 1]); };
const sessions = arg("--sessions", 200), runs = arg("--runs", 9);

const data = fs.mkdtempSync(path.join(os.tmpdir(), "lh-bench-chats-"));
process.env.LH_DATA_DIR = data;
const chats = path.join(data, "chats");
fs.mkdirSync(chats, { recursive: true });
const golden = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../tests/fixtures/golden-data/chats/chat_mv27rrra_feff23b6.json"), "utf8"));
for (let i = 0; i < sessions; i++) {
	const id = `chat_bench_${String(i).padStart(4, "0")}`;
	fs.writeFileSync(path.join(chats, `${id}.json`), JSON.stringify({ ...golden, id, updatedAt: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString() }));
}
const { chatStore } = await import("../src/store/chats.ts");

const time = (read: () => unknown) => { const started = performance.now(); read(); return performance.now() - started; };
const stats = (ms: number[]) => { const sorted = ms.toSorted((a, b) => a - b); return `median ${sorted[sorted.length >> 1]!.toFixed(1)} ms, max ${sorted.at(-1)!.toFixed(1)} ms`; };
const cold = time(() => chatStore.listChats());
const warm = Array.from({ length: runs }, () => time(() => chatStore.listChats()));
const one = chatStore.listChats()[0]!.id;
const afterWrite = Array.from({ length: runs }, () => {
	chatStore.renameChat(one, `Renamed ${Math.random()}`);
	return time(() => chatStore.listChats());
});
console.log(`${sessions} sessions of ${(fs.statSync(path.join(chats, `${one}.json`)).size / 1024).toFixed(0)} KB`);
console.log(`cold:                 ${cold.toFixed(1)} ms`);
console.log(`nothing changed:      ${stats(warm)}`);
console.log(`after one session changed: ${stats(afterWrite)}`);
fs.rmSync(data, { recursive: true, force: true });
const worst = Math.max(...warm);
if (worst > BUDGET_MS) { console.error(`FAIL: a read with nothing changed took ${worst.toFixed(1)} ms, above ${BUDGET_MS} ms`); process.exit(1); }
console.log(`PASS: under ${BUDGET_MS} ms`);
