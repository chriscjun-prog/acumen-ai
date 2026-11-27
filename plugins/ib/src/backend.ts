import type { PluginBackendContext, PluginBackendModule } from "learnharness-plugin-api";
import * as z from "zod";
import "./zod-messages.ts";
import { IDLE_ENV, createAutoRecap, idleMilliseconds } from "./auto-recap.ts";
import { EMPTY_BANK, loadBank, type Bank } from "./bank.ts";
import { BANK_INSTRUCTIONS, bankTools } from "./bank-tools.ts";
import { EMPTY_CURRICULUM, loadCurriculum, type Curriculum, type SubtopicId } from "./curriculum.ts";
import { deckCards, nextCard, taughtIdeas, type NextCard } from "./deck.ts";
import { OFF_TOPIC_INSTRUCTIONS, topicSwitchTool } from "./off-topic.ts";
import { localIsoDate, readRecord } from "./practice-record.ts";
import { RECAP_INSTRUCTIONS, recapTool } from "./recap.ts";
import { TOPICS, type LevelId, type TopicId } from "./topics.ts";

export const DECK_NEXT = "deck-next";

export const activate: PluginBackendModule["activate"] = ctx => {
	const content = readContent(process.env.LH_CONTENT_DIR);
	const { bank } = content;
	const hasBank = bank.items.length > 0;
	ctx.registerInstructions({ agents: ["prober"], text: OFF_TOPIC_INSTRUCTIONS });
	ctx.registerTools({ agents: ["prober"], create: ({ chatId }) => [topicSwitchTool(ctx.learning, chatId)] });
	ctx.registerInstructions({ agents: ["practice"], text: RECAP_INSTRUCTIONS });
	if (hasBank) ctx.registerInstructions({ agents: ["practice"], text: BANK_INSTRUCTIONS });
	ctx.registerTools({ agents: ["practice"], create: context => [recapTool(ctx, context), ...(hasBank ? bankTools(ctx, bank, context) : [])] });
	ctx.handle(DECK_NEXT, raw => deckNext(ctx, content, raw));
	const idleMs = idleMilliseconds(process.env[IDLE_ENV]);
	console.info(`[ib] A Practice session idle for ${idleMs / 1000} s gets an automatic Recap.`);
	const autoRecap = createAutoRecap(ctx, idleMs);
	ctx.events.on(event => autoRecap.observe(event));
	ctx.beforeStop(signal => autoRecap.flush(signal));
	ctx.cleanup(() => autoRecap.dispose());
};

export interface Content { readonly curriculum: Curriculum; readonly bank: Bank }

export function readContent(contentDirectory: string | undefined): Content {
	if (!contentDirectory) {
		console.info("[ib] LH_CONTENT_DIR is not set; the Curriculum Graph and the Question Bank are empty.");
		return { curriculum: EMPTY_CURRICULUM, bank: EMPTY_BANK };
	}
	const started = performance.now();
	const curriculum = loadCurriculum(contentDirectory);
	const bank = loadBank(contentDirectory, curriculum);
	const ms = Math.round(performance.now() - started);
	console.info(`[ib] Curriculum Graph v${curriculum.version}: ${curriculum.subtopics.length} Subtopics, ${curriculum.ideas.length} Ideas, from ${contentDirectory}`);
	console.info(`[ib] Question Bank: ${bank.items.length} items, ${bank.rejects.length} rejected. Curriculum and bank loaded in ${ms} ms.`);
	for (const r of bank.rejects) console.warn(`[ib] rejected ${r.file}:${r.line} ${r.id ?? "(no id)"}: ${r.errors.join("; ")}`);
	return { curriculum, bank };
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

export type DeckHost = Pick<PluginBackendContext, "dataDirectory"> & {
	learning: Pick<PluginBackendContext["learning"], "graph" | "listSessions">;
	now?: () => Date;
};

/** The `deck-next` call: the session's next card in a scope, from the bank, the student's own cards and the Practice Record. */
export function deckNext(host: DeckHost, { curriculum, bank }: Content, raw: unknown): NextCard | null {
	const request = deckRequest.safeParse(raw);
	if (!request.success) throw new Error(`${DECK_NEXT}: ${request.error.issues.map(i => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}`);
	const record = readRecord(host.dataDirectory);
	const learnDays = new Map(host.learning.listSessions().filter(s => s.kind === "teach").map(s => [s.id, localIsoDate(new Date(s.updatedAt))]));
	return nextCard({
		...request.data,
		cards: deckCards(bank.items, record.cards),
		answers: record.answers,
		curriculum,
		levels: TOPICS.levels.map(level => level.id),
		taught: taughtIdeas(host.learning.graph().propositions, learnDays),
		today: localIsoDate(host.now?.() ?? new Date()),
	});
}
