import type { BankItem } from "./bank.ts";
import type { Idea, Subtopic, SubtopicId } from "./curriculum.ts";
import { addDays, type AnswerRow, type CardId, type IdeaId, type IsoDate, type OwnCard } from "./practice-record.ts";
import type { LevelId, TopicId } from "./topics.ts";

/** What the deck reads from the parsed Curriculum Graph. */
export interface DeckCurriculum {
	/** In display order. */
	readonly subtopics: readonly Pick<Subtopic, "id">[];
	readonly ideas: readonly Pick<Idea, "id" | "subtopic">[];
}

export interface DeckCard {
	readonly id: CardId;
	readonly topic: TopicId;
	readonly level: LevelId;
	readonly ideas: readonly IdeaId[];
	/** A question the student pasted, not a bank question. */
	readonly own: boolean;
}

export type DeckScope =
	| { readonly kind: "topic"; readonly topic: TopicId }
	| { readonly kind: "level"; readonly topic: TopicId; readonly level: LevelId }
	| { readonly kind: "subtopics"; readonly subtopics: readonly SubtopicId[] }
	| { readonly kind: "mixed" };

/** Why an Idea is coming back: its last miss, or its last right answer that needed hints. */
export interface ReturnCause {
	readonly result: "missed" | "hinted";
	readonly day: IsoDate;
	readonly card: CardId | null;
}

interface Tally {
	/** Right answers with no hints. */
	readonly clean: number;
	/** Misses, and right answers that needed hints. */
	readonly misses: number;
	/** Days with at least one right answer with no hints. */
	readonly cleanDays: number;
	/** The last day a card on it was answered. */
	readonly lastDay: IsoDate;
}

/** An Idea comes back from the day after a miss or a hinted answer until it is right with no hints on two later days (DECISIONS, When cards come back). */
export type IdeaState =
	| { readonly kind: "unseen" }
	| (Tally & { readonly kind: "returning"; readonly dueFrom: IsoDate; readonly cause: ReturnCause })
	| (Tally & { readonly kind: "clear" });
export type IdeaStates = ReadonlyMap<IdeaId, Exclude<IdeaState, { kind: "unseen" }>>;

const UNSEEN: IdeaState = { kind: "unseen" };
export const stateOf = (states: IdeaStates, idea: IdeaId): IdeaState => states.get(idea) ?? UNSEEN;

type MissRow = Extract<AnswerRow, { result: "missed" | "hinted" }>;
const NONE: readonly IdeaId[] = [];

function missedOn(row: AnswerRow): readonly IdeaId[] {
	if (row.result !== "missed" && row.result !== "hinted") return NONE;
	return row.missedIdeas.length ? row.missedIdeas : row.ideas;
}

interface Track {
	cause: MissRow | null;
	run: number;
	runDay: IsoDate | null;
	clean: number;
	misses: number;
	cleanDays: number;
	lastCleanDay: IsoDate | null;
	lastDay: IsoDate;
}

/** Each answered Idea's state, from rows in the order they were written. Skips change nothing. */
export function ideaStates(answers: readonly AnswerRow[]): IdeaStates {
	const tracks = new Map<IdeaId, Track>();
	for (const row of answers) {
		if (row.result === "skipped") continue;
		const cause = row.result === "missed" || row.result === "hinted" ? row : null;
		const missed = missedOn(row);
		for (const idea of row.ideas) {
			let track = tracks.get(idea);
			if (!track) tracks.set(idea, track = { cause: null, run: 0, runDay: null, clean: 0, misses: 0, cleanDays: 0, lastCleanDay: null, lastDay: row.day });
			track.lastDay = row.day;
			if (cause && missed.includes(idea)) {
				track.misses++;
				track.cause = cause;
				track.run = 0;
				track.runDay = null;
			} else if (row.result === "right") {
				track.clean++;
				if (track.lastCleanDay !== row.day) { track.cleanDays++; track.lastCleanDay = row.day; }
				if (track.cause && row.day > track.cause.day && row.day !== track.runDay) {
					track.runDay = row.day;
					if (++track.run === 2) track.cause = null;
				}
			}
		}
	}
	const states = new Map<IdeaId, Exclude<IdeaState, { kind: "unseen" }>>();
	for (const [idea, t] of tracks) {
		const tally = { clean: t.clean, misses: t.misses, cleanDays: t.cleanDays, lastDay: t.lastDay };
		if (!t.cause) { states.set(idea, { ...tally, kind: "clear" }); continue; }
		const cause = { result: t.cause.result, day: t.cause.day, card: t.cause.card };
		states.set(idea, { ...tally, kind: "returning", cause, dueFrom: addDays(t.runDay ?? cause.day, 1) });
	}
	return states;
}

