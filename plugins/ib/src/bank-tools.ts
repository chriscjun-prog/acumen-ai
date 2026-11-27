import type { ChatRecord, PluginBackendContext, PluginToolContext } from "learnharness-plugin-api";
import type { Bank, BankItem, NumericAnswer, NumericAnswers } from "./bank.ts";
import { DRAW_SIZE, drawFromBank, type DueReturn } from "./draw.ts";
import { followsGuide, gradeQuotes, normalize, type Grade, type QuoteEntry, type Unclear } from "./numeric.ts";
import { ideaKey, localIsoDate, readRecaps } from "./practice-record.ts";
import { TOPICS, type LevelId } from "./topics.ts";

export const BANK_QUESTIONS = "bank_questions";
export const CHECK_NUMERIC = "check_numeric";

export type BankHost = Pick<PluginBackendContext, "dataDirectory"> & {
	learning: Pick<PluginBackendContext["learning"], "getSession" | "graph">;
	now?: () => Date;
	random?: () => number;
};

const STARTING_POINTS = "Bank questions are starting points, not scripts. Use a bank question's wording at most once; retests and returning Ideas always get a fresh surface. Never announce a problem's target. Solve and shortcut-check every problem yourself before you pose it, even with a bank model answer: the model answer is a reference to grade against, not your commitment.";

const QUOTE_RULE = `When the learner answers a numeric bank question you posed with its own numbers, call \`${CHECK_NUMERIC}\` with its id. For each value they gave a final answer for, pass its label, a quote and a sign. The quote is their final answer copied word for word from their latest message: the shortest phrase with the number, its unit and scale, and any direction word, such as "falls by $7.50" or "cash (2.5)". The sign is the way their number goes against the value's label, as the bank signs it. A fall, loss, outflow, hit, dilution or accounting bracket is negative, so "falls by $7.50", "cash (2.5)" and "6.7% dilutive" are all negative, even for a value labelled Dilution. When the label names a loss, cost or other quantity that the draw lists as positive, such as Impairment loss = 250 or Annual cash burn = 5, a number they give as that quantity is positive. A number they give as the opposite of what such a label names is negative: overvalued for an undervaluation, generates for a burn, a discount for a premium, a cushion for a shortfall. A minus or plus they typed counts only for what it means against the label: "NI -7.5" is negative, "+$5M" of cash flow is negative against Annual cash burn = 5, and "Impairment loss: -250" is positive. Take the direction from their words, never from the answer you expect. Leave out a value they rejected, hedged, bounded, asked about, or gave without a direction it needs. Code checks that the quote is theirs, reads its number, unit and scale, and grades it with your sign. Code grades each value once per learner message and refuses a second check of it, so after a wrong or unclear value, ask the learner. Never re-grade a number yourself.`;

export const BANK_INSTRUCTIONS = `## The Question Bank

The \`${BANK_QUESTIONS}\` tool draws up to ${DRAW_SIZE} questions from Acumen's Question Bank, each with its model answer, rubric and common wrong answers. A Topic session draws from its Topic; Free for all draws from every Topic. Ideas the Practice Record says are due back come first. Call it whenever you need material, including at the start when the learner picked nothing. Only what it returns is in your context, never the whole bank.

${STARTING_POINTS}

- A due return decides only which Idea comes up. In this session it starts undemonstrated, like every Idea.
- When the learner has not been taught the material, treat a bank question as a problem from outside: solve it, map the propositions it needs, then hints, verdict and retest. A misconception gets a surgical nudge, never a re-teach, and goes to the Recap's Learn next. Never teach the Topic because the map is empty.
- A question marked stale risk depends on current market data or is personal. Grade the reasoning only, never the facts or figures.
- ${QUOTE_RULE} Explain a wrong value in words, without giving the right number before the verdict. For an unclear value, ask for their final answer without saying what it is. A problem whose numbers you changed has no bank answer, so you grade it.
- In the Recap, a bank question's Ideas are the proposition ids it lists. When it lists none, give the Idea a short label.`;

