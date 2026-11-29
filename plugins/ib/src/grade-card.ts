import type { ChatRecord, PluginLearningData, PluginToolContext, PracticeCardFlip, PracticeCardSubmission } from "learnharness-plugin-api";
import * as z from "zod";
import "./zod-messages.ts";
import type { NumericAnswer } from "./bank.ts";
import { CARD_TYPE, rowId, type CardPayload } from "./cards.ts";
import { gradeQuotes, gradedInCode, normalize, type Grade as NumberGrade, type QuoteEntry, type Unclear } from "./numeric.ts";
import { MISS_CLASSES, isOwnCard, localIsoDate, type AnswerRow, type IdeaId, type MissClass, type RecordStore } from "./practice-record.ts";

export const GRADE_CARD = "grade_card";

export type Verdict = "right" | "partly" | "wrong";
export type Attempt = 1 | 2;
type FlipState = PracticeCardFlip["state"];

export const FLIPS: Readonly<Record<Attempt, Readonly<Record<Verdict, FlipState>>>> = {
	1: { right: "right", partly: "retry", wrong: "retry" },
	2: { right: "right", partly: "wrong-again", wrong: "wrong-again" },
};

export const CARD_INSTRUCTIONS = `## Cards

A Practice session whose transcript opens with "[Session context] — this Practice session is a deck of cards" is a card session. Code poses each card and moves on to the next when the learner presses Next or Skip, and the learner ends the session with Done for now. You have no problem or conclude tool. Each card's call arguments hold the question the learner sees, the bank's model answer (modelSolution) and, in payload, its rubric, common wrong answers, numeric answers and Ideas.

When the learner submits an answer, your one job is to grade it: call \`${GRADE_CARD}\` once, and nothing else. The learner sees only what you put in that call, so write no other text and open no other tool. The card shows your line, hints and misconception as plain text, so write them without Markdown or LaTeX. The call ends your turn.

Before you grade, solve the card yourself and check the bank's model answer: it is a reference to grade against, not a script, and a drafting note can say what is wrong with it. Grade the answer on that answer alone. A card that came back starts undemonstrated. For a stale-risk card, grade the reasoning, never the facts or figures.

In a card session these rules replace the doctrine's where they differ:

- **The verdict.** right, partly or wrong, honestly. A hint never turns a wrong answer right, and you never soften a verdict.
- **The line.** One line. On a right answer, why it is right: the move that made it work. Otherwise, what is missing or where it first broke, never the correction.
- **Hints.** With a first answer that is not right, write three hints, each more specific than the last: 1. a nudge (the doctrine's R0 to R2), 2. the first step (R3 and R4), 3. a worked example of the same idea with different numbers (R5, on another problem, so the card's own answer is still the learner's to produce). The learner sees your line and the first hint, opens the others one at a time, and gets one more try on the same card. That one retry is the only time a card is asked again on its own surface.
- **The reveal.** After a second answer that is not right, the card shows the bank's model answer, saved when the card was posed. You never write the answer out yourself, except on the learner's own question.
- **The learner's own question.** A card whose modelSolution says it has no model answer is a question the learner pasted. It has no rubric or common wrong answers. Solve it first and grade against your solution. With a second answer that is not right, pass \`answer\`: your worked answer, in a few plain lines, which the card shows in place of a model answer.
- **Numbers.** When the card's payload lists numeric answers, pass \`numeric\` with an entry for each value the learner gave a final answer for: its label, a quote and a sign. The quote is their final answer copied word for word from their answer: the shortest phrase with the number, its unit and scale, and any direction word, such as "falls by $7.50" or "cash (2.5)". The sign is the way their number goes against the value's label, as the bank signs it. A fall, loss, outflow, hit, dilution or accounting bracket is negative, so "falls by $7.50", "cash (2.5)" and "6.7% dilutive" are all negative, even for a value labelled Dilution. When the label names a loss, cost or other quantity that the payload lists as positive, such as Impairment loss = 250 or Annual cash burn = 5, a number they give as that quantity is positive. A number they give as the opposite of what such a label names is negative: overvalued for an undervaluation, generates for a burn, a discount for a premium, a cushion for a shortfall. A minus or plus they typed counts only for what it means against the label: "NI -7.5" is negative, "+$5M" of cash flow is negative against Annual cash burn = 5, and "Impairment loss: -250" is positive. Take the direction from their words, never from the answer you expect. Leave out a value they rejected, hedged, bounded, asked about, or gave without a direction it needs. Code checks that the quote is theirs, reads its number, unit and scale, and grades it with your sign, once per answer. The card is right only when code grades every value right: a right verdict otherwise is refused with code's grades, and you grade the answer partly or wrong instead. Never re-grade a number yourself.
- **Misses.** With every answer that is not right, give the miss class (cue, discrimination, execution, careless or structural) and which of the card's Ideas the miss was on; leave them out when it was on all of them. A structural miss, or an answer that is one of the common wrong answers, also gets the misconception: one line naming the wrong belief. The card shows it after the second wrong answer.
- **Progression.** A card ends when it is right or after its second answer. There are no closing retests: a missed Idea comes back on later days, and that is its retest.
- **Chat on a flipped card.** Once a card has flipped, the learner can type to you about it. Their message arrives as an ordinary message, not an answer. Reply in a few sentences about this card, in plain text without Markdown or LaTeX, and end your turn. Stay surgical: what your line or a hint means, why a step works, what the misconception is. While the card still has its retry, the answer stays theirs: give at most the next of the hints you wrote, never the answer. Never call \`${GRADE_CARD}\` for a message, and never move on to another card: only the learner's Next or Skip does. When they need the idea taught again, point them to Learn this on the card.`;

