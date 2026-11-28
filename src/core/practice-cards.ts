import type { PluginProblemInput } from "./plugin-problems.ts";

/** What the card screen shows around a card's question. */
export interface PracticeCardFace {
	/** Short labels above the question, in order, such as "Easy" and "From the bank · Accounting". */
	readonly tags: readonly string[];
	/** Cards answered at least once in this deck, and how many it holds, such as 142 of 380. */
	readonly progress: { readonly done: number; readonly total: number } | null;
}

/** One card a deck serves: a pose of the deck's problem type, and its face. */
export interface PracticeDeckCard {
	readonly input: PluginProblemInput;
	readonly face: PracticeCardFace;
}

/** A card answer as the card screen submits it: the learner's text, and how many hints they had opened. */
export interface PracticeCardSubmission {
	readonly answer: string;
	readonly hints: number;
}

/**
 * How a graded card turns over. A practice tool that grades the active card
 * returns it as `details.cardFlip`. `right` and `wrong-again` end the card;
 * `retry` shows the line and the first hint, and the learner answers again.
 * The hints open one at a time on the learner's request.
 */
export type PracticeCardFlip =
	| { readonly state: "right"; readonly line: string }
	| { readonly state: "retry"; readonly line: string; readonly hints: readonly string[] }
	| { readonly state: "wrong-again"; readonly line: string; readonly misconception: string | null };

export interface PracticeDeckContext {
	readonly chatId: string;
}

/** The Learn session a round summary's Learn this opens: a Topic, with propositions attached. */
export interface PracticeLearnThis {
	readonly topic: string;
	readonly propositions: readonly string[];
}

/**
 * A session's round summary, as the card screen shows it: what this
 * session's answers improved, and what to revisit, each with Learn this.
 * Labels are what students see, such as "Accounting · Working capital".
 */
export interface PracticeRoundSummary {
	readonly improved: readonly string[];
	readonly revisit: readonly { readonly label: string; readonly learn: PracticeLearnThis }[];
}

/**
 * A plugin's deck of cards for Practice sessions. With a deck registered, a
 * new Practice session opens on the deck's first card and every card after
 * it comes from `next`, with no model call. The deck's problem type is posed
 * only by code: it is never offered to the model as a tool.
 */
export interface PracticeDeck {
	/** One of this plugin's registered problem types. It must take {@link PracticeCardSubmission} submissions. */
	readonly typeId: string;
	/** The session's next card, or null when its deck holds none. Synchronous: it runs inside the pose's admission. */
	next(context: PracticeDeckContext): PracticeDeckCard | null;
	/** Record that the learner skipped the session's active card, before the host moves on. Synchronous. */
	skip(context: PracticeDeckContext & { readonly problemId: string; readonly input: PluginProblemInput }): void;
	/** The learner pressed Done for now: write the session's round summary. The host has ended the session already. Synchronous. */
	end(context: PracticeDeckContext): void;
	/** The round summary last written for the session, or null when none is. Synchronous. */
	summary(context: PracticeDeckContext): PracticeRoundSummary | null;
}

const MAX_TAGS = 4, MAX_TAG = 80, MAX_LINE = 2_000, MAX_HINTS = 3;
const text = (value: unknown, max: number): value is string => typeof value === "string" && !!value.trim() && value.length <= max;
const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

export function readPracticeCardFace(value: unknown): PracticeCardFace | null {
	if (!value || typeof value !== "object") return null;
	const { tags, progress } = value as { tags?: unknown; progress?: unknown };
	if (!Array.isArray(tags) || tags.length > MAX_TAGS || !tags.every(tag => text(tag, MAX_TAG))) return null;
	if (progress === null) return { tags: [...tags], progress: null };
	const { done, total } = (progress ?? {}) as { done?: unknown; total?: unknown };
	if (!count(done) || !count(total) || done > total) return null;
	return { tags: [...tags], progress: { done, total } };
}

export function readPracticeCardFlip(value: unknown): PracticeCardFlip | null {
	if (!value || typeof value !== "object") return null;
	const flip = value as { state?: unknown; line?: unknown; hints?: unknown; misconception?: unknown };
	if (!text(flip.line, MAX_LINE)) return null;
	switch (flip.state) {
		case "right": return { state: "right", line: flip.line };
		case "retry":
			if (!Array.isArray(flip.hints) || !flip.hints.length || flip.hints.length > MAX_HINTS || !flip.hints.every(hint => text(hint, MAX_LINE))) return null;
			return { state: "retry", line: flip.line, hints: [...flip.hints] };
		case "wrong-again":
			if (flip.misconception !== null && !text(flip.misconception, MAX_LINE)) return null;
			return { state: "wrong-again", line: flip.line, misconception: flip.misconception };
		default: return null;
	}
}

const MAX_SUMMARY_ITEMS = 50, MAX_PROPOSITIONS = 50;
export function readPracticeRoundSummary(value: unknown): PracticeRoundSummary | null {
	if (!value || typeof value !== "object") return null;
	const { improved, revisit } = value as { improved?: unknown; revisit?: unknown };
	if (!Array.isArray(improved) || improved.length > MAX_SUMMARY_ITEMS || !improved.every(label => text(label, MAX_TAG))) return null;
	if (!Array.isArray(revisit) || revisit.length > MAX_SUMMARY_ITEMS) return null;
	const items: PracticeRoundSummary["revisit"][number][] = [];
	for (const item of revisit as unknown[]) {
		const { label, learn } = (item ?? {}) as { label?: unknown; learn?: { topic?: unknown; propositions?: unknown } };
		const propositions = learn?.propositions;
		if (!text(label, MAX_TAG) || !text(learn?.topic, MAX_TAG) || !Array.isArray(propositions) || propositions.length > MAX_PROPOSITIONS || !propositions.every(id => text(id, MAX_TAG))) return null;
		items.push({ label, learn: { topic: learn.topic, propositions: [...propositions] } });
	}
	return { improved: [...improved], revisit: items };
}

export function readPracticeCardSubmission(value: unknown): PracticeCardSubmission | null {
	if (!value || typeof value !== "object") return null;
	const { answer, hints } = value as { answer?: unknown; hints?: unknown };
	return typeof answer === "string" && count(hints) && hints <= MAX_HINTS ? { answer, hints } : null;
}
