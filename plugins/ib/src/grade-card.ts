import type { ChatRecord, PluginLearningData, PluginToolContext, PracticeCardFlip, PracticeCardSubmission } from "learnharness-plugin-api";
import * as z from "zod";
import "./zod-messages.ts";
import { CARD_TYPE, rowId, type CardPayload } from "./cards.ts";
import { MISS_CLASSES, localIsoDate, type AnswerRow, type IdeaId, type MissClass, type RecordStore } from "./practice-record.ts";

export const GRADE_CARD = "grade_card";

export type Verdict = "right" | "partly" | "wrong";
export type Attempt = 1 | 2;
type FlipState = PracticeCardFlip["state"];

/** Code turns the verdict and the try into the flip (DECISIONS, After an answer, the card flips). */
export const FLIPS: Readonly<Record<Attempt, Readonly<Record<Verdict, FlipState>>>> = {
	1: { right: "right", partly: "retry", wrong: "retry" },
	2: { right: "right", partly: "wrong-again", wrong: "wrong-again" },
};

/**
 * Code's own verdict on an answer, which overrides the model's. Numeric
 * cards get one from P1b's checker; until it lands this is always null and
 * the model's verdict stands.
 */
export function codeVerdict(_payload: CardPayload, _answer: string): Verdict | null {
	return null;
}

export const CARD_INSTRUCTIONS = `## Cards

A Practice session whose transcript opens with "[Session context] — this Practice session is a deck of cards" is a card session. Code poses each card and moves on to the next when the learner presses Next or Skip, and the learner ends the session with Done for now. You have no problem or conclude tool. Each card's call arguments hold the question the learner sees, the bank's model answer (modelSolution) and, in payload, its rubric, common wrong answers, numeric answers and Ideas.

Your one job is to grade each answer the learner submits: call \`${GRADE_CARD}\` once, and nothing else. The learner sees only what you put in that call, so write no other text and open no other tool. The card shows your line, hints and misconception as plain text, so write them without Markdown or LaTeX. The call ends your turn.

Before you grade, solve the card yourself and check the bank's model answer: it is a reference to grade against, not a script, and a drafting note can say what is wrong with it. Grade the answer on that answer alone. A card that came back starts undemonstrated. For a stale-risk card, grade the reasoning, never the facts or figures.

In a card session these rules replace the doctrine's where they differ:

- **The verdict.** right, partly or wrong, honestly. A hint never turns a wrong answer right, and you never soften a verdict.
- **The line.** One line. On a right answer, why it is right: the move that made it work. Otherwise, what is missing or where it first broke, never the correction.
- **Hints.** With a first answer that is not right, write three hints, each more specific than the last: 1. a nudge (the doctrine's R0 to R2), 2. the first step (R3 and R4), 3. a worked example of the same idea with different numbers (R5, on another problem, so the card's own answer is still the learner's to produce). The learner sees your line and the first hint, opens the others one at a time, and gets one more try on the same card. That one retry is the only time a card is asked again on its own surface.
- **The reveal.** After a second answer that is not right, the card shows the bank's model answer, saved when the card was posed. You never write the answer out yourself.
- **Misses.** With every answer that is not right, give the miss class (cue, discrimination, execution, careless or structural) and which of the card's Ideas the miss was on; leave them out when it was on all of them. A structural miss, or an answer that is one of the common wrong answers, also gets the misconception: one line naming the wrong belief. The card shows it after the second wrong answer.
- **Progression.** A card ends when it is right or after its second answer. There are no closing retests: a missed Idea comes back on later days, and that is its retest.`;

const MAX_LINE = 400, MAX_HINT = 1_200;
const line = z.string().trim().min(1).max(MAX_LINE);
const grade = z.strictObject({
	verdict: z.enum(["right", "partly", "wrong"]),
	line,
	hints: z.tuple([z.string().trim().min(1).max(MAX_HINT), z.string().trim().min(1).max(MAX_HINT), z.string().trim().min(1).max(MAX_HINT)]).optional(),
	misconception: line.optional(),
	missClass: z.enum(MISS_CLASSES).optional(),
	missedIdeas: z.array(z.string().min(1)).optional(),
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
		missClass: { type: "string", enum: [...MISS_CLASSES], description: "Required when the answer is not right." },
		missedIdeas: { type: "array", items: { type: "string" }, description: "The card's Idea IDs the miss was on. Leave out when it was on all of them." },
	},
} as const;

interface Graded { readonly flip: PracticeCardFlip; readonly row: AnswerRow }
interface ActiveCard {
	readonly problemId: string;
	readonly payload: CardPayload;
	readonly grades: Graded[];
	/** The newest answer, while it waits for a grade. */
	answer: PracticeCardSubmission | null;
}
type Details = { pluginProblem?: { pluginId?: unknown; typeId?: unknown; problemId?: unknown; input?: { payload?: unknown } }; card?: unknown; cardFlip?: PracticeCardFlip; row?: AnswerRow };