const MAX_LINE = 400, MAX_HINT = 1_200, MAX_ANSWER = 4_000;
const line = z.string().trim().min(1).max(MAX_LINE);
const grade = z.strictObject({
	verdict: z.enum(["right", "partly", "wrong"]),
	line,
	hints: z.tuple([z.string().trim().min(1).max(MAX_HINT), z.string().trim().min(1).max(MAX_HINT), z.string().trim().min(1).max(MAX_HINT)]).optional(),
	misconception: line.optional(),
	answer: z.string().trim().min(1).max(MAX_ANSWER).optional(),
	missClass: z.enum(MISS_CLASSES).optional(),
	missedIdeas: z.array(z.string().min(1)).optional(),
	numeric: z.array(z.strictObject({ label: z.string().min(1), quote: z.string(), sign: z.enum(["positive", "negative"]) })).optional(),
});
type Grade = z.infer<typeof grade>;

export const gradeParameters = {
	type: "object",
	additionalProperties: false,
	required: ["verdict", "line"],
	properties: {
		verdict: { type: "string", enum: ["right", "partly", "wrong"], description: "Your verdict on this answer alone." },
		line: { type: "string", maxLength: MAX_LINE, description: "One line: why it is right, or what is missing or where it first broke. Never the correction." },
		hints: {
			type: "array", minItems: 3, maxItems: 3, items: { type: "string", maxLength: MAX_HINT },
			description: "Only with a first answer that is not right: 1. a nudge, 2. the first step, 3. a worked example of the same idea with different numbers.",
		},
		misconception: { type: "string", maxLength: MAX_LINE, description: "The wrong belief, in one line, when the miss is structural or the answer is a common wrong answer." },
		answer: { type: "string", maxLength: MAX_ANSWER, description: "Only on the learner's own question, with a second answer that is not right: your worked answer, which the card shows in place of a model answer." },
		missClass: { type: "string", enum: [...MISS_CLASSES], description: "Required when the answer is not right." },
		missedIdeas: { type: "array", items: { type: "string" }, description: "The card's Idea IDs the miss was on. Leave out when it was on all of them." },
		numeric: {
			type: "array",
			description: "Only on a card whose payload lists numeric answers: one entry per value the learner gave a final answer for. Leave out a value they did not answer.",
			items: {
				type: "object",
				additionalProperties: false,
				required: ["label", "quote", "sign"],
				properties: {
					label: { type: "string", description: "The value's label, as the payload lists it." },
					quote: { type: "string", description: "The learner's final answer for this value, copied word for word from their answer: the shortest phrase with the number, its unit and scale, and any sign or direction word." },
					sign: { type: "string", enum: ["positive", "negative"], description: "The way the learner's number goes against the label, as the bank signs it. Negative for a fall, loss, outflow, hit, dilution or accounting bracket, and positive otherwise. A quantity the label names and the payload lists as positive, such as Impairment loss = 250 or Annual cash burn = 5, is positive, and its opposite (a gain, generates, a discount, overvalued) is negative. A typed minus or plus counts only for what it means against the label." },
				},
			},
		},
	},
} as const;

