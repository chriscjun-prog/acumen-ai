/** Practice as cards: a plugin's deck serves each card as a pose that code makes,
 * and the host shows one card at a time. See docs/plugin-problem-contract.md. */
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
}

const MAX_TAGS = 4, MAX_TAG = 80, MAX_LINE = 2_000, MAX_HINTS = 3;
const text = (value: unknown, max: number): value is string => typeof value === "string" && !!value.trim() && value.length <= max;
const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

/** A face the host can show, or null. */
export function readPracticeCardFace(value: unknown): PracticeCardFace | null {
	if (!value || typeof value !== "object") return null;
	const { tags, progress } = value as { tags?: unknown; progress?: unknown };
	if (!Array.isArray(tags) || tags.length > MAX_TAGS || !tags.every(tag => text(tag, MAX_TAG))) return null;
	if (progress === null) return { tags: [...tags], progress: null };
	const { done, total } = (progress ?? {}) as { done?: unknown; total?: unknown };
	if (!count(done) || !count(total) || done > total) return null;
	return { tags: [...tags], progress: { done, total } };
}

/** A flip the host can show, or null. */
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

/** A card submission the host sent, or null. */
export function readPracticeCardSubmission(value: unknown): PracticeCardSubmission | null {
	if (!value || typeof value !== "object") return null;
	const { answer, hints } = value as { answer?: unknown; hints?: unknown };
	return typeof answer === "string" && count(hints) && hints <= MAX_HINTS ? { answer, hints } : null;
}
