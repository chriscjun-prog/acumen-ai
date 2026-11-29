import { randomUUID } from "node:crypto";
import {
	SESSION_ENDED_TEXT, cardConclusionPair, cardPosePair, emit, findTopic, isCardSession, newCardSessionMessage, practiceCardOf,
	type CardOutcome, type ChatRecord, type ChatSummary, type LearnThisDraft, type LevelId, type LhMessage, type TopicId,
} from "../core";
import { newPluginProblemSnapshot, validatePluginProblemInput } from "../core/plugin-problems.ts";
import { readPracticeCardFace, readPracticeRoundSummary, type PracticeDeckCard, type PracticeRoundSummary } from "../core/practice-cards.ts";
import type { ChatStore } from "../core/ports.ts";
import type { PracticeDeckResolution } from "./plugin-host.ts";

export type CardMove = "next" | "skip";

export class CardMoveError extends Error {
	constructor(readonly status: 400 | 403 | 404 | 409, message: string) { super(message); }
}

export interface CardHost {
	chatStore: Pick<ChatStore, "getChat" | "saveMessages" | "listChats" | "endChat">;
	isTurnRunning(chatId: string): boolean;
	resolveDeck(): PracticeDeckResolution;
}

type Deck = Extract<PracticeDeckResolution, { status: "available" }>;

const poseNext = (deck: Deck, chatId: string): LhMessage[] => pose(deck, chatId, () => deck.deck.next({ chatId }));

function pose(deck: Deck, chatId: string, serve: () => PracticeDeckCard | null): LhMessage[] {
	deck.requireActive();
	const card = serve();
	if (!card) return [];
	const face = readPracticeCardFace(card.face);
	if (!face) throw new Error(`Plugin ${deck.pluginId} served a card with an invalid face`);
	const accepted = validatePluginProblemInput(deck.definition, { chatId, input: card.input });
	if (!accepted.ok) throw new Error(`Plugin ${deck.pluginId} served an invalid card: ${accepted.problems.join("; ")}`);
	return cardPosePair(newPluginProblemSnapshot(deck.pluginId, deck.definition, accepted.value, randomUUID()), deck.definition.tool.toolName, face);
}

export function startCardSession(host: CardHost, chatId: string, question?: string): boolean {
	const deck = host.resolveDeck();
	if (deck.status !== "available") return false;
	const record = host.chatStore.getChat(chatId);
	if (!record || record.kind !== "practice" || record.messages.length) return false;
	const first = question === undefined ? poseNext(deck, chatId) : pose(deck, chatId, () => deck.deck.addQuestion({ chatId, question }));
	if (!first.length) return false;
	host.chatStore.saveMessages(chatId, [newCardSessionMessage(), ...first]);
	emit("record-changed", { chatId });
	return true;
}

export const UNPLACED_QUESTION = "This question shares no words with the Question Bank, so it can’t be filed under a Topic. Paste a technical interview question.";

export type QuestionFiling = { readonly status: "no-deck" } | { readonly status: "unplaced" } | { readonly status: "filed"; readonly topic: TopicId };

export function questionTopic(host: Pick<CardHost, "resolveDeck">, question: string): QuestionFiling {
	const deck = host.resolveDeck();
	if (deck.status !== "available") return { status: "no-deck" };
	deck.requireActive();
	const id = deck.deck.questionTopic(question);
	if (id === null) return { status: "unplaced" };
	const topic = findTopic(id);
	if (!topic) throw new Error(`Plugin ${deck.pluginId} filed a question under an unknown Topic: ${id}`);
	return { status: "filed", topic: topic.id };
}

const sameSubtopics = (a: readonly string[] = [], b: readonly string[] = []) => a.length === b.length && a.every(id => b.includes(id));

export function openCardSession(host: Pick<CardHost, "chatStore" | "resolveDeck">, topic: TopicId | undefined, level?: LevelId, subtopics?: readonly string[]): ChatSummary | undefined {
	if (host.resolveDeck().status !== "available") return undefined;
	return host.chatStore.listChats().find(chat => chat.kind === "practice" && chat.topic === topic && chat.level === level && sameSubtopics(chat.subtopics, subtopics) && chat.cardProgress !== undefined);
}

export function moveCard(host: CardHost, chatId: string, move: CardMove, problemId: string): ChatRecord {
	const record = host.chatStore.getChat(chatId);
	if (!record) throw new CardMoveError(404, "Unknown chat");
	if (record.kind !== "practice" || !isCardSession(record.messages)) throw new CardMoveError(400, "This session has no cards");
	if (record.endedAt) throw new CardMoveError(403, SESSION_ENDED_TEXT);
	if (host.isTurnRunning(chatId)) throw new CardMoveError(409, "The tutor is still grading this card");
	const deck = host.resolveDeck();
	if (deck.status !== "available") throw new CardMoveError(409, "Cards are unavailable while the IB plugin is off");
	const card = practiceCardOf(record.messages);
	if (card?.snapshot.problemId !== problemId) throw new CardMoveError(409, "This card has already moved on. Sync the saved session.");
	const { phase } = card;
	let outcome: CardOutcome, verdict: string;
	if (move === "next") {
		if (phase.kind !== "right" && phase.kind !== "wrong-again") throw new CardMoveError(409, "Answer this card before moving on");
		outcome = phase.kind === "wrong-again" ? "movedOn" : card.flips.length > 1 ? "solvedWithHints" : "solved";
		verdict = phase.flip.line;
	} else {
		if (phase.kind === "right" || phase.kind === "wrong-again") throw new CardMoveError(409, "This card is already done");
		deck.requireActive();
		deck.deck.skip({ chatId, problemId: card.snapshot.problemId, input: card.snapshot.input });
		outcome = "dismissed";
		verdict = "The learner skipped this card.";
	}
	const messages = [...record.messages, ...cardConclusionPair(card.occurrence.toolCallId, outcome, verdict), ...poseNext(deck, chatId)];
	host.chatStore.saveMessages(chatId, messages);
	emit("record-changed", { chatId });
	return { ...record, messages };
}

export function roundSummaryOf(deck: PracticeDeckResolution, chatId: string): PracticeRoundSummary | null {
	if (deck.status !== "available") return null;
	try { return readPracticeRoundSummary(deck.deck.summary({ chatId })); }
	catch (error) { console.warn(`[practice] ${deck.pluginId} could not read the round summary of ${chatId}:`, error); return null; }
}

export function revisitLearnDraft(deck: PracticeDeckResolution, chatId: string, label: string): LearnThisDraft | undefined {
	const revisit = roundSummaryOf(deck, chatId)?.revisit.find(item => item.label === label);
	return revisit && { ...revisit, session: chatId };
}

export function endCardSession(host: Pick<CardHost, "chatStore" | "resolveDeck">, chatId: string): { endedAt: string | undefined; summary: PracticeRoundSummary | null } {
	const { endedAt } = host.chatStore.endChat(chatId);
	const deck = host.resolveDeck();
	if (deck.status === "available") {
		try { deck.requireActive(); deck.deck.end({ chatId }); }
		catch (error) { console.warn(`[practice] ${deck.pluginId} could not write the round summary of ${chatId}:`, error); }
	}
	emit("record-changed", { chatId });
	return { endedAt, summary: roundSummaryOf(deck, chatId) };
}
