/**
 * Practice as cards (BUILD-PLAN D2): code poses every card. A card session
 * opens on its deck's first card, and Next and Skip conclude the active card
 * the way a dismissal does and pose the deck's next one, in one synchronous
 * read-check-write with no model call. The Practitioner only grades.
 */
import { randomUUID } from "node:crypto";
import {
	SESSION_ENDED_TEXT, activeProblemOf, cardConclusionPair, cardPosePair, emit, isCardSession, newCardSessionMessage, practiceCardOf,
	type CardOutcome, type ChatRecord, type LhMessage,
} from "../core";
import { newPluginProblemSnapshot, validatePluginProblemInput } from "../core/plugin-problems.ts";
import { readPracticeCardFace } from "../core/practice-cards.ts";
import type { ChatStore } from "../core/ports.ts";
import type { PracticeDeckResolution } from "./plugin-host.ts";

export type CardMove = "next" | "skip";

export class CardMoveError extends Error {
	constructor(readonly status: 400 | 403 | 404 | 409, message: string) { super(message); }
}

export interface CardHost {
	chatStore: Pick<ChatStore, "getChat" | "saveMessages">;
	isTurnRunning(chatId: string): boolean;
	resolveDeck(): PracticeDeckResolution;
}

type Deck = Extract<PracticeDeckResolution, { status: "available" }>;

function poseNext(deck: Deck, chatId: string): LhMessage[] {
	deck.requireActive();
	const card = deck.deck.next({ chatId });
	if (!card) return [];
	const face = readPracticeCardFace(card.face);
	if (!face) throw new Error(`Plugin ${deck.pluginId} served a card with an invalid face`);
	const accepted = validatePluginProblemInput(deck.definition, { chatId, input: card.input });
	if (!accepted.ok) throw new Error(`Plugin ${deck.pluginId} served an invalid card: ${accepted.problems.join("; ")}`);
	return cardPosePair(newPluginProblemSnapshot(deck.pluginId, deck.definition, accepted.value, randomUUID()), deck.definition.tool.toolName, face);
}

/**
 * Open a new Practice session on its deck's first card. False when no deck
 * is registered, the session already holds messages, or the deck has no card
 * for it: the session then starts as model-posed problems.
 */
export function startCardSession(host: CardHost, chatId: string): boolean {
	const deck = host.resolveDeck();
	if (deck.status !== "available") return false;
	const record = host.chatStore.getChat(chatId);
	if (!record || record.kind !== "practice" || record.messages.length) return false;
	const pose = poseNext(deck, chatId);
	if (!pose.length) return false;
	host.chatStore.saveMessages(chatId, [newCardSessionMessage(), ...pose]);
	emit("record-changed", { chatId });
	return true;
}

/**
 * Next, after a card's last flip, or Skip, from its front, its retry or an
 * answer the tutor never graded. Skip lets the deck record the skip first.
 * Returns the saved record.
 */
export function moveCard(host: CardHost, chatId: string, move: CardMove): ChatRecord {
	const record = host.chatStore.getChat(chatId);
	if (!record) throw new CardMoveError(404, "Unknown chat");
	if (record.kind !== "practice" || !isCardSession(record.messages)) throw new CardMoveError(400, "This session has no cards");
	if (record.endedAt) throw new CardMoveError(403, SESSION_ENDED_TEXT);
	if (host.isTurnRunning(chatId)) throw new CardMoveError(409, "The tutor is still grading this card");
	const deck = host.resolveDeck();
	if (deck.status !== "available") throw new CardMoveError(409, "Cards are unavailable while the IB plugin is off");
	const card = practiceCardOf(record.messages);
	const appends: LhMessage[] = [];
	if (card) {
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
		appends.push(...cardConclusionPair(card.occurrence.toolCallId, outcome, verdict));
	} else if (activeProblemOf(record.messages)) throw new CardMoveError(409, "A problem that is not a card is active");
	else if (move === "skip") throw new CardMoveError(409, "There is no card to skip");
	appends.push(...poseNext(deck, chatId));
	const messages = [...record.messages, ...appends];
	host.chatStore.saveMessages(chatId, messages);
	emit("record-changed", { chatId });
	return { ...record, messages };
}