const level = { type: "string", enum: TOPICS.levels.map(l => l.id), description: "Draw only this level. Leave out to draw both." } as const;
export const drawParameters = { type: "object", additionalProperties: false, properties: { level } } as const;
export const checkParameters = {
	type: "object",
	additionalProperties: false,
	required: ["item", "answers"],
	properties: {
		item: { type: "string", description: "The id of the numeric bank question you posed, such as acc-0002." },
		answers: {
			type: "array",
			description: "One entry per value the learner gave a final answer for. Leave out a value they did not answer.",
			items: {
				type: "object",
				additionalProperties: false,
				required: ["label", "quote", "sign"],
				properties: {
					label: { type: "string", description: "The value's label, as the bank draw lists it." },
					quote: { type: "string", description: "The learner's final answer for this value, copied word for word from their latest message: the shortest phrase with the number, its unit and scale, and any sign or direction word." },
					sign: { type: "string", enum: ["positive", "negative"], description: "The way the learner's number goes against the label, as the bank signs it. Negative for a fall, loss, outflow, hit, dilution or accounting bracket, and positive otherwise. A quantity the label names and the draw lists as positive, such as Impairment loss = 250 or Annual cash burn = 5, is positive, and its opposite (a gain, generates, a discount, overvalued) is negative. A typed minus or plus counts only for what it means against the label." },
				},
			},
		},
	},
} as const;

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

type Answer = { id: string; text: string };

function latestAnswer(session: ChatRecord): Answer | null {
	for (const message of session.messages.toReversed()) {
		if (message.role === "custom" && message.customType === "practice-thinking") {
			const text = (message.details as { text?: unknown } | undefined)?.text;
			return { id: message.id, text: typeof text === "string" ? text : message.content };
		}
		if (message.role === "user") {
			const text = typeof message.content === "string" ? message.content : message.content.flatMap(part => part.type === "text" ? [part.text] : []).join("\n");
			if (text.trim()) return { id: message.id, text };
		}
	}
	return null;
}

type CheckDetails = { item: string; message: string; results: Array<{ label: string } & Grade> };

function savedChecks(session: ChatRecord): CheckDetails[] {
	return session.messages.flatMap(message => {
		if (message.role !== "toolResult" || message.toolName !== CHECK_NUMERIC || message.isError) return [];
		const details = message.details as Partial<CheckDetails> | undefined;
		return typeof details?.item === "string" && typeof details.message === "string" && Array.isArray(details.results) ? [details as CheckDetails] : [];
	});
}

const gradedLabels = (checks: readonly CheckDetails[], item: string, message: string) =>
	new Set(checks.filter(c => c.item === item && c.message === message).flatMap(c => c.results.flatMap(r => "why" in r && r.why === "no quote" ? [] : [r.label])));

type EntriesOrProblem = { entries: (QuoteEntry | null)[] } | { problem: string };

function entriesFor(id: string, numeric: NumericAnswers, raw: unknown): EntriesOrProblem {
	if (!Array.isArray(raw)) return { problem: "answers must be a list of { label, quote, sign }." };
	const labels = numeric.map(a => normalize(a.label));
	const entries: (QuoteEntry | null)[] = numeric.map(() => null);
	for (const entry of raw as unknown[]) {
		const { label, quote, sign } = (entry ?? {}) as { label?: unknown; quote?: unknown; sign?: unknown };
		if (typeof label !== "string" || typeof quote !== "string" || (sign !== "positive" && sign !== "negative")) return { problem: "Each answer needs a label and a quote, both strings, and a sign, positive or negative." };
		const i = labels.indexOf(normalize(label));
		if (i === -1) return { problem: `${JSON.stringify(label)} is not a value of ${id}. Its labels are ${numeric.map(a => JSON.stringify(a.label)).join(", ")}.` };
		if (entries[i] !== null) return { problem: `${JSON.stringify(numeric[i]!.label)} has more than one quote. Pass one final answer per value.` };
		entries[i] = { quote, negative: sign === "negative" };
	}
	return { entries };
}

