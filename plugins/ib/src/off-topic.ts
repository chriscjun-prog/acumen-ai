import type { ChatRecord, PluginLearningData, PluginTools } from "learnharness-plugin-api";
import { SWITCH_TOOL, type SwitchOffer } from "./switch-offer.ts";
import { TOPICS } from "./topics.ts";

type NativeTool = ReturnType<PluginTools["create"]>[number];

export const OFF_TOPIC_INSTRUCTIONS = `## Off-topic goals

The line "This session's Topic is ..." names this session's Topic. Before you probe a goal, check it against that Topic. It is one of three cases.

1. **The goal belongs to another Topic**, for example "how do LBO returns work?" in an Accounting session. Call \`${SWITCH_TOOL}\` once, with that Topic's ID. The student sees two buttons: Switch, which opens a new session in that Topic with the same goal, and Stay. Then carry on in this Topic: say in one sentence what this Topic's side of the goal is, and probe that side. If the student says they want to switch, point them to the Switch button.
2. **The goal spans this Topic and others**, for example "how does depreciation affect an LBO?" in an Accounting session. Make no offer. Probe this Topic's part of the goal. Anything it needs from another Topic is a prerequisite, and you probe it like any other.
3. **The goal is not about investment banking technical interviews**, for example "teach me Spanish". Make no offer and do not probe. In two or three sentences, say that Acumen covers investment banking technical interviews, list the Topics by name, and ask for a goal in this session's Topic.

If there is no Topic line, skip this check.

The Topics, as ID: name:
${TOPICS.topics.map(t => `- ${t.id}: ${t.label}`).join("\n")}`;

type Message = ChatRecord["messages"][number];
type AskAnswer = { answers?: { label?: unknown }[]; other?: unknown; text?: unknown };

/** The latest learner message, plus the ask_user_question answers that made it concrete. */
function learnerGoal(session: ChatRecord): string | undefined {
	const start = session.messages.findLastIndex(m => m.role === "user");
	const opening = session.messages[start] as Extract<Message, { role: "user" }> | undefined;
	if (!opening) return undefined;
	const parts: unknown[] = [typeof opening.content === "string" ? opening.content
		: opening.content.flatMap(part => part.type === "text" ? [part.text] : []).join("\n")];
	for (const m of session.messages.slice(start + 1)) {
		if (m.role !== "toolResult" || m.toolName !== "ask_user_question") continue;
		const answer = (m.details ?? {}) as AskAnswer;
		parts.push(...(answer.answers ?? []).map(a => a.label), answer.other, answer.text);
	}
	return parts.filter((p): p is string => typeof p === "string" && p.trim() !== "").map(p => p.trim()).join("\n") || undefined;
}

export function topicSwitchTool(learning: PluginLearningData, chatId: string): NativeTool {
	return {
		name: SWITCH_TOOL,
		label: "Offer a Topic switch",
		description: "Show the student two buttons: Switch, which opens a new Learn session in the given Topic with the student's goal filled in (their latest message and their answers to ask_user_question since), and Stay, which keeps this session. It does not end your turn or change this session.",
		parameters: {
			type: "object",
			properties: { topic: { type: "string", enum: TOPICS.topics.map(t => t.id), description: "ID of the Topic the goal belongs to. Not this session's Topic." } },
			required: ["topic"],
			additionalProperties: false,
		},
		async execute(_toolCallId, input) {
			const id = (input as { topic?: unknown }).topic;
			const session = learning.getSession(chatId);
			const from = TOPICS.topics.find(t => t.id === session?.topic);
			const to = TOPICS.topics.find(t => t.id === id);
			const goal = session && learnerGoal(session);
			if (!from) throw new Error("This session has no Topic, so there is nothing to switch from. Make no offer.");
			if (!to) throw new Error(`Unknown Topic ID "${String(id)}". Use an ID from the Topics list.`);
			if (to.id === from.id) throw new Error(`${to.label} is this session's Topic. Make no offer.`);
			if (!goal) throw new Error("The student has not stated a goal yet. Make no offer.");
			const details: SwitchOffer = { from, to, goal };
			return {
				content: [{ type: "text", text: `Shown: "Switch to ${to.label}" and "Stay in ${from.label}". Carry on with the ${from.label} side of the goal. Switching opens a new ${to.label} session; this one stays as it is.` }],
				details,
			};
		},
	};
}