interface Graded { readonly flip: PracticeCardFlip; readonly row: AnswerRow }
interface ActiveCard {
	readonly problemId: string;
	readonly payload: CardPayload;
	readonly grades: Graded[];
	answer: PracticeCardSubmission | null;
	refusals: number;
	refusedGrades: Map<string, Checked>;
	readonly refusedByAnswer: Map<string, Map<string, Checked>>;
}
type Details = { pluginProblem?: { pluginId?: unknown; typeId?: unknown; problemId?: unknown; input?: { payload?: unknown } }; card?: unknown; cardFlip?: PracticeCardFlip; row?: AnswerRow; numbers?: unknown; cardUngraded?: unknown };

type RefusedGrade = { readonly label: string; readonly quote: string; readonly grade: NumberGrade };
const readRefusedGrades = (value: unknown): RefusedGrade[] => Array.isArray(value)
	? value.filter((n): n is RefusedGrade => typeof n?.label === "string" && typeof n.quote === "string" && typeof n.grade?.status === "string")
	: [];

function activeCard(messages: ChatRecord["messages"], pluginId: string): ActiveCard | null {
	let card: ActiveCard | null = null;
	for (const m of messages) {
		if (m.role === "toolResult") {
			const details = m.details as Details | undefined;
			const pose = details?.pluginProblem;
			if (!m.isError && pose?.pluginId === pluginId && pose.typeId === CARD_TYPE && details?.card && typeof pose.problemId === "string") {
				card = { problemId: pose.problemId, payload: pose.input?.payload as CardPayload, grades: [], answer: null, refusals: 0, refusedGrades: new Map(), refusedByAnswer: new Map() };
			} else if (card && !m.isError && m.toolName === GRADE_CARD && details?.cardFlip && details.row) {
				card.grades.push({ flip: details.cardFlip, row: details.row });
				card.answer = null;
				card.refusedGrades = new Map();
				card.refusedByAnswer.clear();
			} else if (card?.answer && m.isError && m.toolName === GRADE_CARD) {
				card.refusals = Math.max(card.refusals + 1, details?.cardUngraded === true ? MAX_REFUSALS : 0);
				for (const { label, quote, grade } of readRefusedGrades(details?.numbers)) {
					const answer = card.payload.numeric?.find(a => a.label === label);
					if (answer && !card.refusedGrades.has(label)) card.refusedGrades.set(label, { answer, quote, grade });
				}
			}
		} else if (m.role === "assistant" && m.content.some(block => block.type === "toolCall" && block.name === "conclude")) {
			card = null;
		} else if (card && m.role === "custom" && m.customType === "plugin-problem-submission") {
			const details = m.details as { problemId?: unknown; submission?: PracticeCardSubmission };
			if (details.problemId === card.problemId && details.submission) {
				const text = normalize(details.submission.answer);
				card.answer = details.submission;
				card.refusals = 0;
				card.refusedGrades = card.refusedByAnswer.get(text) ?? new Map();
				card.refusedByAnswer.set(text, card.refusedGrades);
			}
		}
	}
	return card;
}

type Problems = { problems: string[] };
function readGrade(raw: unknown, attempt: Attempt, payload: CardPayload): Grade | Problems {
	const parsed = grade.safeParse(raw);
	if (!parsed.success) return { problems: parsed.error.issues.map(issue => `${issue.path.join(".") || "input"}: ${issue.message}`) };
	const g = parsed.data, problems: string[] = [];
	const reveal = attempt === 2 && g.verdict !== "right", own = isOwnCard(payload.card);
	if (reveal && own && !g.answer) problems.push("answer: this is the learner's own question, with no model answer, so the card shows your worked answer");
	if (g.answer && !(reveal && own)) problems.push("answer: only the learner's own question, after a second answer that is not right, takes your worked answer");
	if (g.verdict === "right") {
		if (g.missClass || g.missedIdeas?.length || g.hints || g.misconception) problems.push("a right answer takes only the verdict, the line and its numbers");
	} else {
		if (!g.missClass) problems.push(`missClass: give the miss class (${MISS_CLASSES.join(", ")})`);
		if (attempt === 1 && !g.hints) problems.push("hints: a first answer that is not right needs three hints: a nudge, the first step, a worked example with different numbers");
		if (attempt === 2 && g.hints) problems.push("hints: the retry was the last try, so give no hints");
		if (g.missClass === "structural" && !g.misconception) problems.push("misconception: a structural miss names the wrong belief");
		const ideas = new Set(payload.ideas.map(idea => idea.id as string));
		const unknown = (g.missedIdeas ?? []).filter(id => !ideas.has(id));
		if (unknown.length) problems.push(`missedIdeas: ${unknown.join(", ")} ${unknown.length === 1 ? "is not an Idea" : "are not Ideas"} of this card (${[...ideas].join(", ") || "none"})`);
	}
	return problems.length ? { problems } : g;
}

