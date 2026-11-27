import type { ChatRecord, PluginBackendContext, PluginModelSpec } from "learnharness-plugin-api";
import { readRecaps } from "./practice-record.ts";
import { IDEA_RULES, WRITE_RECAP, recapParameters, saveRecap, type RecapHost } from "./recap.ts";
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

export function leftOpen(host: AutoRecapHost, except?: string): string[] {
	return host.learning.listSessions()
		.filter(s => s.kind === "practice" && !s.endedAt && !s.busy && s.messageCount > 0 && s.id !== except)
		.map(s => s.id);
}

const COMPLETED = new Set(["stop", "length", "toolUse"]);
const completedReply = (message: Message) => message.role === "assistant" && COMPLETED.has(message.stopReason);

export function createAutoRecap(host: AutoRecapHost) {
	const writing = new Map<string, AbortController>();
	const cancel = (chatId: string) => {
		writing.get(chatId)?.abort();
		writing.delete(chatId);
	};
	const write = (chatId: string) => {
		if (writing.has(chatId)) return;
		const controller = new AbortController();
		writing.set(chatId, controller);
		void autoRecap(host, chatId, controller.signal)
			.catch(error => { if (!controller.signal.aborted) console.warn(`[ib] auto-Recap for ${chatId} failed:`, error); })
			.finally(() => { if (writing.get(chatId) === controller) writing.delete(chatId); });
	};
	return {
		observe(event: ServerEvent): void {
			if (event.type === "turn-started") cancel(event.chatId);
			else if (event.type === "home-opened") for (const chatId of leftOpen(host)) write(chatId);
			else if (event.type === "chat-created") for (const chatId of leftOpen(host, event.chatId)) write(chatId);
		},
		dispose(): void {
			for (const chatId of [...writing.keys()]) cancel(chatId);
		},
	};
}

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
		case "toolResult": return message.isError ? [`The host rejected ${message.toolName}: ${textOf(message.content)}`] : [];
		default: return [];
	}
}

function transcriptOf(session: Pick<ChatRecord, "topic" | "messages">): string {
	const topic = TOPICS.topics.find(t => t.id === session.topic);
	const heading = topic ? `Topic: ${topic.label}.` : "Free for all: give each Idea's Topic.";
	return [heading, "", ...session.messages.flatMap(transcriptLines)].join("\n");
}

type Outcome = "written" | "skipped" | "failed";

/**
 * Write the Recap of a session left open, covering it through its last
 * completed reply, and leave the session open. Only End session ends it.
 */
export async function autoRecap(host: AutoRecapHost, chatId: string, signal: AbortSignal): Promise<Outcome> {
	const session = host.learning.getSession(chatId);
	if (session?.kind !== "practice" || session.endedAt) return "skipped";
	const existing = readRecaps(host.dataDirectory).find(r => r.session === chatId);
	if (existing && existing.through === undefined) {
		host.endSession(chatId);
		return "skipped";
	}
	const through = session.messages.findLast(completedReply)?.id;
	const model = sessionModel(session.messages);
	if (!through || !model || existing?.through === through) return "skipped";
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
	const saved = saveRecap(host, chatId, call.arguments, through);
	if ("problems" in saved) throw new Error(`The Recap was not written: ${saved.problems.join("; ")}`);
	if (!saved.written) return "skipped";
	console.info(`[ib] auto-Recap for ${chatId} written through ${through}. The session stays open.`);
	return "written";
}
