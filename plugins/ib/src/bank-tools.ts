import type { ChatRecord, PluginBackendContext, PluginToolContext } from "learnharness-plugin-api";
import type { Bank, BankItem } from "./bank.ts";
import { DRAW_SIZE, drawFromBank, type DueReturn } from "./draw.ts";
import { ideaKey, localIsoDate, readRecaps } from "./practice-record.ts";
import { TOPICS, type LevelId } from "./topics.ts";

export const BANK_QUESTIONS = "bank_questions";

export type BankHost = Pick<PluginBackendContext, "dataDirectory"> & {
	learning: Pick<PluginBackendContext["learning"], "getSession" | "graph">;
	now?: () => Date;
	random?: () => number;
};

const STARTING_POINTS = "Bank questions are starting points, not scripts. Use a bank question's wording at most once; retests and returning Ideas always get a fresh surface. Never announce a problem's target. Solve and shortcut-check every problem yourself before you pose it, even with a bank model answer: the model answer is a reference to grade against, not your commitment.";

export const BANK_INSTRUCTIONS = `## The Question Bank

The \`${BANK_QUESTIONS}\` tool draws up to ${DRAW_SIZE} questions from Acumen's Question Bank, each with its model answer, rubric and common wrong answers. A Topic session draws from its Topic; Free for all draws from every Topic. Ideas the Practice Record says are due back come first. Call it whenever you need material, including at the start when the learner picked nothing. Only what it returns is in your context, never the whole bank.

${STARTING_POINTS}

- A due return decides only which Idea comes up. In this session it starts undemonstrated, like every Idea.
- When the learner has not been taught the material, treat a bank question as a problem from outside: solve it, map the propositions it needs, then hints, verdict and retest. A misconception gets a surgical nudge, never a re-teach, and goes to the Recap's Learn next. Never teach the Topic because the map is empty.
- A question marked stale risk depends on current market data or is personal. Grade the reasoning only, never the facts or figures.
- In the Recap, a bank question's Ideas are the proposition ids it lists. When it lists none, give the Idea a short label.`;

const level = { type: "string", enum: TOPICS.levels.map(l => l.id), description: "Draw only this level. Leave out to draw both." } as const;
export const drawParameters = { type: "object", additionalProperties: false, properties: { level } } as const;

type Text = [{ type: "text"; text: string }];
type Refusal = { content: Text; details: { problems: string[] }; isError: true };
const refuse = (problem: string): Refusal => ({ content: [{ type: "text", text: problem }], details: { problems: [problem] }, isError: true });

type DrawDetails = { drawn: string[]; due: string[] };

const strings = (value: unknown) => Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

function savedDraws(session: ChatRecord): DrawDetails[] {
	return session.messages.flatMap(message => {
		if (message.role !== "toolResult" || message.toolName !== BANK_QUESTIONS || message.isError) return [];
		const details = message.details as Partial<Record<keyof DrawDetails, unknown>> | undefined;
		return [{ drawn: strings(details?.drawn), due: strings(details?.due) }];
	});
}

const STALE_RISK = /\bSTALE RISK\b/;

function itemText(item: BankItem, ideaName: (id: string) => string | undefined): string {
	const topic = TOPICS.topics.find(t => t.id === item.topic)!.label;
	const lines = [`### ${item.id} · ${topic} · ${item.level} · ${item.kind}`, `Question: ${item.question}`, `Model answer: ${item.modelAnswer}`];
	if (item.rubric.length) lines.push("Rubric:", ...item.rubric.map(r => `- ${r.required ? "Required" : "Optional"}: ${r.point}`));
	if (item.commonWrongAnswers.length) lines.push("Common wrong answers:", ...item.commonWrongAnswers.map(w => `- "${w.answer}": ${w.why}`));
	if (item.numeric) lines.push(`Numeric answers for the question as written: ${item.numeric.map(n => `${n.label} = ${n.value} (${n.unit}, within ${n.tolerance})`).join("; ")}.`);
	const ideas = item.ideas.flatMap(id => { const name = ideaName(id); return name === undefined ? [] : [`${id} (${name})`]; });
	if (ideas.length) lines.push(`Ideas: ${ideas.join(", ")}.`);
	if (STALE_RISK.test(item.review.notes)) lines.push("Stale risk: this answer depends on current market data or is personal. Grade the reasoning only, never the facts or figures.");
	if (item.review.notes.trim()) lines.push(`Drafting note: ${item.review.notes.trim()}`);
	return lines.join("\n");
}

function returnText(back: DueReturn, ideaName: (id: string) => string | undefined): string {
	const { entry, item } = back;
	const id = entry.idea.kind === "proposition" ? `proposition ${entry.idea.id}` : "a written label";
	const head = `### Due: ${entry.name} (${id}), ${entry.outcome} on ${entry.at}`;
	return item
		? `${head}\nA bank question on this Idea. Ask a new question on the same Idea, never the wording it last came up in.\n${itemText(item, ideaName).replace(/^### /, "")}`
		: `${head}\nNo bank question is tagged with this Idea. Write a fresh problem on it.`;
}

export function bankTools(host: BankHost, bank: Bank, context: PluginToolContext) {
	const thisTurn: DrawDetails[] = [];
	let names: Map<string, string> | undefined;
	const ideaName = (id: string) => (names ??= new Map(host.learning.graph().propositions.map(n => [n.id, n.name]))).get(id);

	const draw = {
		name: BANK_QUESTIONS,
		label: "Question Bank",
		description: `Draw up to ${DRAW_SIZE} Question Bank questions for this Practice session, with model answers, rubrics and common wrong answers. Ideas due back from the Practice Record come first. Ideas not due yet are skipped, and no question or due Idea from an earlier draw in this session comes back. ${STARTING_POINTS}`,
		parameters: drawParameters,
		executionMode: "sequential" as const,
		async execute(_toolCallId: string, raw: unknown) {
			const session = host.learning.getSession(context.chatId);
			if (!session) return refuse("This session no longer exists.");
			const requested = (raw as { level?: unknown } | null)?.level;
			if (requested !== undefined && !TOPICS.isLevelId(requested)) return refuse(`level must be one of ${TOPICS.levels.map(l => l.id).join(", ")}.`);
			const earlier = [...savedDraws(session), ...thisTurn];
			const result = drawFromBank(bank.items, readRecaps(host.dataDirectory), {
				topic: session.topic ?? null,
				level: (requested as LevelId | undefined) ?? null,
				today: localIsoDate(host.now?.() ?? new Date()),
				drawn: new Set(earlier.flatMap(d => d.drawn)),
				offered: new Set(earlier.flatMap(d => d.due)),
				random: host.random ?? Math.random,
			});
			const details: DrawDetails = {
				drawn: [...result.returns.flatMap(r => r.item ? [r.item.id] : []), ...result.items.map(i => i.id)],
				due: result.returns.map(r => ideaKey(r.entry.idea)),
			};
			thisTurn.push(details);
			const sections = [STARTING_POINTS];
			if (result.returns.length) sections.push("## Due returns", ...result.returns.map(r => returnText(r, ideaName)));
			if (result.items.length) sections.push("## New questions", ...result.items.map(i => itemText(i, ideaName)));
			if (!result.returns.length && !result.items.length) sections.push("No bank questions are left for this session's scope. Write your own problems.");
			return { content: [{ type: "text", text: sections.join("\n\n") }] as Text, details };
		},
	};
	return [draw];
}