export interface DeckInput {
	readonly scope: DeckScope;
	/** Bank and own cards, in deck order. */
	readonly cards: readonly DeckCard[];
	readonly answers: readonly AnswerRow[];
	readonly curriculum: DeckCurriculum;
	/** The Levels, easiest first. */
	readonly levels: readonly LevelId[];
	/** Each Idea a Learn session taught, with the last day one did. */
	readonly taught: ReadonlyMap<IdeaId, IsoDate>;
	readonly session: string;
	readonly today: IsoDate;
}

export type CardReason =
	| { readonly group: "due"; readonly idea: IdeaId; readonly cause: ReturnCause }
	| { readonly group: "skipped"; readonly day: IsoDate }
	| { readonly group: "taught"; readonly idea: IdeaId }
	| { readonly group: "weakest"; readonly idea: IdeaId }
	| { readonly group: "unseen" }
	| { readonly group: "review" };

export interface NextCard {
	readonly card: DeckCard;
	readonly reason: CardReason;
}

function inScope(scope: DeckScope, curriculum: DeckCurriculum): (card: DeckCard) => boolean {
	switch (scope.kind) {
		case "topic": return card => card.topic === scope.topic;
		case "level": return card => card.topic === scope.topic && card.level === scope.level;
		case "mixed": return () => true;
		case "subtopics": {
			const wanted = new Set(scope.subtopics);
			const ideas = new Set(curriculum.ideas.filter(i => wanted.has(i.subtopic)).map(i => i.id));
			return card => card.ideas.some(idea => ideas.has(idea));
		}
	}
}

function sessionLevel(rows: readonly AnswerRow[], top: number): number {
	let level = 0, streak = 0;
	for (const row of rows) {
		if (row.result === "right") {
			if (++streak === 2) { level = Math.min(level + 1, top); streak = 0; }
		} else if (row.result === "missed") {
			level = Math.max(level - 1, 0);
			streak = 0;
		} else if (row.result === "hinted") streak = 0;
	}
	return level;
}

interface CardFacts {
	last: AnswerRow;
	lastAnswered: IsoDate | null;
	inSession: AnswerRow | null;
}

function cardFacts(answers: readonly AnswerRow[], session: string): { facts: Map<CardId, CardFacts>; sessionRows: AnswerRow[] } {
	const facts = new Map<CardId, CardFacts>(), sessionRows: AnswerRow[] = [];
	for (const row of answers) {
		const here = row.session === session;
		if (here) sessionRows.push(row);
		if (!row.card) continue;
		let fact = facts.get(row.card);
		if (!fact) facts.set(row.card, fact = { last: row, lastAnswered: null, inSession: null });
		fact.last = row;
		if (row.result !== "skipped") fact.lastAnswered = row.day;
		if (here) fact.inSession = row;
	}
	return { facts, sessionRows };
}

const dayKey = (day: IsoDate) => Number(day.slice(0, 4) + day.slice(5, 7) + day.slice(8, 10));
/** `weakness`, clean answers less misses, ranks a due or weakest Idea ahead of the Level in Mixed review. */
interface Picked { readonly reason: CardReason; readonly rank: readonly number[]; readonly weakness?: number }
type Group = (card: DeckCard) => Picked | null;
const UNSEEN_PICK: Picked = { reason: { group: "unseen" }, rank: [] };