interface Checked { readonly answer: NumericAnswer; readonly quote: string | null; readonly grade: NumberGrade }

const UNCLEAR: Readonly<Record<Unclear, (quote: string) => string>> = {
	"no quote": () => "You gave no quote, so code did not grade it. If they stated a final answer for it, quote it.",
	"not in message": quote => `${quote} is not in their answer word for word.`,
	cut: quote => `${quote} starts or ends inside a word or number they wrote.`,
	"no number": quote => `${quote} holds no number.`,
	"several numbers": quote => `${quote} holds more than one number.`,
};

function checkedLine({ answer, quote, grade }: Checked): string {
	const quoted = JSON.stringify(quote ?? "");
	if (grade.status === "unclear") return `${answer.label}: unclear. ${UNCLEAR[grade.why](quoted)}`;
	if ("why" in grade) return `${answer.label}: wrong. ${quoted} is in a unit that cannot mean this value, which is in ${answer.unit === "none" ? "plain units" : answer.unit}`;
	return `${answer.label}: ${grade.status}. ${quoted} reads as ${grade.given}`;
}

const unquoted = (grade: NumberGrade) => grade.status === "unclear" && grade.why === "no quote";

/** Code's grade of each numeric value in this answer, keeping the first grade a value got; null when code does not grade the card's numbers. */
function checkNumbers(card: ActiveCard, answer: string, quotes: Grade["numeric"], graded: Map<string, Checked>): Checked[] | Problems | null {
	const answers = card.payload.numeric;
	if (!gradedInCode(card.payload.card, answers)) return null;
	const labels = answers.map(a => normalize(a.label));
	const entries: (QuoteEntry | null)[] = answers.map(() => null);
	for (const { label, quote, sign } of quotes ?? []) {
		const i = labels.indexOf(normalize(label));
		if (i === -1) return { problems: [`numeric: ${JSON.stringify(label)} is not a value of this card; its labels are ${answers.map(a => JSON.stringify(a.label)).join(", ")}`] };
		if (entries[i]) return { problems: [`numeric: ${JSON.stringify(answers[i]!.label)} has more than one quote; pass one final answer per value`] };
		entries[i] = { quote, negative: sign === "negative" };
	}
	const fresh = gradeQuotes(answers, entries, answer);
	return answers.map((a, i) => {
		const kept = graded.get(a.label);
		if (kept) return kept;
		const checked: Checked = { answer: a, quote: entries[i]?.quote ?? null, grade: fresh[i]! };
		if (!unquoted(checked.grade)) graded.set(a.label, checked);
		return checked;
	});
}

const missedOnBoth = (first: readonly IdeaId[], second: readonly IdeaId[]): IdeaId[] => first.length && second.length ? [...new Set([...first, ...second])] : [];

function answerRow(state: FlipState, g: Grade, card: ActiveCard, session: string, day: AnswerRow["day"]): AnswerRow {
	const fields = { id: rowId(session, card.problemId), session, card: card.payload.card, ideas: card.payload.ideas.map(idea => idea.id), topic: card.payload.topic, day };
	const hints = Math.min(3, Math.max(1, card.answer?.hints ?? 1)) as 1 | 2 | 3;
	const miss = { missClass: (g.missClass ?? null) as MissClass | null, missedIdeas: (g.missedIdeas ?? []) as IdeaId[] };
	if (state === "retry") return { ...fields, ...miss, result: "missed", hints: 1 };
	if (state === "wrong-again") {
		const first = card.grades[0]?.row;
		return { ...fields, ...miss, missedIdeas: first && "missedIdeas" in first ? missedOnBoth(first.missedIdeas, miss.missedIdeas) : miss.missedIdeas, result: "missed", hints };
	}
	if (!card.grades.length) return { ...fields, result: "right", hints: 0 };
	const first = card.grades[0]!.row;
	return { ...fields, result: "hinted", hints, missClass: "missClass" in first ? first.missClass : null, missedIdeas: "missedIdeas" in first ? first.missedIdeas : [] };
}

const SAYS: Readonly<Record<FlipState, string>> = {
	right: "Graded right. The card shows your line and Next.",
	retry: "Graded: one more try. The learner sees your line and the first hint, can open the others, and answers again.",
	"wrong-again": "Graded: wrong again. The card shows your line, the model answer and the misconception.",
};

