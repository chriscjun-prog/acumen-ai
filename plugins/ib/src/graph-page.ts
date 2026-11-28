import type { DeckContent, DeckReader } from "./cards.ts";
import type { Idea, Subtopic, SubtopicId } from "./curriculum.ts";
import { deckCards, subtopicLabels, type DeckCard, type SubtopicLabel } from "./deck.ts";
import { localIsoDate, type AnswerRow, type IdeaId, type IsoDate } from "./practice-record.ts";
import { TOPICS, type TopicId } from "./topics.ts";

/** One Subtopic as the graph page draws it. */
export interface GraphSubtopic {
	readonly id: SubtopicId;
	/** What students see after the Topic, such as "Working capital". */
	readonly label: string;
	/** Null draws it gray: nothing on it taught and no card on it answered. */
	readonly state: SubtopicLabel | null;
	/** Its answered cards, such as "3 right, 1 missed · 2 days ago". Null before the first. */
	readonly history: string | null;
	/** Cards in the student's deck that carry one of its Ideas. */
	readonly cards: number;
	/** The proposition IDs Learn this attaches. Never shown. */
	readonly ideas: readonly IdeaId[];
}

export interface GraphTopic {
	readonly id: TopicId;
	readonly label: string;
	/** In curriculum order. */
	readonly subtopics: readonly GraphSubtopic[];
}

/** The whole curriculum by Subtopic, grouped by Topic in home-page order, with what the student has shown on each. */
export interface GraphPage {
	readonly topics: readonly GraphTopic[];
	/** One per pair: an Idea in `from` is a prerequisite of an Idea in `to`. */
	readonly edges: readonly { readonly from: SubtopicId; readonly to: SubtopicId }[];
}

export interface GraphPageInput {
	readonly curriculum: { readonly subtopics: readonly Subtopic[]; readonly ideas: readonly Pick<Idea, "id" | "subtopic" | "prereqs">[] };
	readonly cards: readonly Pick<DeckCard, "ideas">[];
	readonly answers: readonly AnswerRow[];
	/** Each Idea a Learn session taught, with the last day one did. */
	readonly taught: ReadonlyMap<IdeaId, IsoDate>;
	readonly today: IsoDate;
}

interface Tally { right: number; hinted: number; missed: number; last: IsoDate }

const DAY = 86_400_000;
function ago(day: IsoDate, today: IsoDate): string {
	const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / DAY);
	return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}

export function historyLine({ right, hinted, missed, last }: Tally, today: IsoDate): string {
	const withHints = hinted ? `${hinted} with ${hinted === 1 ? "a hint" : "hints"}, ` : "";
	return `${right} right, ${withHints}${missed} missed · ${ago(last, today)}`;
}

export function graphPage({ curriculum, cards, answers, taught, today }: GraphPageInput): GraphPage {
	const subtopicOf = new Map<IdeaId, SubtopicId>(curriculum.ideas.map(idea => [idea.id, idea.subtopic]));
	const subtopicsOf = (ideas: readonly IdeaId[]) => new Set(ideas.flatMap(idea => subtopicOf.get(idea) ?? []));
	const labels = subtopicLabels(curriculum, answers, taught);

	const tallies = new Map<SubtopicId, Tally>();
	for (const row of answers) {
		if (row.result === "skipped") continue;
		for (const subtopic of subtopicsOf(row.ideas)) {
			let tally = tallies.get(subtopic);
			if (!tally) tallies.set(subtopic, tally = { right: 0, hinted: 0, missed: 0, last: row.day });
			tally[row.result]++;
			if (row.day > tally.last) tally.last = row.day;
		}
	}
	const cardCounts = new Map<SubtopicId, number>();
	for (const card of cards) for (const subtopic of subtopicsOf(card.ideas)) cardCounts.set(subtopic, (cardCounts.get(subtopic) ?? 0) + 1);
	const ideasIn = new Map<SubtopicId, IdeaId[]>();
	for (const idea of curriculum.ideas) {
		const held = ideasIn.get(idea.subtopic);
		if (held) held.push(idea.id); else ideasIn.set(idea.subtopic, [idea.id]);
	}

	const edges = new Map<string, { from: SubtopicId; to: SubtopicId }>();
	for (const idea of curriculum.ideas) for (const prereq of idea.prereqs) {
		const from = subtopicOf.get(prereq);
		if (from && from !== idea.subtopic) edges.set(`${from} ${idea.subtopic}`, { from, to: idea.subtopic });
	}

	const topics = TOPICS.topics.flatMap(topic => {
		const subtopics = curriculum.subtopics.filter(subtopic => subtopic.topic === topic.id).map(subtopic => {
			const tally = tallies.get(subtopic.id);
			return {
				id: subtopic.id,
				label: subtopic.label,
				state: labels.get(subtopic.id) ?? null,
				history: tally ? historyLine(tally, today) : null,
				cards: cardCounts.get(subtopic.id) ?? 0,
				ideas: ideasIn.get(subtopic.id) ?? [],
			};
		});
		return subtopics.length ? [{ id: topic.id, label: topic.label, subtopics }] : [];
	});
	return { topics, edges: [...edges.values()] };
}

/** The `graph-page` call: the page's data from the curriculum, the student's deck and Practice Record, and what Learn taught. */
export function readGraphPage(host: DeckReader, { curriculum, bank }: DeckContent): GraphPage {
	const record = host.record.read();
	return graphPage({ curriculum, cards: deckCards(bank.items, record.cards), answers: record.answers, taught: host.taught(), today: localIsoDate(host.now?.() ?? new Date()) });
}
