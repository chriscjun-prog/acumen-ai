import type { ChatRecord, PluginBackendContext, PluginToolContext } from "learnharness-plugin-api";
import type { Bank, BankItem } from "./bank.ts";
import { DRAW_SIZE, drawFromBank, type DueReturn } from "./draw.ts";
import { checkNumeric, type NumericResult } from "./numeric.ts";
import { localIsoDate, readRecaps } from "./practice-record.ts";
import { TOPICS, type LevelId } from "./topics.ts";

export const BANK_QUESTIONS = "bank_questions";
export const CHECK_NUMERIC = "check_numeric";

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
- When you pose a numeric bank question with its own numbers, call \`${CHECK_NUMERIC}\` with its id once the learner claims an answer. Code checks each number within its tolerance; explain the misses in words and never re-grade a number yourself. A problem whose numbers you changed has no bank answer, so you grade it.
- In the Recap, a bank question's Ideas are the proposition ids it lists. When it lists none, give the Idea a short label.`;

const level = { type: "string", enum: TOPICS.levels.map(l => l.id), description: "Draw only this level. Leave out to draw both." } as const;
export const drawParameters = { type: "object", additionalProperties: false, properties: { level } } as const;
export const checkParameters = {
	type: "object",
	additionalProperties: false,
	required: ["item"],
	properties: { item: { type: "string", description: "The id of the numeric bank question you posed, such as acc-0002." } },
} as const;

type Text = [{ type: "text"; text: string }];
type Refusal = { content: Text; details: { problems: string[] }; isError: true };
const refuse = (problem: string): Refusal => ({ content: [{ type: "text", text: problem }], details: { problems: [problem] }, isError: true });

function drawnBefore(session: ChatRecord): string[] {
	return session.messages.flatMap(message => {
		if (message.role !== "toolResult" || message.toolName !== BANK_QUESTIONS || message.isError) return [];
		const drawn = (message.details as { drawn?: unknown } | undefined)?.drawn;
		return Array.isArray(drawn) ? drawn.filter((id): id is string => typeof id === "string") : [];
	});
}

function latestAnswer(session: ChatRecord): string | null {
	for (let i = session.messages.length - 1; i >= 0; i--) {
		const message = session.messages[i]!;
		if (message.role === "custom" && message.customType === "practice-thinking") return message.content;
		if (message.role === "user") {
			const text = typeof message.content === "string" ? message.content : message.content.flatMap(part => part.type === "text" ? [part.text] : []).join("\n");
			if (text.trim()) return text;
		}
	}
	return null;
}

const STALE_RISK = /\bSTALE RISK\b/;

