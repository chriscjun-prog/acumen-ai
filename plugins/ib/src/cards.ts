import type { ChatRecord, PluginLearningData, PluginProblemInput, PracticeCardSubmission, PracticeDeck, PracticeDeckCard } from "learnharness-plugin-api";
import type { Bank, BankItem, NumericAnswer, RubricPoint, WrongAnswer } from "./bank.ts";
import { NO_CURRICULUM, deckCards, nextCard, progress, taughtIdeas, type DeckInput, type DeckScope, type NextCard } from "./deck.ts";
import { localIsoDate, type CardId, type IdeaId, type IsoDate, type OwnCard, type RecordStore } from "./practice-record.ts";
import { TOPICS, levelLabel, type LevelId, type TopicId } from "./topics.ts";

/** The IB plugin's card problem type: every card is posed by code (BUILD-PLAN D2). */
export const CARD_TYPE = "card";

/** What a card carries for the tutor to grade against. The learner sees only the statement. */
export interface CardPayload {
	readonly card: CardId;
	readonly topic: TopicId;
	readonly level: LevelId;
	readonly ideas: readonly { readonly id: IdeaId; readonly name: string | null }[];
	readonly rubric: readonly RubricPoint[];
	readonly commonWrongAnswers: readonly WrongAnswer[];
	readonly numeric: readonly NumericAnswer[] | null;
	/** The answer depends on current market data or is personal: grade the reasoning only. */
	readonly staleRisk: boolean;
	readonly draftingNote: string | null;
}
export type CardInput = PluginProblemInput<CardPayload>;

const string = { type: "string" } as const;
const object = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties }) as const;
export const cardProblemType = {
	id: CARD_TYPE,
	label: "Card",
	contractVersion: 1,
	tool: { toolName: "pose_card", description: "Cards are posed by code; this tool is never offered." },
	problemSchema: object({
		card: string, topic: string, level: string,
		ideas: { type: "array", items: object({ id: string, name: { type: ["string", "null"] } }) },
		rubric: { type: "array", items: object({ point: string, required: { type: "boolean" } }) },
		commonWrongAnswers: { type: "array", items: object({ answer: string, why: string }) },
		numeric: { anyOf: [{ type: "null" }, { type: "array", items: object({ label: string, value: { type: "number" }, unit: string, tolerance: { type: "number" } }) }] },
		staleRisk: { type: "boolean" },
		draftingNote: { type: ["string", "null"] },
	}),
	submissionSchema: object({ answer: { type: "string", maxLength: 20_000 }, hints: { type: "integer", minimum: 0, maximum: 3 } }),
	validateSubmission: ({ submission }: { submission: unknown }) => ((submission as PracticeCardSubmission).answer.trim() ? undefined : ["Type or say an answer first."]),
};

const STALE_RISK = /\bSTALE RISK\b/;
const OWN_CARD_SOLUTION = "No model answer: this is the learner's own question. Solve it yourself before you grade it.";

