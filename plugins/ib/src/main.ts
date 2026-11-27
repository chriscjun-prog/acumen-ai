import type { PluginFrontendContext, PluginFrontendModule, PluginToolRenderProps } from "learnharness-plugin-api";
import type { Recap, RecapEntry } from "./practice-record.ts";
import type { RecapDetails } from "./recap.ts";
import { learnTheseDraft, type LearnThese } from "./learn-these.ts";
import { SWITCH_TOOL, readSwitchOffer } from "./switch-offer.ts";

const WRITE_RECAP = "write_recap";
const CHECK_NUMERIC = "check_numeric";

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

function recapOf(tool: PluginToolRenderProps): (Partial<RecapDetails> & { recap: Recap }) | undefined {
	const details = (tool.result?.details ?? tool.output) as Partial<RecapDetails> | undefined;
	const recap = tool.state === "output-available" && !tool.result?.isError ? details?.recap : undefined;
	return recap && { ...details, recap };
}

type RecapHost = Pick<PluginFrontendContext, "ui" | "app">;

function renderLearnThese(ctx: RecapHost, block: HTMLElement, groups: readonly LearnThese[], freeForAll: boolean, signal: AbortSignal): void {
	for (const group of groups) {
		let parent = block;
		if (freeForAll) {
			parent = element(block, "div", "ib-recap-topic");
			parent.setAttribute("role", "group");
			parent.setAttribute("aria-label", `Learn next in ${group.topic.label}`);
			element(parent, "h5", "ib-recap-topic-heading", group.topic.label);
		}
		const list = element(parent, "ul", "ib-recap-list");
		for (const idea of group.ideas) element(list, "li", "ib-recap-item", idea.name);
		const slot = element(parent, "span", "ib-recap-learn");
		slot.dataset.testid = `learn-these-${group.topic.id}`;
		ctx.ui.mountButton(slot, { label: "Learn these", size: "sm", onClick: () => ctx.app.openNewSession(learnTheseDraft(group)) }, { signal });
	}
}

export function renderRecap(ctx: RecapHost, container: HTMLElement, tool: PluginToolRenderProps): void {
	const details = recapOf(tool);
	if (!details) {
		const failed = tool.state === "output-error" || tool.result?.isError;
		element(container, "p", "ib-recap-status", failed ? "The Recap could not be written." : "Writing the Recap…");
		return;
	}
	const { recap } = details;
	const card = element(container, "section", "ib-recap");
	card.dataset.testid = "recap";
	element(card, "h3", "ib-recap-title", "Recap");
	for (const section of SECTIONS) {
		const entries = recap.entries.filter(section.holds);
		if (!entries.length) continue;
		const block = element(card, "div", "ib-recap-section");
		block.dataset.testid = `recap-${section.id}`;
		element(block, "h4", "ib-recap-heading", section.title);
		if (section.id === "learn-next" && details.learnThese) {
			renderLearnThese(ctx, block, details.learnThese, details.freeForAll === true, tool.signal);
			continue;
		}
		const list = element(block, "ul", "ib-recap-list");
		for (const entry of entries) element(list, "li", "ib-recap-item", entry.name);
	}
	const returning = recap.entries.filter(e => e.outcome === "missed" && !e.learnNext).length;
	if (returning) element(card, "p", "ib-recap-note", `${returning} other ${returning === 1 ? "idea" : "ideas"} will come back in Practice.`);
	if (!recap.entries.length) element(card, "p", "ib-recap-note", "Nothing was practiced in this session.");
}

export function renderCheck(container: HTMLElement, tool: PluginToolRenderProps): void {
	const card = element(container, "details", "ib-check");
	card.dataset.testid = "numeric-check";
	card.dataset.tool = CHECK_NUMERIC;
	element(card, "summary", "ib-check-summary", CHECK_NUMERIC);
	const results = ((tool.result?.details ?? tool.output) as { results?: unknown } | undefined)?.results;
	const failed = tool.state === "output-error" || tool.result?.isError === true;
	element(card, "pre", "ib-check-body", Array.isArray(results) ? JSON.stringify({ results }, null, 2) : failed ? "Code turned this check down." : "Checking…");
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
			renderRecap(ctx, container, tool);
			return () => container.replaceChildren();
		},
	});
	ctx.registerToolRenderer({
		toolName: CHECK_NUMERIC,
		mount(container, tool) {
			renderCheck(container, tool);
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
