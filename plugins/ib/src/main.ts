import type { PluginFrontendContext, PluginFrontendModule, PluginToolRenderProps } from "learnharness-plugin-api";
import type { Recap, RecapEntry } from "./practice-record.ts";
import { SWITCH_TOOL, readSwitchOffer } from "./switch-offer.ts";

const WRITE_RECAP = "write_recap";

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

function renderSwitch(ctx: PluginFrontendContext, stayed: Set<string>, container: HTMLElement, tool: PluginToolRenderProps): void {
	const offer = tool.state === "output-available" ? readSwitchOffer(tool.output) : undefined;
	if (!offer) return;
	const doc = container.ownerDocument;
	const card = doc.createElement("div");
	card.dataset.testid = "topic-switch";
	card.setAttribute("role", "group");
	card.setAttribute("aria-label", "Switch Topic");
	card.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:0.5rem;margin:0.5rem 0;padding:0.75rem;border:1px solid var(--border);border-radius:0.75rem;background:var(--card)";
	const lead = doc.createElement("p");
	lead.style.cssText = "margin:0;flex:1 1 12rem;font-size:0.875rem";
	card.append(lead);
	container.append(card);
	if (stayed.has(tool.toolCallId)) {
		lead.textContent = `Staying in ${offer.from.label}.`;
		return;
	}
	lead.textContent = `This goal fits ${offer.to.label}.`;
	const actions = doc.createElement("div");
	actions.style.cssText = "display:flex;flex-wrap:wrap;gap:0.5rem";
	const slot = (testid: string) => {
		const span = doc.createElement("span");
		span.dataset.testid = testid;
		actions.append(span);
		return span;
	};
	const options = { signal: tool.signal };
	const go = ctx.ui.mountButton(slot("topic-switch-go"), {
		label: `Switch to ${offer.to.label}`, size: "sm",
		onClick: () => ctx.app.openNewSession({ topic: offer.to.id, goal: offer.goal }),
	}, options);
	const stay = ctx.ui.mountButton(slot("topic-switch-stay"), {
		label: `Stay in ${offer.from.label}`, size: "sm", variant: "outline",
		onClick: () => {
			stayed.add(tool.toolCallId);
			go.dispose(); stay.dispose();
			lead.textContent = `Staying in ${offer.from.label}.`;
			actions.remove();
		},
	}, options);
	card.append(actions);
}

export const activate: PluginFrontendModule["activate"] = ctx => {
	// Host re-renders remount the card, so Stay is remembered for this window, not only in its DOM.
	const stayed = new Set<string>();
	ctx.registerToolRenderer({
		toolName: WRITE_RECAP,
		mount(container, tool) {
			renderRecap(container, tool);
			return () => container.replaceChildren();
		},
	});
	ctx.registerToolRenderer({
		toolName: SWITCH_TOOL,
		mount(container, tool) {
			renderSwitch(ctx, stayed, container, tool);
			return () => container.replaceChildren();
		},
	});
};