const UNCLEAR: Readonly<Record<Unclear, (quote: string) => string>> = {
	"no quote": () => "You gave no quote, so code did not grade it. If they stated a final answer for it, quote it; otherwise ask for one.",
	"not in message": quote => `${quote} is not in their latest message word for word.`,
	cut: quote => `${quote} starts or ends inside a word or number they wrote.`,
	"no number": quote => `${quote} holds no number.`,
	"several numbers": quote => `${quote} holds more than one number.`,
};
const FINAL = "Each graded value is final for this message: ask the learner about a wrong or unclear one, and check their next message.";
const alreadyGraded = (labels: readonly string[]) => `${labels.map(l => JSON.stringify(l)).join(", ")} already graded; ask the learner instead.`;

function gradeLine(answer: NumericAnswer, raw: string | null, grade: Grade): string {
	const quote = JSON.stringify(raw ?? "");
	if (grade.status === "unclear") return `- ${answer.label}: unclear. ${UNCLEAR[grade.why](quote)}`;
	if ("why" in grade) return `- ${answer.label}: wrong. ${quote} is in a unit that cannot mean this value, which is in ${answer.unit === "none" ? "plain units" : answer.unit}.`;
	return `- ${answer.label}: ${grade.status}. ${quote} reads as ${grade.given}.`;
}

const STALE_RISK = /\bSTALE RISK\b/;
const KEYED_TO_ONE_TIMING: ReadonlySet<string> = new Set(["val-0265"]);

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
	const byId = new Map(bank.items.map(item => [item.id, item]));
	const thisTurn: DrawDetails[] = [];
	const checkedThisTurn: CheckDetails[] = [];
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

	const check = {
		name: CHECK_NUMERIC,
		label: "Numeric check",
		description: `Grade the learner's answer to a numeric bank question in code. ${QUOTE_RULE}`,
		parameters: checkParameters,
		executionMode: "sequential" as const,
		async execute(_toolCallId: string, raw: unknown) {
			const { item: id, answers } = (raw ?? {}) as { item?: unknown; answers?: unknown };
			const item = typeof id === "string" ? byId.get(id.trim()) : undefined;
			if (!item) return refuse(`${JSON.stringify(id)} is not a bank question id.`);
			if (!item.numeric) return refuse(`${item.id} has no numeric answers. Grade it against its rubric.`);
			if (followsGuide(item.numeric)) return refuse(`${item.id}'s numeric answers follow the guide where the bank disputes it, so code does not grade it. Grade it against its rubric.`);
			if (KEYED_TO_ONE_TIMING.has(item.id)) return refuse(`${item.id}'s numeric answers assume one timing of its cash flow where another fair reading gives other numbers, so code does not grade it. Grade it against its rubric.`);
			const parsed = entriesFor(item.id, item.numeric, answers);
			if ("problem" in parsed) return refuse(parsed.problem);
			const { entries } = parsed;
			const session = host.learning.getSession(context.chatId);
			if (!session) return refuse("This session no longer exists.");
			const message = latestAnswer(session);
			if (message === null) return refuse("The learner has not answered yet.");
			const done = gradedLabels([...savedChecks(session), ...checkedThisTurn], item.id, message.id);
			const again = item.numeric.flatMap((answer, i) => entries[i] && done.has(answer.label) ? [answer.label] : []);
			if (again.length) return refuse(alreadyGraded(again));
			const grades = gradeQuotes(item.numeric, entries, message.text);
			const details: CheckDetails = { item: item.id, message: message.id, results: item.numeric.map((answer, i) => ({ label: answer.label, ...grades[i]! })) };
			checkedThisTurn.push(details);
			const right = grades.filter(g => g.status === "right").length;
			const text = [
				`Code graded your quotes of the learner's latest message against ${item.id}: ${right} of ${grades.length} right.${right < grades.length ? ` ${FINAL}` : ""}`,
				...item.numeric.map((answer, i) => gradeLine(answer, entries[i]?.quote ?? null, grades[i]!)),
			].join("\n");
			return { content: [{ type: "text", text }] as Text, details };
		},
	};
	return [draw, check];
}