/** The session's active card: the newest card the host posed and has not concluded. */
function activeCard(messages: ChatRecord["messages"], pluginId: string): ActiveCard | null {
	let card: ActiveCard | null = null;
	for (const m of messages) {
		if (m.role === "toolResult") {
			const details = m.details as Details | undefined;
			const pose = details?.pluginProblem;
			if (!m.isError && pose?.pluginId === pluginId && pose.typeId === CARD_TYPE && details?.card && typeof pose.problemId === "string") {
				card = { problemId: pose.problemId, payload: pose.input?.payload as CardPayload, grades: [], answer: null };
			} else if (card && !m.isError && m.toolName === GRADE_CARD && details?.cardFlip && details.row) {
				card.grades.push({ flip: details.cardFlip, row: details.row });
				card.answer = null;
			}
		} else if (m.role === "assistant" && m.content.some(block => block.type === "toolCall" && block.name === "conclude")) {
			card = null;
		} else if (card && m.role === "custom" && m.customType === "plugin-problem-submission") {
			const details = m.details as { problemId?: unknown; submission?: PracticeCardSubmission };
			if (details.problemId === card.problemId && details.submission) card.answer = details.submission;
		}
	}
	return card;
}

type Problems = { problems: string[] };
function readGrade(raw: unknown, attempt: Attempt, payload: CardPayload): Grade | Problems {
	const parsed = grade.safeParse(raw);
	if (!parsed.success) return { problems: parsed.error.issues.map(issue => `${issue.path.join(".") || "input"}: ${issue.message}`) };
	const g = parsed.data, problems: string[] = [];
	if (g.verdict === "right") {
		if (g.missClass || g.missedIdeas?.length || g.hints || g.misconception) problems.push("a right answer takes only the verdict and the line");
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

function answerRow(state: FlipState, g: Grade, card: ActiveCard, session: string, day: AnswerRow["day"]): AnswerRow {
	const fields = { id: rowId(session, card.problemId), session, card: card.payload.card, ideas: card.payload.ideas.map(idea => idea.id), topic: card.payload.topic, day };
	const hints = Math.min(3, Math.max(1, card.answer?.hints ?? 1)) as 1 | 2 | 3;
	const miss = { missClass: (g.missClass ?? null) as MissClass | null, missedIdeas: (g.missedIdeas ?? []) as IdeaId[] };
	if (state === "retry") return { ...fields, ...miss, result: "missed", hints: 1 };
	if (state === "wrong-again") return { ...fields, ...miss, result: "missed", hints };
	if (!card.grades.length) return { ...fields, result: "right", hints: 0 };
	const first = card.grades[0]!.row;
	return { ...fields, result: "hinted", hints, missClass: "missClass" in first ? first.missClass : null, missedIdeas: "missedIdeas" in first ? first.missedIdeas : [] };
}

const SAYS: Readonly<Record<FlipState, string>> = {
	right: "Graded right. The card shows your line and Next.",
	retry: "Graded: one more try. The learner sees your line and the first hint, can open the others, and answers again.",
	"wrong-again": "Graded: wrong again. The card shows your line, the bank's model answer and the misconception.",
};

export interface GradeHost {
	record: RecordStore;
	learning: Pick<PluginLearningData, "getSession">;
	pluginId: string;
	now?: () => Date;
}

type Result = { content: [{ type: "text"; text: string }]; details: { cardFlip: PracticeCardFlip; row: AnswerRow } | Problems; isError?: true };
const refuse = (problems: string[]): Result => ({ content: [{ type: "text", text: `Not graded:\n${problems.map(p => `- ${p}`).join("\n")}` }], details: { problems }, isError: true });

/** The Practitioner's grading tool: one call per answer, which writes the answer's row and flips the card. */
export function gradeCardTool(host: GradeHost, context: PluginToolContext) {
	const thisTurn: Graded[] = [];
	return {
		name: GRADE_CARD,
		label: "Grade",
		description: "Grade the learner's answer to the active card. Call it once per answer; it writes the answer to the Practice Record, flips the card and ends your turn.",
		parameters: gradeParameters,
		executionMode: "sequential" as const,
		async execute(_toolCallId: string, raw: unknown): Promise<Result> {
			const session = host.learning.getSession(context.chatId);
			const card = session && activeCard(session.messages, host.pluginId);
			if (!card) return refuse(["no card is active in this session"]);
			for (const graded of thisTurn) { card.grades.push(graded); card.answer = null; }
			if (card.grades.at(-1) && card.grades.at(-1)!.flip.state !== "retry") return refuse(["this card is already done; the learner moves on with Next"]);
			if (!card.answer) return refuse(["no answer is waiting for a grade; end your turn"]);
			const attempt: Attempt = card.grades.length ? 2 : 1;
			const g = readGrade(raw, attempt, card.payload);
			if ("problems" in g) return refuse(g.problems);
			const state = FLIPS[attempt][codeVerdict(card.payload, card.answer.answer) ?? g.verdict];
			const row = answerRow(state, g, card, context.chatId, localIsoDate(host.now?.() ?? new Date()));
			host.record.append({ answer: row });
			const flip: PracticeCardFlip = state === "right" ? { state, line: g.line }
				: state === "retry" ? { state, line: g.line, hints: g.hints! }
				: { state, line: g.line, misconception: g.misconception ?? null };
			thisTurn.push({ flip, row });
			return { content: [{ type: "text", text: SAYS[state] }], details: { cardFlip: flip, row } };
		},
	};
}
