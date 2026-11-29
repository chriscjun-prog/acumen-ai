import type { PluginFrontendContext, PluginFrontendModule, PluginToolRenderProps } from "learnharness-plugin-api";
import { GRAPH_VIEW, mountGraphPage } from "./graph-view.ts";
import { SWITCH_TOOL, readSwitchOffer } from "./switch-offer.ts";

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
	ctx.registerView({
		id: GRAPH_VIEW,
		name: "Knowledge graph",
		mount(container, signal) {
			mountGraphPage(ctx, container, signal);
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