function compare(a: readonly number[], b: readonly number[]): number {
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
	return 0;
}

function bestIdea<P extends Picked>(card: DeckCard, picks: ReadonlyMap<IdeaId, P>, passOver?: (pick: P) => boolean): P | null {
	let found: P | null = null;
	for (const idea of card.ideas) {
		const pick = picks.get(idea);
		if (pick && !passOver?.(pick) && (!found || compare(pick.rank, found.rank) < 0)) found = pick;
	}
	return found;
}

/**
 * The card that helps most now, or null when the scope holds no cards but
 * ones skipped this session, which wait for the next session. The
 * groups go in order: Ideas due back, cards skipped in an earlier session,
 * Ideas taught in Learn since they were last practiced, the weakest Ideas,
 * unseen cards, then any card. Within a group, cards nearest the session's
 * Level come first, easier before harder. A card never shares an Idea with
 * the one before it, and an answered card never comes twice in a session,
 * unless nothing else is left. In Mixed review, the due and weakest groups
 * serve the weakest Idea first, at any Level. Otherwise Mixed review follows
 * the Level step like any deck, and the Topic the session has served least
 * is only the last tiebreak.
 */
export function nextCard(input: DeckInput): NextCard | null {
	const cards = input.cards.filter(inScope(input.scope, input.curriculum));
	if (!cards.length) return null;
	const { today, session } = input;
	const states = ideaStates(input.answers);
	const { facts, sessionRows } = cardFacts(input.answers, session);
	const mixed = input.scope.kind === "mixed";
	const servedIn = new Map<TopicId, number>();
	if (mixed) for (const row of sessionRows) servedIn.set(row.topic, (servedIn.get(row.topic) ?? 0) + 1);
	const rankOf = (card: DeckCard, pick: Picked) => mixed ? [...pick.rank, servedIn.get(card.topic) ?? 0] : pick.rank;
	const previous = sessionRows.at(-1);
	const levelIndex = new Map(input.levels.map((level, index) => [level, index]));
	const level = sessionLevel(sessionRows, Math.max(input.levels.length - 1, 0));
	const sameIdea = (card: DeckCard) => previous !== undefined && card.ideas.some(idea => previous.ideas.includes(idea));
	const fresh = cards.filter(card => !facts.get(card.id)?.inSession && !sameIdea(card));

	const due = new Map<IdeaId, Picked & { readonly cause: ReturnCause; otherBankQuestions: number; missedCardHere: boolean }>();
	for (const card of fresh) for (const idea of card.ideas) {
		const state = states.get(idea);
		if (state?.kind !== "returning" || state.dueFrom > today) continue;
		let pick = due.get(idea);
		if (!pick) due.set(idea, pick = { reason: { group: "due", idea, cause: state.cause }, rank: [...(mixed ? [state.clean - state.misses] : []), dayKey(state.dueFrom), dayKey(state.cause.day)], weakness: state.clean - state.misses, cause: state.cause, otherBankQuestions: 0, missedCardHere: false });
		if (card.id === state.cause.card) pick.missedCardHere = true;
		else if (!card.own) pick.otherBankQuestions++;
	}
	const taught = new Map<IdeaId, Picked>();
	for (const [idea, day] of input.taught) {
		const state = states.get(idea);
		if (!state || state.lastDay < day) taught.set(idea, { reason: { group: "taught", idea }, rank: [-dayKey(day)] });
	}
	const weakest = new Map<IdeaId, Picked>();
	for (const [idea, state] of states) {
		if (state.kind === "clear" && state.misses > state.clean && state.lastDay < today) weakest.set(idea, { reason: { group: "weakest", idea }, rank: [state.clean - state.misses, dayKey(state.lastDay)], weakness: state.clean - state.misses });
	}

	const notTheReturnFor = (card: DeckCard, pick: { cause: ReturnCause; otherBankQuestions: number; missedCardHere: boolean }) =>
		pick.otherBankQuestions > 0 ? card.own || card.id === pick.cause.card : pick.missedCardHere && card.id !== pick.cause.card;
	const groups: readonly Group[] = [
		card => bestIdea(card, due, pick => notTheReturnFor(card, pick)),
		card => {
			const last = facts.get(card.id)?.last;
			return last?.result === "skipped" && last.session !== session ? { reason: { group: "skipped", day: last.day }, rank: [dayKey(last.day)] } : null;
		},
		card => bestIdea(card, taught),
		card => bestIdea(card, weakest),
		card => (facts.has(card.id) ? null : UNSEEN_PICK),
		card => {
			let weakness = 0;
			for (const idea of card.ideas) { const state = states.get(idea); if (state) weakness = Math.max(weakness, state.misses - state.clean); }
			const lastAnswered = facts.get(card.id)?.lastAnswered;
			return { reason: { group: "review" }, rank: [-weakness, lastAnswered ? dayKey(lastAnswered) : 0] };
		},
	];
	const choose = (eligible: readonly DeckCard[]): NextCard | null => {
		for (const group of groups) {
			let chosen: DeckCard | null = null, reason: CardReason | null = null, rank: readonly number[] = [], weak = 0, distance = 0, at = 0;
			for (const card of eligible) {
				const candidate = group(card);
				if (!candidate) continue;
				const r = rankOf(card, candidate), w = mixed ? candidate.weakness ?? 0 : 0, a = levelIndex.get(card.level) ?? 0, d = Math.abs(a - level);
				if (!reason || w < weak || (w === weak && (d < distance || (d === distance && (a < at || (a === at && compare(r, rank) < 0)))))) {
					chosen = card; reason = candidate.reason; rank = r; weak = w; distance = d; at = a;
				}
			}
			if (chosen && reason) return { card: chosen, reason };
		}
		return null;
	};
	const notSkippedHere = (card: DeckCard) => facts.get(card.id)?.inSession?.result !== "skipped";
	const notPrevious = (card: DeckCard) => card.id !== previous?.card;
	const repeatsAllowed = (card: DeckCard) => notSkippedHere(card) && notPrevious(card) && !sameIdea(card);
	const interleavingDropped = (card: DeckCard) => notSkippedHere(card) && notPrevious(card);
	const fallbacks = [repeatsAllowed, interleavingDropped, notSkippedHere];
	return choose(fresh) ?? fallbacks.reduce<NextCard | null>((found, eligible) => found ?? choose(cards.filter(eligible)), null);
}

