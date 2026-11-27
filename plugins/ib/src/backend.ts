import type { PluginBackendModule } from "learnharness-plugin-api";
import * as z from "zod";
import "./zod-messages.ts";
import { IDLE_ENV, createAutoRecap, idleMilliseconds } from "./auto-recap.ts";
import { EMPTY_BANK, loadBank, type Bank } from "./bank.ts";
import { cardDeck, cardProblemType, deckInput, isCardSession, type CardDeckHost, type DeckReader } from "./cards.ts";
import { nextCard, type NextCard, type SubtopicId } from "./deck.ts";
import { CARD_INSTRUCTIONS, gradeCardTool } from "./grade-card.ts";
import { OFF_TOPIC_INSTRUCTIONS, topicSwitchTool } from "./off-topic.ts";
import { openRecord } from "./practice-record.ts";
import { RECAP_INSTRUCTIONS, recapTool } from "./recap.ts";
import { TOPICS, type LevelId, type TopicId } from "./topics.ts";

export const DECK_NEXT = "deck-next";

export const activate: PluginBackendModule["activate"] = ctx => {
	const bank = readBank(process.env.LH_CONTENT_DIR);
	const record = openRecord(ctx.dataDirectory);
	const deck: CardDeckHost = { record, learning: ctx.learning };
	ctx.registerInstructions({ agents: ["prober"], text: OFF_TOPIC_INSTRUCTIONS });
	ctx.registerTools({ agents: ["prober"], create: ({ chatId }) => [topicSwitchTool(ctx.learning, chatId)] });
	ctx.registerInstructions({ agents: ["practice"], text: RECAP_INSTRUCTIONS });
	ctx.registerTools({ agents: ["practice"], create: context => [recapTool(ctx, context)] });
	if (bank.items.length) {
		// With a bank, Practice is a deck of cards: code poses each card and the Practitioner grades.
		ctx.registerProblemType(cardProblemType);
		ctx.registerPracticeDeck(cardDeck(deck, bank));
		// Read the whole record once now, so the day's first card pays only for what was appended since.
		setTimeout(() => { try { record.read(); } catch (error) { console.warn("[ib] Practice Record:", error); } }, 0).unref();
		ctx.registerInstructions({ agents: ["practice"], text: CARD_INSTRUCTIONS });
		const grading = { record, learning: ctx.learning, pluginId: ctx.manifest.id };
		ctx.registerTools({ agents: ["practice"], create: context => {
			const session = ctx.learning.getSession(context.chatId);
			return session && isCardSession(session) ? [gradeCardTool(grading, context)] : [];
		} });
	}
	ctx.handle(DECK_NEXT, raw => deckNext(deck, bank, raw));
	const idleMs = idleMilliseconds(process.env[IDLE_ENV]);
	console.info(`[ib] A Practice session idle for ${idleMs / 1000} s gets an automatic Recap.`);
	const autoRecap = createAutoRecap(ctx, idleMs);
	ctx.events.on(event => autoRecap.observe(event));
	ctx.beforeStop(signal => autoRecap.flush(signal));
	ctx.cleanup(() => autoRecap.dispose());
};

export function readBank(contentDirectory: string | undefined): Bank {
	if (!contentDirectory) {
		console.info("[ib] LH_CONTENT_DIR is not set; the Question Bank is empty.");
		return EMPTY_BANK;
	}
	const started = performance.now();
	const bank = loadBank(contentDirectory);
	const ms = Math.round(performance.now() - started);
	console.info(`[ib] Question Bank: ${bank.items.length} items, ${bank.rejects.length} rejected, loaded in ${ms} ms from ${contentDirectory}`);
	for (const r of bank.rejects) console.warn(`[ib] rejected ${r.file}:${r.line} ${r.id ?? "(no id)"}: ${r.errors.join("; ")}`);
	return bank;
}

const topicId = z.custom<TopicId>(TOPICS.isTopicId, "unknown topic");
const deckRequest = z.strictObject({
	session: z.string().min(1),
	scope: z.discriminatedUnion("kind", [
		z.strictObject({ kind: z.literal("topic"), topic: topicId }),
		z.strictObject({ kind: z.literal("level"), topic: topicId, level: z.custom<LevelId>(TOPICS.isLevelId, "unknown level") }),
		z.strictObject({ kind: z.literal("subtopics"), subtopics: z.array(z.string().min(1).transform(id => id as SubtopicId)).min(1) }),
		z.strictObject({ kind: z.literal("mixed") }),
	]),
});

/** An operation error the host answers with 400 Bad Request. */
const badRequest = (message: string) => Object.assign(new Error(message), { status: 400 });

/** The `deck-next` call: the session's next card in a scope, from the bank, the student's own cards and the Practice Record. */
export function deckNext(host: DeckReader, bank: Bank, raw: unknown): NextCard | null {
	const request = deckRequest.safeParse(raw);
	if (!request.success) throw badRequest(`${DECK_NEXT}: ${request.error.issues.map(i => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}`);
	return nextCard(deckInput(host, bank, request.data.session, request.data.scope));
}
