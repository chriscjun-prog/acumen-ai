/**
 * Work that runs before this server process stops.
 *
 * Next.js stops the server on SIGTERM or SIGINT in start-server's `cleanup`,
 * the same code in `next start`, the standalone server.js and the `next dev`
 * child, and it ends with process.exit. The hook takes Next's listeners for
 * both signals, runs every registered task first, up to STOP_DEADLINE_MS,
 * and then hands the signal to Next's listeners. The `next dev` parent
 * SIGKILLs its child NEXT_EXIT_TIMEOUT_MS after a signal, so `npm run dev`
 * raises that past the deadline.
 */
import os from "node:os";

/** Given a signal that aborts at the stop deadline. */
export type StopTask = (signal: AbortSignal) => void | Promise<void>;

export const STOP_DEADLINE_MS = 20_000;
const SIGNALS = ["SIGTERM", "SIGINT"] as const;

interface StopGlobal {
	__lhStopTasks?: Set<StopTask>;
	__lhStopHookInstalled?: boolean;
}
const shared = globalThis as typeof globalThis & StopGlobal;
const tasks = () => (shared.__lhStopTasks ??= new Set());

/** Register a task; returns unregister. */
export function onServerStop(task: StopTask): () => void {
	const set = tasks();
	set.add(task);
	return () => { set.delete(task); };
}

/** Run every registered task at once. Resolves when all settle or the deadline passes. */
export async function runStopTasks(deadlineMs = STOP_DEADLINE_MS): Promise<void> {
	const list = [...tasks()];
	if (!list.length) return;
	console.info(`[server-stop] running ${list.length} task(s) before the server stops`);
	const signal = AbortSignal.timeout(deadlineMs);
	const expired = new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
	const settled = Promise.allSettled(list.map(async task => task(signal))).then(results => {
		for (const result of results) if (result.status === "rejected") console.error("[server-stop] a task failed:", result.reason);
	});
	await Promise.race([settled, expired]);
	if (signal.aborted) console.warn(`[server-stop] stopping after the ${deadlineMs} ms deadline with tasks still running`);
}

/** Once per process, from instrumentation, after Next has registered its own listeners. */
export function installServerStopHook(proc: NodeJS.Process = process, deadlineMs = STOP_DEADLINE_MS): void {
	if (shared.__lhStopHookInstalled) return;
	shared.__lhStopHookInstalled = true;
	let draining: Promise<void> | undefined;
	for (const signal of SIGNALS) {
		const next = proc.listeners(signal) as NodeJS.SignalsListener[];
		proc.removeAllListeners(signal);
		const hook = () => {
			void (draining ??= runStopTasks(deadlineMs)).then(() => {
				for (const listener of next) listener(signal);
				if (!next.length && proc.listenerCount(signal) === 1) proc.exit(128 + os.constants.signals[signal]);
			});
		};
		proc.on(signal, hook);
	}
}