function cardInput(served: NextCard, item: BankItem | undefined, own: OwnCard | undefined, ideaName: (id: IdeaId) => string | null): CardInput {
	const { card } = served;
	const fields = { card: card.id, topic: card.topic, level: card.level, ideas: card.ideas.map(id => ({ id, name: ideaName(id) })) };
	if (item) return {
		statement: item.question, mode: item.kind === "conceptual" ? "recall" : "composition", modelSolution: item.modelAnswer,
		payload: { ...fields, rubric: item.rubric, commonWrongAnswers: item.commonWrongAnswers, numeric: item.numeric, staleRisk: STALE_RISK.test(item.review.notes), draftingNote: item.review.notes.trim() || null },
	};
	return {
		statement: own?.question ?? "", mode: "recall", modelSolution: OWN_CARD_SOLUTION,
		payload: { ...fields, rubric: [], commonWrongAnswers: [], numeric: null, staleRisk: false, draftingNote: null },
	};
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Tue" for a day in the last six, otherwise "Nov 3" (DECISIONS, The card). */
export function dayName(day: IsoDate, today: IsoDate): string {
	const date = new Date(`${day}T00:00:00Z`);
	const ago = Math.round((Date.parse(`${today}T00:00:00Z`) - date.getTime()) / 86_400_000);
	return ago <= 6 ? WEEKDAYS[date.getUTCDay()]! : `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

/** The tag that says why a card is here. A card that is back always says why. */
export function cardTag({ card, reason }: NextCard, scope: DeckScope, today: IsoDate): string {
	if (reason.group === "due") return `${reason.cause.result === "hinted" ? "You used a hint on" : "You missed this on"} ${dayName(reason.cause.day, today)}`;
	if (reason.group === "skipped") return "You skipped this";
	if (card.own) return "Your question";
	if (scope.kind === "mixed") return "Mixed review";
	return `From the bank · ${TOPICS.topics.find(topic => topic.id === card.topic)!.label}`;
}

/** What reading a deck needs: the record, the graph and the Learn sessions. */
export interface DeckReader {
	record: RecordStore;
	learning: Pick<PluginLearningData, "graph" | "listSessions">;
	now?: () => Date;
}
export interface CardDeckHost extends DeckReader {
	learning: Pick<PluginLearningData, "getSession" | "graph" | "listSessions">;
}

/** A session's deck: its Topic's cards, or every Topic's in Free for all. */
export function sessionScope(session: Pick<ChatRecord, "topic">): DeckScope {
	return TOPICS.isTopicId(session.topic) ? { kind: "topic", topic: session.topic } : { kind: "mixed" };
}

/** Everything `nextCard` reads for one session, from the bank, the record and the Learn sessions. */
export function deckInput(host: DeckReader, bank: Bank, session: string, scope: DeckScope): DeckInput & { readonly ideaName: (id: IdeaId) => string | null } {
	const record = host.record.read();
	const propositions = host.learning.graph().propositions;
	const learnDays = new Map(host.learning.listSessions().filter(s => s.kind === "teach").map(s => [s.id, localIsoDate(new Date(s.updatedAt))]));
	let names: Map<string, string> | undefined;
	return {
		scope, session,
		cards: deckCards(bank.items, record.cards),
		answers: record.answers,
		curriculum: NO_CURRICULUM,
		levels: TOPICS.levels.map(level => level.id),
		taught: taughtIdeas(propositions, learnDays),
		today: localIsoDate(host.now?.() ?? new Date()),
		ideaName: id => (names ??= new Map(propositions.map(p => [p.id, p.name]))).get(id) ?? null,
	};
}

export const rowId = (session: string, problemId: string) => `${session}:${problemId}`;

/** The deck the host poses cards from: each card the deck scheduler picks, with its Level, its tag and the deck's progress. */
export function cardDeck(host: CardDeckHost, bank: Bank): PracticeDeck {
	const items = new Map(bank.items.map(item => [item.id, item]));
	return {
		typeId: CARD_TYPE,
		next({ chatId }): PracticeDeckCard | null {
			const session = host.learning.getSession(chatId);
			if (!session) return null;
			const scope = sessionScope(session);
			const input = deckInput(host, bank, chatId, scope);
			const served = nextCard(input);
			if (!served) return null;
			const own = served.card.own ? host.record.read().cards.find(card => card.id === served.card.id) : undefined;
			const counts = progress(input);
			return {
				// The payload is plain JSON: the problem schema checks it at the pose.
				input: cardInput(served, items.get(served.card.id), own, input.ideaName) as unknown as PluginProblemInput,
				face: { tags: [levelLabel(served.card.level), cardTag(served, scope, input.today)], progress: { done: counts.answered, total: counts.total } },
			};
		},
		skip({ chatId, problemId, input }) {
			const payload = input.payload as unknown as CardPayload, id = rowId(chatId, problemId);
			// A miss on the first try stands: skipping the retry records nothing new.
			if (host.record.read().answers.some(row => row.id === id)) return;
			const day = localIsoDate(host.now?.() ?? new Date());
			host.record.append({ answer: { id, session: chatId, card: payload.card, ideas: payload.ideas.map(idea => idea.id), topic: payload.topic, day, result: "skipped", hints: 0 } });
		},
	};
}

/** A Practice session whose problems are cards (the host's session marker). */
export const isCardSession = (session: Pick<ChatRecord, "messages">) => session.messages.some(m => m.role === "custom" && m.customType === "practice-cards");