export interface Progress {
	/** Cards answered at least once. Skips don't count. */
	readonly answered: number;
	readonly total: number;
	/** Returning Ideas on the scope's cards. */
	readonly revisit: number;
}

export function progressBy(input: Pick<DeckInput, "cards" | "answers" | "curriculum">): (scope: DeckScope) => Progress {
	const answered = new Set(input.answers.flatMap(row => (row.result !== "skipped" && row.card ? [row.card] : [])));
	const states = ideaStates(input.answers);
	return scope => {
		const cards = input.cards.filter(inScope(scope, input.curriculum));
		const revisit = new Set(cards.flatMap(card => card.ideas.filter(idea => states.get(idea)?.kind === "returning")));
		return { answered: cards.filter(card => answered.has(card.id)).length, total: cards.length, revisit: revisit.size };
	};
}

export const progress = (input: Pick<DeckInput, "scope" | "cards" | "answers" | "curriculum">): Progress => progressBy(input)(input.scope);

/** How well the student holds a Subtopic. A Subtopic with nothing taught and nothing answered has none and shows gray. */
export type SubtopicLabel = "taught" | "shaky" | "holding" | "solid";

export function subtopicLabels(curriculum: DeckCurriculum, answers: readonly AnswerRow[], taught: ReadonlyMap<IdeaId, IsoDate>): ReadonlyMap<SubtopicId, SubtopicLabel> {
	const states = ideaStates(answers);
	const labels = new Map<SubtopicId, SubtopicLabel>();
	for (const { id } of curriculum.subtopics) {
		const held = curriculum.ideas.filter(idea => idea.subtopic === id).map(idea => idea.id);
		const seen = held.map(idea => stateOf(states, idea));
		if (seen.some(s => s.kind === "returning")) labels.set(id, "shaky");
		else if (seen.some(s => s.kind !== "unseen")) labels.set(id, seen.every(s => s.kind === "clear" && s.cleanDays >= 2) ? "solid" : "holding");
		else if (held.some(idea => taught.has(idea))) labels.set(id, "taught");
	}
	return labels;
}

