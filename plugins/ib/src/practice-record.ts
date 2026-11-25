import type { TopicId } from "./topics.ts";

/** The unit the Practice Record tracks: a Knowledge Graph proposition when one matches, otherwise a short written label. */
export type IdeaId =
	| { readonly kind: "proposition"; readonly id: string }
	| { readonly kind: "label"; readonly text: string };

export type PracticeOutcome = "solid" | "missed" | "careless";

/** An ISO 8601 calendar date, `YYYY-MM-DD`. */
export type IsoDate = string & { readonly __brand: "IsoDate" };

/** How one Idea went in one Practice session. The Recap tool is its only writer (ADR 0001). */
export interface PracticeRecordEntry {
	readonly idea: IdeaId;
	readonly topic: TopicId;
	readonly outcome: PracticeOutcome;
	readonly at: IsoDate;
	/** When the Idea comes back in Practice; null once it is retired. */
	readonly nextReturn: IsoDate | null;
}
