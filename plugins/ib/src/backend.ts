import type { PluginBackendModule } from "learnharness-plugin-api";
import { EMPTY_BANK, loadBank, type Bank } from "./bank.ts";

/** Load the Question Bank from the content checkout named by `LH_CONTENT_DIR`. */
export const activate: PluginBackendModule["activate"] = () => {
	readBank(process.env.LH_CONTENT_DIR);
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
