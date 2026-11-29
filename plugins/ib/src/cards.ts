import type { ChatRecord, PluginLearningData, PluginProblemInput, PracticeCardLearn, PracticeCardSubmission, PracticeDeck, PracticeDeckCard } from "learnharness-plugin-api";
import type { Bank, BankItem, NumericAnswer, RubricPoint, WrongAnswer } from "./bank.ts";
import type { Curriculum, SubtopicId } from "./curriculum.ts";
import { GRAPH_VIEW } from "./graph-view.ts";
import { deckCards, nextCard, progress, taughtIdeas, type DeckCard, type DeckInput, type DeckScope, type NextCard } from "./deck.ts";
import { questionMatcher } from "./matcher.ts";
import { localIsoDate, ownCardId, type CardId, type IdeaId, type IsoDate, type OwnCard, type RecordStore } from "./practice-record.ts";
import { roundSummaryView, writeRoundSummary } from "./round-summary.ts";
import { TOPICS, type LevelId, type TopicId } from "./topics.ts";

export const CARD_TYPE = "card";

export interface CardPayload {
	readonly card: CardId;
	readonly topic: TopicId;
	readonly level: LevelId;
	readonly ideas: readonly { readonly id: IdeaId; readonly name: string | null }[];
	readonly rubric: readonly RubricPoint[];
	readonly commonWrongAnswers: readonly WrongAnswer[];
	readonly numeric: readonly NumericAnswer[] | null;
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

const topicLabel = (topic: TopicId) => TOPICS.topics.find(t => t.id === topic)!.label;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function dayName(day: IsoDate, today: IsoDate): string {
	const date = new Date(`${day}T00:00:00Z`);
	const ago = Math.round((Date.parse(`${today}T00:00:00Z`) - date.getTime()) / 86_400_000);
	return ago <= 6 ? WEEKDAYS[date.getUTCDay()]! : `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

export function cardTag({ card, reason }: NextCard, scope: DeckScope, today: IsoDate): string {
	if (reason.group === "due") return `${reason.cause.result === "hinted" ? "You used a hint on" : "You missed this on"} ${dayName(reason.cause.day, today)}`;
	if (reason.group === "skipped") return "You skipped this";
	if (card.own) return "Your question";
	if (scope.kind === "mixed") return "Mixed review";
	return `From the bank · ${topicLabel(card.topic)}`;
}

export interface DeckReader {
	record: RecordStore;
	/** Each Idea a Learn session taught, with the last day one did. */
	taught(): ReadonlyMap<IdeaId, IsoDate>;
	now?: () => Date;
}
export interface CardDeckHost extends DeckReader {
	learning: Pick<PluginLearningData, "getSession">;
}

type Learning = Pick<PluginLearningData, "graph" | "listSessions" | "getSession">;
type DeckEvent = { readonly type: string; readonly chatId?: string };
const GRAPH_EVENTS = new Set(["activity-changed", "sources-changed", "chats-changed"]);

/**
 * The Ideas Learn taught, read again only after an event that can change
 * them. Reading them parses every session that taught one, which takes
 * seconds at a year of sessions, so Next must not. A Practice turn or card
 * move changes nothing they read.
 */
export function taughtCache(learning: Learning) {
	let taught: ReadonlyMap<IdeaId, IsoDate> | null = null;
	return {
		read(): ReadonlyMap<IdeaId, IsoDate> {
			if (taught) return taught;
			const learnDays = new Map(learning.listSessions().filter(s => s.kind === "teach").map(s => [s.id, localIsoDate(new Date(s.updatedAt))]));
			return taught = taughtIdeas(learning.graph().propositions, learnDays);
		},
		observe(event: DeckEvent): void {
			if (!taught) return;
			if (event.type === "turn-settled" || event.type === "record-changed") {
				if (event.chatId && learning.getSession(event.chatId)?.kind === "practice") return;
			} else if (!GRAPH_EVENTS.has(event.type)) return;
			taught = null;
		},
	};
}

export function sessionScope({ topic, level, subtopics }: Pick<ChatRecord, "topic" | "level" | "subtopics">): DeckScope {
	if (subtopics?.length) return { kind: "subtopics", subtopics: subtopics as SubtopicId[] };
	if (!TOPICS.isTopicId(topic)) return { kind: "mixed" };
	return TOPICS.isLevelId(level) ? { kind: "level", topic, level } : { kind: "topic", topic };
}

export interface DeckContent { readonly curriculum: Curriculum; readonly bank: Bank }

export function deckInput(host: DeckReader, { curriculum, bank }: DeckContent, session: string, scope: DeckScope): DeckInput {
	const record = host.record.read();
	return {
		scope, session, curriculum,
		cards: deckCards(bank.items, record.cards),
		answers: record.answers,
		levels: TOPICS.levels.map(level => level.id),
		taught: host.taught(),
		today: localIsoDate(host.now?.() ?? new Date()),
	};
}

export const rowId = (session: string, problemId: string) => `${session}:${problemId}`;

const LIST = new Intl.ListFormat("en", { type: "conjunction" });

export function learnOnCard(card: Pick<DeckCard, "topic" | "ideas">, curriculum: Pick<Curriculum, "ideas" | "subtopics">): PracticeCardLearn | undefined {
	const ideas = new Map(curriculum.ideas.map(idea => [idea.id as string, idea]));
	const propositions = card.ideas.filter(id => ideas.has(id));
	if (!propositions.length) return undefined;
	const subtopics = new Map(curriculum.subtopics.map(subtopic => [subtopic.id, subtopic]));
	const labels = [...new Set(propositions.flatMap(id => {
		const subtopic = subtopics.get(ideas.get(id)!.subtopic);
		return subtopic ? [`${topicLabel(subtopic.topic)} · ${subtopic.label}`] : [];
	}))];
	return { topic: card.topic, propositions, label: labels.length ? LIST.format(labels) : topicLabel(card.topic) };
}

export function cardDeck(host: CardDeckHost, content: DeckContent): PracticeDeck {
	const items = new Map(content.bank.items.map(item => [item.id, item]));
	const names = new Map<string, string>(content.curriculum.ideas.map(idea => [idea.id, idea.name]));
	const ideaName = (id: IdeaId) => names.get(id) ?? null;
	const levels = new Map(TOPICS.levels.map(level => [level.id, level.label]));
	const match = questionMatcher(content);
	const summaries = { record: host.record, curriculum: content.curriculum, now: () => host.now?.() ?? new Date() };
	function serve(chatId: string, pick: (input: DeckInput) => NextCard | null): PracticeDeckCard | null {
		const session = host.learning.getSession(chatId);
		if (!session) return null;
		const scope = sessionScope(session);
		const input = deckInput(host, content, chatId, scope);
		const served = pick(input);
		if (!served) return null;
		const own = served.card.own ? host.record.read().cards.find(card => card.id === served.card.id) : undefined;
		const counts = progress(input);
		const learn = learnOnCard(served.card, content.curriculum);
		return {
			input: cardInput(served, items.get(served.card.id), own, ideaName) as unknown as PluginProblemInput,
			face: { tags: [levels.get(served.card.level)!, cardTag(served, scope, input.today)], progress: { done: counts.answered, total: counts.total }, ...(learn ? { learn } : {}) },
		};
	}
	const saved = (question: string) => { const asked = plain(question); return host.record.read().cards.find(card => plain(card.question) === asked); };
	return {
		typeId: CARD_TYPE,
		graphView: GRAPH_VIEW,
		next: ({ chatId }) => serve(chatId, nextCard),
		questionTopic: question => (saved(question) ?? match(question))?.topic ?? null,
		addQuestion({ chatId, question }) {
			const text = question.trim();
			if (!host.learning.getSession(chatId)) return null;
			let own = saved(text);
			if (!own) {
				const placed = match(text);
				if (!placed) return null;
				host.record.append({ card: own = { id: ownCardId(chatId), session: chatId, day: localIsoDate(host.now?.() ?? new Date()), question: text, ...placed } });
			}
			const card = deckCards([], [own])[0]!;
			return serve(chatId, () => ({ card, reason: { group: "unseen" } }));
		},
		skip({ chatId, problemId, input }) {
			const payload = input.payload as unknown as CardPayload, id = rowId(chatId, problemId);
			if (host.record.read().answers.some(row => row.id === id)) return;
			const day = localIsoDate(host.now?.() ?? new Date());
			host.record.append({ answer: { id, session: chatId, card: payload.card, ideas: payload.ideas.map(idea => idea.id), topic: payload.topic, day, result: "skipped", hints: 0 } });
		},
		end({ chatId }) { writeRoundSummary(summaries, chatId); },
		summary: ({ chatId }) => roundSummaryView(summaries, chatId),
	};
}

export const isCardSession = (session: Pick<ChatRecord, "messages">) => session.messages.some(m => m.role === "custom" && m.customType === "practice-cards");

const plain = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();
