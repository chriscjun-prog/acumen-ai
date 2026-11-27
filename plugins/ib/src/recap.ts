import type { ChatRecord, PluginBackendContext, PluginToolContext } from "learnharness-plugin-api";
import * as z from "zod";
import "./zod-messages.ts";
import { MISS_CLASSES, localIsoDate, ideaKey, writeRecap, type Recap, type RecapIdeaRef, type RecapIdea } from "./practice-record.ts";
import { TOPICS, type TopicId } from "./topics.ts";
import { learnThese, type LearnThese } from "./learn-these.ts";

export const WRITE_RECAP = "write_recap";

export type RecapHost = Pick<PluginBackendContext, "dataDirectory" | "endSession"> & {
	learning: Pick<PluginBackendContext["learning"], "getSession" | "graph">;
	now?: () => Date;
};

export const IDEA_RULES = `- List each Idea this session tested, once. Use the proposition id when the problem had a target; otherwise give a short label for the idea.
- For each Idea, give every miss it had in this session by class: cue, discrimination, execution, careless or structural. An Idea with no misses is solid, so list it with an empty misses list only if a problem in this session showed it held. Never list an Idea this session did not test.
- In Free for all, give each Idea's Topic.`;

export const RECAP_INSTRUCTIONS = `## The Recap

The \`${WRITE_RECAP}\` tool writes the Recap: the summary that ends a Practice session and the only way anything reaches the student's Practice Record. Call it once, when the learner pressed End session or said they are done, after the retests they accepted. When the arc is complete, end the session with it instead of a text-only wrap. It is the one tool you may call right after a conclude, when the learner has ended the session and no retest is owed or they declined.

${IDEA_RULES}
- The tool sorts the Ideas into Solid, Learn next and Careless, schedules their returns, and ends the session. After it, say at most one short closing line and call no tools.`;

const MAX_LABEL = 120;
const input = z.strictObject({
	ideas: z.array(z.strictObject({
		proposition: z.string().trim().min(1).optional(),
		label: z.string().trim().min(1).max(MAX_LABEL).optional(),
		topic: z.string().optional(),
		misses: z.array(z.enum(MISS_CLASSES)),
	})),
});

export const recapParameters = {
	type: "object",
	additionalProperties: false,
	required: ["ideas"],
	properties: {
		ideas: {
			type: "array",
			description: "Every Idea this session tested, once each.",
			items: {
				type: "object",
				additionalProperties: false,
				required: ["misses"],
				properties: {
					proposition: { type: "string", description: "The proposition id, when the problem had a target. Give this or label." },
					label: { type: "string", maxLength: MAX_LABEL, description: "A short written label, when there is no proposition id." },
					topic: { type: "string", enum: TOPICS.topics.map(t => t.id), description: "The Idea's Topic. Required in Free for all; defaults to the session's Topic." },
					misses: { type: "array", items: { type: "string", enum: [...MISS_CLASSES] }, description: "Every miss this Idea had in the session. Empty means solid." },
				},
			},
		},
	},
} as const;

export interface RecapDetails {
	readonly recap: Recap;
	readonly learnThese: readonly LearnThese[];
	readonly freeForAll: boolean;
}

type Result = { content: [{ type: "text"; text: string }]; details: RecapDetails | { problems: string[] }; isError?: true };

const refuse = (problems: string[]): Result => ({
	content: [{ type: "text", text: `The Recap was not written:\n${problems.map(p => `- ${p}`).join("\n")}` }],
	details: { problems }, isError: true,
});

export function readIdeas(raw: unknown, sessionTopic: TopicId | undefined, propositionName: (id: string) => string | undefined): { ideas: RecapIdea[] } | { problems: string[] } {
	const parsed = input.safeParse(raw);
	if (!parsed.success) return { problems: parsed.error.issues.map(issue => `${issue.path.join(".") || "input"}: ${issue.message}`) };
	const problems: string[] = [];
	const seen = new Set<string>();
	const ideas: RecapIdea[] = [];
	parsed.data.ideas.forEach((item, index) => {
		const at = `ideas.${index}`;
		if ((item.proposition === undefined) === (item.label === undefined)) { problems.push(`${at}: give a proposition id or a label, not both`); return; }
		let idea: RecapIdeaRef, name: string;
		if (item.proposition !== undefined) {
			const found = propositionName(item.proposition);
			if (found === undefined) { problems.push(`${at}: ${JSON.stringify(item.proposition)} is not a known proposition id; use a label instead`); return; }
			idea = { kind: "proposition", id: item.proposition };
			name = found;
		} else {
			idea = { kind: "label", text: item.label! };
			name = item.label!;
		}
		const topic = item.topic ?? sessionTopic;
		if (!TOPICS.isTopicId(topic)) { problems.push(`${at}: give the Idea's Topic (${TOPICS.topics.map(t => t.id).join(", ")})`); return; }
		const key = ideaKey(idea);
		if (seen.has(key)) { problems.push(`${at}: ${JSON.stringify(name)} is listed twice; list each Idea once with all its misses`); return; }
		seen.add(key);
		ideas.push({ idea, name, topic, misses: item.misses });
	});
	return problems.length ? { problems } : { ideas };
}

function summary(recap: Recap, written: boolean): string {
	const names = (pick: (e: Recap["entries"][number]) => boolean) => recap.entries.filter(pick).map(e => e.name).join("; ") || "none";
	return [
		written ? "Recap written. The session has ended." : "This session's Recap was already written. The session has ended.",
		`Solid: ${names(e => e.outcome === "solid")}.`,
		`Learn next: ${names(e => e.learnNext === true)}.`,
		`Careless: ${names(e => e.outcome === "careless")}.`,
		`Coming back in Practice without a lesson: ${names(e => e.outcome === "missed" && !e.learnNext)}.`,
		"Say at most one short closing line and call no tools.",
	].join("\n");
}

/** Check the listed Ideas against the session and write its Recap. `through` is as in {@link writeRecap}. */
export function saveRecap(host: RecapHost, chatId: string, raw: unknown, through?: string): { session: ChatRecord; recap: Recap; written: boolean } | { problems: string[] } {
	const session = host.learning.getSession(chatId);
	if (!session) return { problems: ["this session no longer exists"] };
	let names: Map<string, string> | undefined;
	const propositionName = (id: string) => (names ??= new Map(host.learning.graph().propositions.map(n => [n.id, n.name]))).get(id);
	const read = readIdeas(raw, session.topic, propositionName);
	if ("problems" in read) return read;
	return { session, ...writeRecap(host.dataDirectory, chatId, read.ideas, localIsoDate(host.now?.() ?? new Date()), through) };
}

export function recapTool(host: RecapHost, context: PluginToolContext) {
	return {
		name: WRITE_RECAP,
		label: "Recap",
		description: "Write this Practice session's Recap to the Practice Record and end the session. Call it once, after the retests the learner accepted.",
		parameters: recapParameters,
		executionMode: "sequential" as const,
		async execute(_toolCallId: string, raw: unknown): Promise<Result> {
			const saved = saveRecap(host, context.chatId, raw);
			if ("problems" in saved) return refuse(saved.problems);
			host.endSession(context.chatId);
			const { session, recap, written } = saved;
			const details: RecapDetails = { recap, learnThese: learnThese(recap, session.topic, TOPICS.topics), freeForAll: session.topic === undefined };
			return { content: [{ type: "text", text: summary(recap, written) }], details };
		},
	};
}