function itemText(item: BankItem, ideaName: (id: string) => string | undefined): string {
	const topic = TOPICS.topics.find(t => t.id === item.topic)!.label;
	const lines = [`### ${item.id} · ${topic} · ${item.level} · ${item.kind}`, `Question: ${item.question}`, `Model answer: ${item.modelAnswer}`];
	if (item.rubric.length) lines.push("Rubric:", ...item.rubric.map(r => `- ${r.required ? "Required" : "Optional"}: ${r.point}`));
	if (item.commonWrongAnswers.length) lines.push("Common wrong answers:", ...item.commonWrongAnswers.map(w => `- "${w.answer}": ${w.why}`));
	if (item.numeric) lines.push(`Numeric answers, checked by \`${CHECK_NUMERIC}\` when you pose it with these numbers: ${item.numeric.map(n => `${n.label} = ${n.value} (${n.unit}, within ${n.tolerance})`).join("; ")}.`);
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
	const byId = new Map(bank.items.map(item => [item.id, item]));
	const drawnThisTurn = new Set<string>();
	let names: Map<string, string> | undefined;
	const ideaName = (id: string) => (names ??= new Map(host.learning.graph().propositions.map(n => [n.id, n.name]))).get(id);

	const draw = {
		name: BANK_QUESTIONS,
		label: "Question Bank",
		description: `Draw up to ${DRAW_SIZE} Question Bank questions for this Practice session, with model answers, rubrics and common wrong answers. Ideas due back from the Practice Record come first. Ideas not due yet are skipped, and nothing drawn earlier in this session comes back. ${STARTING_POINTS}`,
		parameters: drawParameters,
		executionMode: "sequential" as const,
		async execute(_toolCallId: string, raw: unknown) {
			const session = host.learning.getSession(context.chatId);
			if (!session) return refuse("This session no longer exists.");
			const requested = (raw as { level?: unknown } | null)?.level;
			if (requested !== undefined && !TOPICS.isLevelId(requested)) return refuse(`level must be one of ${TOPICS.levels.map(l => l.id).join(", ")}.`);
			const drawn = new Set([...drawnBefore(session), ...drawnThisTurn]);
			const result = drawFromBank(bank.items, readRecaps(host.dataDirectory), {
				topic: session.topic ?? null,
				level: (requested as LevelId | undefined) ?? null,
				today: localIsoDate(host.now?.() ?? new Date()),
				drawn,
				random: host.random ?? Math.random,
			});
			const ids = [...result.returns.flatMap(r => r.item ? [r.item.id] : []), ...result.items.map(i => i.id)];
			for (const id of ids) drawnThisTurn.add(id);
			const sections = [STARTING_POINTS];
			if (result.returns.length) sections.push("## Due returns", ...result.returns.map(r => returnText(r, ideaName)));
			if (result.items.length) sections.push("## New questions", ...result.items.map(i => itemText(i, ideaName)));
			if (!result.returns.length && !result.items.length) sections.push("No bank questions are left for this session's scope. Write your own problems.");
			return { content: [{ type: "text", text: sections.join("\n\n") }] as Text, details: { drawn: ids, due: result.returns.map(r => r.entry.name) } };
		},
	};

	const check = {
		name: CHECK_NUMERIC,
		label: "Numeric check",
		description: `Check the learner's latest answer against a numeric bank question's answers, in code, within each value's tolerance. Call it once the learner claims an answer to a bank question you posed with its own numbers. Explain the misses in words; never re-grade a number yourself.`,
		parameters: checkParameters,
		executionMode: "sequential" as const,
		async execute(_toolCallId: string, raw: unknown) {
			const id = (raw as { item?: unknown } | null)?.item;
			const item = typeof id === "string" ? byId.get(id.trim()) : undefined;
			if (!item) return refuse(`${JSON.stringify(id)} is not a bank question id.`);
			if (!item.numeric) return refuse(`${item.id} has no numeric answers. Grade it against its rubric.`);
			const session = host.learning.getSession(context.chatId);
			if (!session) return refuse("This session no longer exists.");
			const answer = latestAnswer(session);
			if (answer === null) return refuse("The learner has not answered yet.");
			const results = checkNumeric(item.numeric, answer);
			return {
				content: [{ type: "text", text: checkText(item.id, results) }] as Text,
				details: { item: item.id, results: results.map(({ answer, mark }) => ({ label: answer.label, status: mark.status })) },
			};
		},
	};
	return [draw, check];
}

function checkText(id: string, results: readonly NumericResult[]): string {
	const line = ({ answer: a, mark }: NumericResult) => {
		switch (mark.status) {
			case "correct": return `- ${a.label}: correct (they gave "${mark.given.text}").`;
			case "wrong": return `- ${a.label}: wrong (they gave "${mark.given.text}").`;
			case "unclear": return mark.other
				? `- ${a.label}: unclear. They gave both "${mark.given.text}" and "${mark.other.text}" for it. Ask which number is their answer, without saying which one is right, and check again once they reply.`
				: `- ${a.label}: unclear. They gave "${mark.given.text}", but not as their answer for it. Ask for their answer, without saying what it is, and check again once they reply.`;
			case "sign": return `- ${a.label}: right size, but the direction is opposite or not stated (they gave "${mark.given.text}"). Read their words for the direction.`;
			case "missing": return `- ${a.label}: missing (they gave no number for it in ${a.unit === "none" ? "plain units" : a.unit}).`;
		}
	};
	const right = results.filter(r => r.mark.status === "correct").length;
	return [
		`Code checked the learner's latest answer against ${id}: ${right} of ${results.length} correct.`,
		...results.map(line),
		"A value is correct only when no number they gave for it disagrees; the expected values are the question's numeric answers in your bank draw. Explain the misses in words, without giving away the correction before the verdict; never re-grade a number yourself.",
	].join("\n");
}
