import { randomUUID } from "node:crypto";
import {
	SESSION_ENDED_TEXT, cardConclusionPair, cardPosePair, emit, findTopic, isCardSession, newCardSessionMessage, practiceCardOf,
	type CardOutcome, type ChatRecord, type ChatSummary, type LhMessage, type TopicId,
} from "../core";
import { newPluginProblemSnapshot, validatePluginProblemInput } from "../core/plugin-problems.ts";
import { readPracticeCardFace, type PracticeDeckCard } from "../core/practice-cards.ts";
import type { ChatStore } from "../core/ports.ts";
import type { PracticeDeckResolution } from "./plugin-host.ts";

export type CardMove = "next" | "skip";

export class CardMoveError extends Error {
	constructor(readonly status: 400 | 403 | 404 | 409, message: string) { super(message); }
}

export interface CardHost {
	chatStore: Pick<ChatStore, "getChat" | "saveMessages" | "listChats">;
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

/** Open a new Practice session on the deck's first card, or on a question the learner brought. False when the deck can't. */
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

export const MAX_QUESTION = 4_000;
export const UNPLACED_QUESTION = "This question shares no words with the Question Bank, so it can’t be filed under a Topic. Paste a technical interview question.";

/** The Topic the deck files a question the learner brought under: null when it can't place it, undefined when there is no deck. */
export function questionTopic(host: Pick<CardHost, "resolveDeck">, question: string): TopicId | null | undefined {
	const deck = host.resolveDeck();
	if (deck.status !== "available") return undefined;
	deck.requireActive();
	const id = deck.deck.questionTopic(question);
	if (id === null) return null;
	const topic = findTopic(id);
	if (!topic) throw new Error(`Plugin ${deck.pluginId} filed a question under an unknown Topic: ${id}`);
	return topic.id;
}

export function openCardSession(host: Pick<CardHost, "chatStore" | "resolveDeck">, topic: TopicId | undefined): ChatSummary | undefined {
	if (host.resolveDeck().status !== "available") return undefined;
	return host.chatStore.listChats().find(chat => chat.kind === "practice" && chat.topic === topic && chat.cardProgress !== undefined);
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
