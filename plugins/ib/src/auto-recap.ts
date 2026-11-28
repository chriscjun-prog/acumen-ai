import type { ChatRecord, PluginBackendContext, PluginModelSpec } from "learnharness-plugin-api";
import { isCardSession } from "./cards.ts";
import { readRecaps, writeLeftOpenRecap } from "./practice-record.ts";
import { IDEA_RULES, WRITE_RECAP, readSessionIdeas, recapDay, recapParameters, type RecapHost } from "./recap.ts";
import { TOPICS } from "./topics.ts";

export const AUTO_RECAP_PROMPT = `You write the Recap for a Practice session the learner left without pressing End session. The session's transcript follows. A miss that was not retested stays a miss.

Call the \`${WRITE_RECAP}\` tool once and write nothing else.

${IDEA_RULES}`;

export type AutoRecapHost = RecapHost & {
	inference: Pick<PluginBackendContext["inference"], "complete">;
	learning: Pick<PluginBackendContext["learning"], "listSessions">;
};
type ServerEvent = Parameters<Parameters<PluginBackendContext["events"]["on"]>[0]>[0];
type Message = ChatRecord["messages"][number];
type Reply = Extract<Message, { role: "assistant" }>;

export function leftOpen(host: AutoRecapHost, except?: string) {
	return host.learning.listSessions()
		.filter(s => s.kind === "practice" && !s.endedAt && !s.busy && s.messageCount > 0 && s.id !== except)
		.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
}

const COMPLETED = new Set(["stop", "length", "toolUse"]);
const completedReply = (message: Message): message is Reply => message.role === "assistant" && COMPLETED.has(message.stopReason);

/** A card session left open gets its round summary from `summarize`, with no model call. Any other Practice session gets a Recap. */
export function createAutoRecap(host: AutoRecapHost, summarize: (chatId: string) => void) {
	const pending = new Map<string, AbortController>();
	let queue: Promise<unknown> = Promise.resolve();
	const cancel = (chatId: string) => {
		pending.get(chatId)?.abort();
		pending.delete(chatId);
	};
	const write = (chatId: string) => {
		if (pending.has(chatId)) return;
		const controller = new AbortController();
		pending.set(chatId, controller);
		queue = queue
			.then(() => controller.signal.aborted ? undefined : autoRecap(host, chatId, controller.signal))
			.catch(error => { if (!controller.signal.aborted) console.warn(`[ib] auto-Recap for ${chatId} failed:`, error); })
			.finally(() => { if (pending.get(chatId) === controller) pending.delete(chatId); });
	};
	return {
		observe(event: ServerEvent): void {
			if (event.type === "turn-started") cancel(event.chatId);
			else if (event.type === "home-opened" || event.type === "chat-created") {
				for (const session of leftOpen(host, event.type === "chat-created" ? event.chatId : undefined)) {
					if (session.cardProgress === undefined) write(session.id);
					else {
						try { summarize(session.id); }
						catch (error) { console.warn(`[ib] The round summary for ${session.id} could not be written:`, error); }
					}
				}
			}
		},
		dispose(): void {
			for (const chatId of [...pending.keys()]) cancel(chatId);
		},
	};
}

function sessionModel(messages: readonly Message[]): PluginModelSpec | undefined {
	const last = messages.findLast(m => completedReply(m) && m.provider !== "synthetic");
	return last?.role === "assistant" ? { provider: last.provider, id: last.model } : undefined;
}

const textOf = (content: string | ReadonlyArray<{ type: string; text?: string }>) =>
	typeof content === "string" ? content : content.flatMap(b => (b.type === "text" && b.text ? [b.text] : [])).join("\n");

function transcriptLines(message: Message): string[] {
	switch (message.role) {
		case "user": return [`Learner: ${textOf(message.content)}`];
		case "assistant": return completedReply(message) ? message.content.flatMap(b =>
			b.type === "text" ? [`Practitioner: ${b.text}`] : b.type === "toolCall" ? [`Practitioner called ${b.name}: ${JSON.stringify(b.arguments)}`] : []) : [];
		case "custom": return message.customType === "graph-context" ? [] : [`[${message.customType}] ${message.content}`];
		case "toolResult": return message.isError ? [`The host rejected ${message.toolName}: ${textOf(message.content)}`] : [];
		default: return [];
	}
}

function transcriptOf(session: Pick<ChatRecord, "topic" | "messages">): string {
	const topic = TOPICS.topics.find(t => t.id === session.topic);
	const heading = topic ? `Topic: ${topic.label}.` : "Free for all: give each Idea's Topic.";
	return [heading, "", ...session.messages.flatMap(transcriptLines)].join("\n");
}

type Outcome = "written" | "ended" | "skipped";

export async function autoRecap(host: AutoRecapHost, chatId: string, signal: AbortSignal): Promise<Outcome> {
	const session = host.learning.getSession(chatId);
	if (session?.kind !== "practice" || session.endedAt || isCardSession(session)) return "skipped";
	const existing = readRecaps(host.dataDirectory).find(r => r.session === chatId);
	if (existing && existing.leftOpenThrough === undefined) {
		host.endSession(chatId);
		return "ended";
	}
	const through = session.messages.findLast(completedReply)?.id;
	const model = sessionModel(session.messages);
	if (!through || !model || existing?.leftOpenThrough === through) return "skipped";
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
	if (reply.stopReason !== "toolUse" || call?.type !== "toolCall") throw new Error(reply.errorMessage ?? `the model did not call ${WRITE_RECAP}`);
	const read = readSessionIdeas(host, chatId, call.arguments);
	if ("problems" in read) throw new Error(`The Recap was not written: ${read.problems.join("; ")}`);
	if (!writeLeftOpenRecap(host.dataDirectory, chatId, read.ideas, recapDay(host), through).written) return "skipped";
	console.info(`[ib] auto-Recap for ${chatId} written through ${through}. The session stays open.`);
	return "written";
}
