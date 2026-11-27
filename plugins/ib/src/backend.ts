import type { PluginBackendContext, PluginBackendModule } from "learnharness-plugin-api";
import * as z from "zod";
import "./zod-messages.ts";
import { IDLE_ENV, createAutoRecap, idleMilliseconds } from "./auto-recap.ts";
import { EMPTY_BANK, loadBank, type Bank } from "./bank.ts";
import { BANK_INSTRUCTIONS, bankTools } from "./bank-tools.ts";
import { NO_CURRICULUM, deckCards, nextCard, taughtIdeas, type NextCard, type SubtopicId } from "./deck.ts";
import { OFF_TOPIC_INSTRUCTIONS, topicSwitchTool } from "./off-topic.ts";
import { localIsoDate, openRecord, type RecordStore } from "./practice-record.ts";
import { RECAP_INSTRUCTIONS, recapTool } from "./recap.ts";
import { TOPICS, type LevelId, type TopicId } from "./topics.ts";

export const DECK_NEXT = "deck-next";

export const activate: PluginBackendModule["activate"] = ctx => {
	const bank = readBank(process.env.LH_CONTENT_DIR);
	const hasBank = bank.items.length > 0;
	ctx.registerInstructions({ agents: ["prober"], text: OFF_TOPIC_INSTRUCTIONS });
	ctx.registerTools({ agents: ["prober"], create: ({ chatId }) => [topicSwitchTool(ctx.learning, chatId)] });
	ctx.registerInstructions({ agents: ["practice"], text: RECAP_INSTRUCTIONS });
	if (hasBank) ctx.registerInstructions({ agents: ["practice"], text: BANK_INSTRUCTIONS });
	ctx.registerTools({ agents: ["practice"], create: context => [recapTool(ctx, context), ...(hasBank ? bankTools(ctx, bank, context) : [])] });
	const deck: DeckHost = { record: openRecord(ctx.dataDirectory), learning: ctx.learning };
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

export interface DeckHost {
	record: RecordStore;
	learning: Pick<PluginBackendContext["learning"], "graph" | "listSessions">;
	now?: () => Date;
}

/** An operation error the host answers with 400 Bad Request. */
const badRequest = (message: string) => Object.assign(new Error(message), { status: 400 });

/** The `deck-next` call: the session's next card in a scope, from the bank, the student's own cards and the Practice Record. */
export function deckNext(host: DeckHost, bank: Bank, raw: unknown): NextCard | null {
	const request = deckRequest.safeParse(raw);
	if (!request.success) throw badRequest(`${DECK_NEXT}: ${request.error.issues.map(i => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}`);
	const record = host.record.read();
	const learnDays = new Map(host.learning.listSessions().filter(s => s.kind === "teach").map(s => [s.id, localIsoDate(new Date(s.updatedAt))]));
	return nextCard({
		...request.data,
		cards: deckCards(bank.items, record.cards),
		answers: record.answers,
		curriculum: NO_CURRICULUM,
		levels: TOPICS.levels.map(level => level.id),
		taught: taughtIdeas(host.learning.graph().propositions, learnDays),
		today: localIsoDate(host.now?.() ?? new Date()),
	});
}
