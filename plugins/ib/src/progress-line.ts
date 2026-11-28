import type { BankItem } from "./bank.ts";
import { deckCards, progressBy, type DeckCurriculum, type Progress } from "./deck.ts";
import type { PracticeRecord } from "./practice-record.ts";
import { TOPICS } from "./topics.ts";

/** "142 / 380 cards · 12 to revisit", or "0 / 380 cards" with nothing to revisit (DECISIONS, Progress line). */
const progressLine = ({ answered, total, revisit }: Progress) => `${answered} / ${total} cards${revisit ? ` · ${revisit} to revisit` : ""}`;

interface LineContent {
	readonly bank: { readonly items: readonly Pick<BankItem, "id" | "topic" | "level" | "ideas">[] };
	readonly curriculum: DeckCurriculum;
}

/** The line under each Topic card asked for. A Topic with no cards gets none. */
export function progressLines(record: Pick<PracticeRecord, "answers" | "cards">, { bank, curriculum }: LineContent, topicIds: readonly string[]): Record<string, string> {
	const progressIn = progressBy({ cards: deckCards(bank.items, record.cards), answers: record.answers, curriculum });
	const lines: Record<string, string> = {};
	for (const topic of topicIds.filter(TOPICS.isTopicId)) {
		const counts = progressIn({ kind: "topic", topic });
		if (counts.total) lines[topic] = progressLine(counts);
	}
	return lines;
}