export interface Revisit {
	readonly subtopic: SubtopicId;
	readonly ideas: readonly [IdeaId, ...IdeaId[]];
}

/**
 * The round summary's lists, from one session's answers, in curriculum order.
 * Improved: a card on the Subtopic was right with no hints and none missed
 * or needed a hint. To revisit: an Idea the session answered on it is still
 * coming back, listed with every such Idea. A Subtopic that improved is not
 * also listed to revisit.
 */
export function roundSummary(session: string, answers: readonly AnswerRow[], curriculum: DeckCurriculum): { improved: SubtopicId[]; revisit: Revisit[] } {
	const through = answers.slice(0, answers.findLastIndex(row => row.session === session) + 1);
	const states = ideaStates(through);
	const subtopicOf = new Map(curriculum.ideas.map(idea => [idea.id, idea.subtopic]));
	const clean = new Set<SubtopicId>(), missed = new Set<SubtopicId>(), returning = new Set<IdeaId>();
	for (const row of through) {
		if (row.session !== session || row.result === "skipped") continue;
		const missedIdeas = missedOn(row);
		for (const idea of row.ideas) {
			const subtopic = subtopicOf.get(idea);
			if (!subtopic) continue;
			if (missedIdeas.includes(idea)) missed.add(subtopic);
			else if (row.result === "right") clean.add(subtopic);
			if (states.get(idea)?.kind === "returning") returning.add(idea);
		}
	}
	const order = curriculum.subtopics.map(subtopic => subtopic.id);
	const improved = order.filter(id => clean.has(id) && !missed.has(id));
	const revisit = order.flatMap((subtopic): Revisit[] => {
		const [first, ...rest] = curriculum.ideas.filter(idea => idea.subtopic === subtopic && returning.has(idea.id)).map(idea => idea.id);
		return first && !improved.includes(subtopic) ? [{ subtopic, ideas: [first, ...rest] }] : [];
	});
	return { improved, revisit };
}

/** Ideas Learn taught: propositions whose provenance names a Learn session, each with the last day a Learn session taught it. */
export function taughtIdeas(
	propositions: readonly { readonly id: string; readonly provenance: readonly { readonly chatId: string }[] }[],
	learnDays: ReadonlyMap<string, IsoDate>,
): Map<IdeaId, IsoDate> {
	const taught = new Map<IdeaId, IsoDate>();
	for (const { id, provenance } of propositions) for (const { chatId } of provenance) {
		const day = learnDays.get(chatId);
		const known = taught.get(id as IdeaId);
		if (day && (!known || day > known)) taught.set(id as IdeaId, day);
	}
	return taught;
}

export function deckCards(bank: readonly Pick<BankItem, "id" | "topic" | "level" | "ideas">[], own: readonly OwnCard[]): DeckCard[] {
	return [
		...bank.map(item => ({ id: item.id as CardId, topic: item.topic, level: item.level, ideas: item.ideas as readonly IdeaId[], own: false })),
		...own.map(card => ({ id: card.id, topic: card.topic, level: card.level, ideas: card.ideas, own: true })),
	];
}
