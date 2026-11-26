import type { PluginBackendModule } from "learnharness-plugin-api";
import { IDLE_ENV, createAutoRecap, idleMilliseconds } from "./auto-recap.ts";
import { EMPTY_BANK, loadBank, type Bank } from "./bank.ts";
import { OFF_TOPIC_INSTRUCTIONS, topicSwitchTool } from "./off-topic.ts";
import { localIsoDate, readRecaps } from "./practice-record.ts";
import { progressLines } from "./progress-line.ts";
import { RECAP_INSTRUCTIONS, recapTool } from "./recap.ts";

export const activate: PluginBackendModule["activate"] = ctx => {
	readBank(process.env.LH_CONTENT_DIR);
	ctx.registerInstructions({ agents: ["prober"], text: OFF_TOPIC_INSTRUCTIONS });
	ctx.registerTools({ agents: ["prober"], create: ({ chatId }) => [topicSwitchTool(ctx.learning, chatId)] });
	ctx.registerTopicLines({ lines: topicIds => progressLines(readRecaps(ctx.dataDirectory), topicIds, localIsoDate(new Date())) });
	ctx.registerInstructions({ agents: ["practice"], text: RECAP_INSTRUCTIONS });
	ctx.registerTools({ agents: ["practice"], create: context => [recapTool(ctx, context)] });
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
