import type { ChatRecord, PluginBackendContext, PluginModelSpec } from "learnharness-plugin-api";
import { IDEA_RULES, WRITE_RECAP, recapParameters, recapTool, type RecapHost } from "./recap.ts";
import { TOPICS } from "./topics.ts";

export const IDLE_ENV = "LH_AUTO_RECAP_IDLE_SECONDS";
const DEFAULT_IDLE_SECONDS = 30 * 60;

export const AUTO_RECAP_PROMPT = `You write the Recap for a Practice session the learner left without pressing End session. The session's transcript follows. No retest will happen, so a miss that was not retested stays a miss.

Call the \`${WRITE_RECAP}\` tool once and write nothing else.

${IDEA_RULES}`;

export type AutoRecapHost = RecapHost & { inference: Pick<PluginBackendContext["inference"], "complete"> };
type ServerEvent = Parameters<Parameters<PluginBackendContext["events"]["on"]>[0]>[0];
type Message = ChatRecord["messages"][number];

/** Where one Practice session stands on its way to an automatic Recap. */
type Pending =
	| { readonly state: "idle"; readonly timer: ReturnType<typeof setTimeout> }
	| { readonly state: "writing"; readonly cancel: AbortController; readonly done: Promise<void> };

export function idleMilliseconds(raw: string | undefined): number {
	if (raw === undefined) return DEFAULT_IDLE_SECONDS * 1000;
	const seconds = Number(raw);
	if (raw.trim() && Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
	console.warn(`[ib] ${IDLE_ENV}=${JSON.stringify(raw)} is not a positive number of seconds; using ${DEFAULT_IDLE_SECONDS}.`);
	return DEFAULT_IDLE_SECONDS * 1000;
}

/** Arms a timer when a Practice turn settles and cancels it when a turn starts, so it never runs beside a turn. */
export function createAutoRecap(host: AutoRecapHost, idleMs: number) {
	const pending = new Map<string, Pending>();
	const clear = (chatId: string) => {
		const entry = pending.get(chatId);
		if (entry?.state === "idle") clearTimeout(entry.timer);
		else entry?.cancel.abort();
		pending.delete(chatId);
	};
	const arm = (chatId: string) => {
		clear(chatId);
		const timer = setTimeout(() => void write(chatId), idleMs);
		timer.unref?.();
		pending.set(chatId, { state: "idle", timer });
	};
	const write = (chatId: string, stopping?: AbortSignal): Promise<void> => {
		const cancel = new AbortController();
		const signal = stopping ? AbortSignal.any([cancel.signal, stopping]) : cancel.signal;
		const done = autoRecap(host, chatId, signal).catch((error): Outcome => {
			if (!signal.aborted) console.warn(`[ib] auto-Recap for ${chatId} failed:`, error);
			return "failed";
		}).then(outcome => {
			const entry = pending.get(chatId);
			if (entry?.state !== "writing" || entry.cancel !== cancel) return;
			if (outcome === "failed" && !stopping) arm(chatId);
			else pending.delete(chatId);
		});
		pending.set(chatId, { state: "writing", cancel, done });
		return done;
	};
	return {
		observe(event: ServerEvent): void {
			if (event.type === "turn-started") clear(event.chatId);
			else if (event.type === "turn-settled") {
				const session = host.learning.getSession(event.chatId);
				if (session?.kind === "practice" && !session.endedAt) arm(event.chatId);
			}
		},
		async flush(stopping: AbortSignal): Promise<void> {
			await Promise.all([...pending].map(([chatId, entry]) => {
				if (entry.state === "writing") return entry.done;
				clearTimeout(entry.timer);
				return write(chatId, stopping);
			}));
		},
		dispose(): void {
			for (const chatId of [...pending.keys()]) clear(chatId);
		},
	};
}

/** The model that answered the session's last turn, which the Recap reuses. */
function sessionModel(messages: readonly Message[]): PluginModelSpec | undefined {
	const last = messages.findLast(m => m.role === "assistant" && m.provider !== "synthetic");
	return last?.role === "assistant" ? { provider: last.provider, id: last.model } : undefined;
}

const textOf = (content: string | ReadonlyArray<{ type: string; text?: string }>) =>
	typeof content === "string" ? content : content.flatMap(b => (b.type === "text" && b.text ? [b.text] : [])).join("\n");

function transcriptLines(message: Message): string[] {
	switch (message.role) {
		case "user": return [`Learner: ${textOf(message.content)}`];
		case "assistant": return message.content.flatMap(b =>
			b.type === "text" ? [`Practitioner: ${b.text}`] : b.type === "toolCall" ? [`Practitioner called ${b.name}: ${JSON.stringify(b.arguments)}`] : []);
		case "custom": return message.customType === "graph-context" ? [] : [`[${message.customType}] ${message.content}`];
		default: return [];
	}
}

export function transcriptOf(session: Pick<ChatRecord, "topic" | "messages">): string {
	const topic = TOPICS.topics.find(t => t.id === session.topic);
	const heading = topic ? `Topic: ${topic.label}.` : "Free for all: give each Idea's Topic.";
	return [heading, "", ...session.messages.flatMap(transcriptLines)].join("\n");
}

type Outcome = "written" | "skipped" | "failed";

/** Write one session's Recap with the End session tool, which writes a session's Recap once. Skips when signal aborts before the write. */
export async function autoRecap(host: AutoRecapHost, chatId: string, signal: AbortSignal): Promise<Outcome> {
	const session = host.learning.getSession(chatId);
	if (session?.kind !== "practice" || session.endedAt) return "skipped";
	const model = sessionModel(session.messages);
	let ideas: unknown = { ideas: [] };
	if (model) {
		const reply = await host.inference.complete({
			model, purpose: "background", signal,
			context: {
				systemPrompt: AUTO_RECAP_PROMPT,
				messages: [{ role: "user", content: transcriptOf(session), timestamp: Date.now() }],
				tools: [{ name: WRITE_RECAP, description: "Write this Practice session's Recap to the Practice Record.", parameters: recapParameters as never }],
			},
		});
		if (signal.aborted) return "skipped";
		const call = reply.content.find(b => b.type === "toolCall" && b.name === WRITE_RECAP);
		if (call?.type !== "toolCall") throw new Error(reply.errorMessage ?? `the model did not call ${WRITE_RECAP}`);
		ideas = call.arguments;
	}
	if (signal.aborted) return "skipped";
	const result = await recapTool(host, { chatId, agent: "practice" }).execute("auto-recap", ideas);
	if (result.isError) throw new Error(result.content[0].text);
	console.info(`[ib] auto-Recap for ${chatId}: ${result.content[0].text.split("\n")[0]}`);
	return "written";
}
