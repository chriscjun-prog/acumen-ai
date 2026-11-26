import type { PluginFrontendModule, PluginToolRenderProps } from "learnharness-plugin-api";
import type { Recap, RecapEntry } from "./practice-record.ts";

const WRITE_RECAP = "write_recap";

/** The Recap's sections, in the order the student sees them. Empty ones are hidden. */
const SECTIONS: ReadonlyArray<{ id: string; title: string; holds: (entry: RecapEntry) => boolean }> = [
	{ id: "solid", title: "Solid", holds: e => e.outcome === "solid" },
	{ id: "learn-next", title: "Learn next", holds: e => e.learnNext === true },
	{ id: "careless", title: "Careless", holds: e => e.outcome === "careless" },
];

function element<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
	const node = parent.ownerDocument.createElement(tag);
	node.className = className;
	if (text !== undefined) node.textContent = text;
	parent.append(node);
	return node;
}

function recapOf(tool: PluginToolRenderProps): Recap | undefined {
	const details = (tool.result?.details ?? tool.output) as { recap?: Recap } | undefined;
	return tool.state === "output-available" && !tool.result?.isError ? details?.recap : undefined;
}

export function renderRecap(container: HTMLElement, tool: PluginToolRenderProps): void {
	const recap = recapOf(tool);
	if (!recap) {
		const failed = tool.state === "output-error" || tool.result?.isError;
		element(container, "p", "ib-recap-status", failed ? "The Recap could not be written." : "Writing the Recap…");
		return;
	}
	const card = element(container, "section", "ib-recap");
	card.dataset.testid = "recap";
	element(card, "h3", "ib-recap-title", "Recap");
	for (const section of SECTIONS) {
		const entries = recap.entries.filter(section.holds);
		if (!entries.length) continue;
		const block = element(card, "div", "ib-recap-section");
		block.dataset.testid = `recap-${section.id}`;
		element(block, "h4", "ib-recap-heading", section.title);
		const list = element(block, "ul", "ib-recap-list");
		for (const entry of entries) element(list, "li", "ib-recap-item", entry.name);
	}
	const returning = recap.entries.filter(e => e.outcome === "missed" && !e.learnNext).length;
	if (returning) element(card, "p", "ib-recap-note", `${returning} other ${returning === 1 ? "idea" : "ideas"} will come back in Practice.`);
	if (!recap.entries.length) element(card, "p", "ib-recap-note", "Nothing was practiced in this session.");
}

export const activate: PluginFrontendModule["activate"] = ctx => {
	ctx.registerToolRenderer({
		toolName: WRITE_RECAP,
		mount(container, tool) {
			renderRecap(container, tool);
			return () => container.replaceChildren();
		},
	});
};