export interface GradeHost {
	record: RecordStore;
	learning: Pick<PluginLearningData, "getSession">;
	pluginId: string;
	now?: () => Date;
}

type Refused = Problems & { numbers?: RefusedGrade[]; cardUngraded?: true };
type Result = { content: [{ type: "text"; text: string }]; details: { cardFlip: PracticeCardFlip; row: AnswerRow } | Refused; isError?: true; terminate?: true };
const refuse = (problems: string[], numbers?: Map<string, Checked>): Result => ({
	content: [{ type: "text", text: `Not graded:\n${problems.map(p => `- ${p}`).join("\n")}` }],
	details: { problems, ...numbers && { numbers: [...numbers].map(([label, { quote, grade }]) => ({ label, quote: quote!, grade })) } },
	isError: true,
});

const MAX_REFUSALS = 3;
const STOPPED = `Grading stopped after ${MAX_REFUSALS} refused calls. The card is left ungraded and the learner can answer again.`;

export function gradeCardTool(host: GradeHost, context: PluginToolContext) {
	const thisTurn: Graded[] = [];
	const numbersByTry = new Map<string, Map<string, Checked>>();
	let refusals: number | undefined, stopping = false;
	const refused = () => refusals ??= answerRefusals();
	const stop = (result: Result): Result => ({ ...result, content: [{ type: "text", text: `${result.content[0].text}\n${STOPPED}` }], details: { ...result.details as Refused, cardUngraded: true }, terminate: true });
	return {
		name: GRADE_CARD,
		label: "Grade",
		description: "Grade the learner's answer to the active card. Call it once per answer; it writes the answer to the Practice Record, flips the card and ends your turn.",
		parameters: gradeParameters,
		executionMode: "sequential" as const,
		// Pi refuses a call that fails the schema before execute runs, so the count lives here, where every call passes first.
		prepareArguments(args: unknown) {
			stopping = refused() >= MAX_REFUSALS;
			refusals = refused() + 1;
			return stopping ? { verdict: "wrong", line: STOPPED } : args;
		},
		async execute(_toolCallId: string, raw: unknown): Promise<Result> {
			const result = stopping ? refuse(["this answer has no refused calls left"]) : grade(raw);
			if (!result.isError) refusals = 0;
			return result.isError && refused() >= MAX_REFUSALS ? stop(result) : result;
		},
	};

	function answerRefusals(): number {
		const session = host.learning.getSession(context.chatId);
		return (session && activeCard(session.messages, host.pluginId)?.refusals) ?? 0;
	}

	function grade(raw: unknown): Result {
		const session = host.learning.getSession(context.chatId);
		const card = session && activeCard(session.messages, host.pluginId);
		if (!card) return refuse(["no card is active in this session"]);
		for (const graded of thisTurn) { card.grades.push(graded); card.answer = null; }
		if (card.grades.at(-1) && card.grades.at(-1)!.flip.state !== "retry") return refuse(["this card is already done; the learner moves on with Next"]);
		if (!card.answer) return refuse(["no answer is waiting for a grade; end your turn"]);
		const attempt: Attempt = card.grades.length ? 2 : 1;
		const g = readGrade(raw, attempt, card.payload);
		if ("problems" in g) return refuse(g.problems);
		const tryKey = `${card.problemId}:${attempt}`;
		if (!numbersByTry.has(tryKey)) numbersByTry.set(tryKey, card.refusedGrades);
		const graded = numbersByTry.get(tryKey)!;
		const numbers = checkNumbers(card, card.answer.answer, g.numeric, graded);
		if (numbers && "problems" in numbers) return refuse(numbers.problems);
		if (numbers && g.verdict === "right" && numbers.some(n => n.grade.status !== "right")) {
			return refuse([...numbers.map(checkedLine), "a numeric card is right only when code grades every value right: grade this answer partly or wrong, with its hints and miss class"], graded);
		}
		const state = FLIPS[attempt][g.verdict];
		const row = answerRow(state, g, card, context.chatId, localIsoDate(host.now?.() ?? new Date()));
		host.record.append({ answer: row });
		const flip: PracticeCardFlip = state === "right" ? { state, line: g.line }
			: state === "retry" ? { state, line: g.line, hints: g.hints! }
			: { state, line: g.line, misconception: g.misconception ?? null, ...(g.answer ? { answer: g.answer } : {}) };
		thisTurn.push({ flip, row });
		return { content: [{ type: "text", text: SAYS[state] }], details: { cardFlip: flip, row } };
	}
}
