import type { PluginFrontendModule } from "learnharness-plugin-api";
import { SWITCH_TOOL, readSwitchOffer } from "./switch-offer.ts";

/** The Prober's Switch card: Switch opens the other Topic's Learn draft with the goal filled in; Stay hides the offer. */
export const activate: PluginFrontendModule["activate"] = ctx => {
	ctx.registerToolRenderer({
		toolName: SWITCH_TOOL,
		mount(container, tool) {
			const offer = tool.state === "output-available" ? readSwitchOffer(tool.output) : undefined;
			if (!offer) return;
			const doc = container.ownerDocument;
			const card = doc.createElement("div");
			card.dataset.testid = "topic-switch";
			card.setAttribute("role", "group");
			card.setAttribute("aria-label", "Switch Topic");
			card.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:0.5rem;margin:0.5rem 0;padding:0.75rem;border:1px solid var(--border);border-radius:0.75rem;background:var(--card)";
			const lead = doc.createElement("p");
			lead.textContent = `This goal fits ${offer.to.label}.`;
			lead.style.cssText = "margin:0;flex:1 1 12rem;font-size:0.875rem";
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
					go.dispose(); stay.dispose();
					lead.textContent = `Staying in ${offer.from.label}.`;
					actions.remove();
				},
			}, options);
			card.append(lead, actions);
			container.append(card);
			return () => container.replaceChildren();
		},
	});
};
