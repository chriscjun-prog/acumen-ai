import type { PluginBackendModule, PluginToolContext } from "learnharness-plugin-api";
import * as z from "zod";
import "./zod-messages.ts";
import { createLeftOpenTrigger } from "./auto-recap.ts";
import { EMPTY_BANK, loadBank } from "./bank.ts";
import { cardDeck, cardProblemType, deckInput, isCardSession, taughtCache, type CardDeckHost, type DeckContent, type DeckReader } from "./cards.ts";
import { EMPTY_CURRICULUM, loadCurriculum, type SubtopicId } from "./curriculum.ts";
import { nextCard, type NextCard } from "./deck.ts";
import { CARD_INSTRUCTIONS, gradeCardTool } from "./grade-card.ts";
import { readGraphPage } from "./graph-page.ts";
import { GRAPH_PAGE } from "./graph-view.ts";
import { OFF_TOPIC_INSTRUCTIONS, topicSwitchTool } from "./off-topic.ts";
import { openRecord } from "./practice-record.ts";
import { progressLines } from "./progress-line.ts";
import { RECAP_INSTRUCTIONS, recapTool } from "./recap.ts";
import { writeRoundSummary } from "./round-summary.ts";
import { TOPICS, type LevelId, type TopicId } from "./topics.ts";

export const DECK_NEXT = "deck-next";

export const activate: PluginBackendModule["activate"] = ctx => {
	const content = readContent(process.env.LH_CONTENT_DIR);
	const record = openRecord(ctx.dataDirectory);
	const taught = taughtCache(ctx.learning);
	ctx.events.on(event => taught.observe(event));
	const deck: CardDeckHost = { record, learning: ctx.learning, taught: taught.read };
	const cardTurn = ({ chatId }: PluginToolContext) => { const session = ctx.learning.getSession(chatId); return !!session && isCardSession(session); };
	ctx.registerInstructions({ agents: ["prober"], text: OFF_TOPIC_INSTRUCTIONS });
	ctx.registerTools({ agents: ["prober"], create: ({ chatId }) => [topicSwitchTool(ctx.learning, chatId)] });
	ctx.registerInstructions({ agents: ["practice"], text: RECAP_INSTRUCTIONS, when: context => !cardTurn(context) });
	ctx.registerTools({ agents: ["practice"], create: context => cardTurn(context) ? [] : [recapTool(ctx, context)] });
	if (content.bank.items.length) {
		ctx.registerProblemType(cardProblemType);
		ctx.registerPracticeDeck(cardDeck(deck, content));
		ctx.registerTopicLines({ lines: topicIds => progressLines(record.read(), content, topicIds) });
		setTimeout(() => {
			try { record.read(); taught.read(); } catch (error) { console.warn("[ib] The deck could not read ahead:", error); }
		}, 0).unref();
		ctx.registerInstructions({ agents: ["practice"], text: CARD_INSTRUCTIONS, when: cardTurn });
		const grading = { record, learning: ctx.learning, pluginId: ctx.manifest.id };
		ctx.registerTools({ agents: ["practice"], create: context => cardTurn(context) ? [gradeCardTool(grading, context)] : [] });
	}
	ctx.handle(DECK_NEXT, raw => deckNext(deck, content, raw));
	ctx.handle(GRAPH_PAGE, () => readGraphPage(deck, content));
	const autoRecap = createLeftOpenTrigger(ctx, chatId => writeRoundSummary({ record, curriculum: content.curriculum }, chatId));
	ctx.events.on(event => autoRecap.observe(event));
	ctx.cleanup(() => autoRecap.dispose());
};

export type Content = DeckContent;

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

const badRequest = (message: string) => Object.assign(new Error(message), { status: 400 });

/** The `deck-next` call: the session's next card in a scope, from the bank, the student's own cards and the Practice Record. */
export function deckNext(host: DeckReader, content: Content, raw: unknown): NextCard | null {
	const request = deckRequest.safeParse(raw);
	if (!request.success) throw badRequest(`${DECK_NEXT}: ${request.error.issues.map(i => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}`);
	return nextCard(deckInput(host, content, request.data.session, request.data.scope));
}
