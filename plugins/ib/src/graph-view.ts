import type { PluginButtonProps, PluginFrontendContext, PluginWidgetHandle } from "learnharness-plugin-api";
import type { GraphPage, GraphSubtopic, GraphTopic } from "./graph-page.ts";

export const GRAPH_VIEW = "graph";
export const GRAPH_PAGE = "graph-page";

const STATE_LABELS = { taught: "Taught", shaky: "Shaky", holding: "Holding", solid: "Solid" } as const;
const LEGEND = [["new", "Not started"], ["taught", "Taught"], ["shaky", "Shaky"], ["holding", "Holding"], ["solid", "Solid"]] as const;
const LIST = new Intl.ListFormat("en", { type: "conjunction" });
const SVG = "http://www.w3.org/2000/svg";
/** Events after which a Subtopic's label can change: an answer, or a lesson's merge into the graph. */
const CHANGES = new Set(["turn-settled", "record-changed", "activity-changed", "sources-changed", "chats-changed"]);

type GraphHost = Pick<PluginFrontendContext, "call" | "ui" | "app" | "onAppEvent" | "onResync">;

interface Placed {
	readonly subtopic: GraphSubtopic;
	readonly topic: GraphTopic;
	/** What students see: "Accounting · Working capital". */
	readonly name: string;
	readonly node: HTMLLIElement;
	readonly open: HTMLButtonElement;
}

function el<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
	const node = parent.ownerDocument.createElement(tag);
	node.className = className;
	if (text !== undefined) node.textContent = text;
	parent.append(node);
	return node;
}

function curve(a: DOMRect, b: DOMRect, origin: DOMRect): string {
	const ax = a.left + a.width / 2 - origin.left, ay = a.top + a.height / 2 - origin.top;
	const bx = b.left + b.width / 2 - origin.left, by = b.top + b.height / 2 - origin.top;
	if (Math.abs(ay - by) < 4) {
		const bow = Math.min(64, 18 + Math.abs(bx - ax) / 6);
		return `M${ax} ${ay}Q${(ax + bx) / 2} ${ay - bow} ${bx} ${by}`;
	}
	const my = (ay + by) / 2;
	return `M${ax} ${ay}C${ax} ${my} ${bx} ${my} ${bx} ${by}`;
}

/**
 * The knowledge graph page: every Subtopic by Topic, gray until something on
 * it is taught or answered, with the prerequisite edges behind. Tapping one
 * shows its label, its history, Practice this and Learn this; several can be
 * selected and practiced together.
 */
export function mountGraphPage(ctx: GraphHost, container: HTMLElement, signal: AbortSignal): void {
	const root = el(container, "div", "ib-graph");
	root.dataset.testid = "graph-page";
	el(root, "p", "ib-graph-lead", "Every Subtopic in the curriculum. Gray ones you haven't started yet, and each one lights up as you show you understand it.");
	const legend = el(root, "ul", "ib-graph-legend");
	legend.setAttribute("aria-label", "Labels");
	for (const [state, label] of LEGEND) {
		const item = el(legend, "li", "ib-graph-legend-item");
		el(item, "span", "ib-graph-swatch").dataset.state = state;
		item.append(label);
	}
	const map = el(root, "div", "ib-graph-map");
	const lines = root.ownerDocument.createElementNS(SVG, "svg");
	lines.classList.add("ib-graph-edges");
	lines.setAttribute("aria-hidden", "true");
	map.append(lines);
	const status = el(map, "p", "ib-graph-status", "Loading your knowledge graph…");
	status.setAttribute("role", "status");

	const dock = el(root, "div", "ib-graph-dock");
	const detail = el(dock, "section", "ib-graph-detail");
	detail.id = `ib-graph-detail-${Math.random().toString(36).slice(2)}`;
	detail.dataset.testid = "graph-detail";
	detail.setAttribute("aria-live", "polite");
	detail.hidden = true;
	const title = el(detail, "h3", "ib-graph-detail-title");
	const label = el(detail, "p", "ib-graph-detail-label");
	label.dataset.testid = "graph-detail-label";
	const history = el(detail, "p", "ib-graph-detail-history");
	history.dataset.testid = "graph-detail-history";
	const actions = el(detail, "div", "ib-graph-actions");
	const selection = el(dock, "div", "ib-graph-selection");
	selection.dataset.testid = "graph-selection";
	selection.hidden = true;
	const count = el(selection, "span", "ib-graph-selection-count");
	const choices = el(selection, "div", "ib-graph-actions");
	const failure = el(dock, "p", "ib-graph-error");
	failure.dataset.testid = "graph-error";
	failure.setAttribute("role", "alert");
	failure.hidden = true;

	const button = (parent: HTMLElement, testid: string, props: PluginButtonProps): PluginWidgetHandle<PluginButtonProps> => {
		const slot = el(parent, "span", "ib-graph-button");
		slot.dataset.testid = testid;
		return ctx.ui.mountButton(slot, props, { signal });
	};
	const practiceOne = button(actions, "graph-practice", { label: "Practice this", size: "sm", onClick: () => {} });
	const learnOne = button(actions, "graph-learn", { label: "Learn this", size: "sm", variant: "outline", onClick: () => {} });
	const practiceChosen = button(choices, "graph-practice-selected", { label: "Practice these", size: "sm", onClick: () => {} });
	button(choices, "graph-clear", { label: "Clear", size: "sm", variant: "ghost", onClick: () => { selected.clear(); for (const box of map.querySelectorAll<HTMLInputElement>(".ib-graph-check")) box.checked = false; refresh(); } });

	let page: GraphPage | null = null;
	let placed = new Map<string, Placed>();
	let focused: string | null = null;
	const selected = new Set<string>();
	let opening = false;

	const fail = (error: unknown, fallback: string) => {
		failure.textContent = error instanceof Error && error.message ? error.message : fallback;
		failure.hidden = false;
	};
	async function practice(chosen: readonly Placed[]) {
		if (opening) return;
		opening = true;
		failure.hidden = true;
		refresh();
		const topics = new Set(chosen.map(c => c.topic.id));
		try {
			await ctx.app.openPractice({
				title: LIST.format(chosen.map(c => c.name)),
				subtopics: chosen.map(c => c.subtopic.id),
				...(topics.size === 1 ? { topic: chosen[0]!.topic.id } : {}),
			});
		} catch (error) {
			if (signal.aborted) return;
			opening = false;
			fail(error, "Practice couldn't start. Try again.");
			refresh();
		}
	}
	function learn(target: Placed) {
		failure.hidden = true;
		try { ctx.app.openNewSession({ topic: target.topic.id, propositions: target.subtopic.ideas, label: target.name }); }
		catch (error) { fail(error, "Learn couldn't start. Try again."); }
	}

	function refresh() {
		const shown = focused ? placed.get(focused) : undefined;
		detail.hidden = !shown;
		for (const { subtopic, node, open } of placed.values()) {
			const on = subtopic.id === focused;
			node.classList.toggle("is-focused", on);
			open.setAttribute("aria-expanded", String(on));
			node.classList.toggle("is-linked", !!focused && !on && !!page?.edges.some(e => (e.from === focused && e.to === subtopic.id) || (e.to === focused && e.from === subtopic.id)));
		}
		for (const path of lines.querySelectorAll<SVGPathElement>("path")) {
			const touches = !!focused && (path.dataset.from === focused || path.dataset.to === focused);
			path.classList.toggle("is-on", touches);
			path.classList.toggle("is-off", !!focused && !touches);
		}
		if (shown) {
			const { subtopic } = shown;
			title.textContent = shown.name;
			label.textContent = subtopic.state ? STATE_LABELS[subtopic.state] : "Not started";
			label.dataset.state = subtopic.state ?? "new";
			history.textContent = subtopic.history ?? "No cards answered yet";
			practiceOne.update({ disabled: opening || !subtopic.cards, title: subtopic.cards ? undefined : "No cards on this Subtopic yet", onClick: () => practice([shown]) });
			learnOne.update({ disabled: !subtopic.ideas.length, onClick: () => learn(shown) });
		}
		const chosen = [...selected].flatMap(id => placed.get(id) ?? []);
		selection.hidden = !chosen.length;
		count.textContent = `${chosen.length} ${chosen.length === 1 ? "Subtopic" : "Subtopics"} selected`;
		practiceChosen.update({ label: chosen.length === 1 ? "Practice this" : "Practice these", disabled: opening || !chosen.some(c => c.subtopic.cards), onClick: () => practice(chosen) });
	}

	let frame = 0;
	function drawEdges() {
		frame = 0;
		lines.replaceChildren();
		if (!page) return;
		const origin = map.getBoundingClientRect();
		lines.setAttribute("viewBox", `0 0 ${origin.width} ${origin.height}`);
		const boxes = new Map([...placed].map(([id, p]) => [id, p.node.getBoundingClientRect()]));
		for (const { from, to } of page.edges) {
			const a = boxes.get(from), b = boxes.get(to);
			if (!a || !b) continue;
			const path = root.ownerDocument.createElementNS(SVG, "path");
			path.classList.add("ib-graph-edge");
			if (placed.get(from)!.subtopic.state && placed.get(to)!.subtopic.state) path.classList.add("is-lit");
			path.dataset.from = from;
			path.dataset.to = to;
			path.setAttribute("d", curve(a, b, origin));
			lines.append(path);
		}
		refresh();
	}
	const scheduleEdges = () => { if (!frame && !signal.aborted) frame = requestAnimationFrame(drawEdges); };

	function draw(next: GraphPage) {
		page = next;
		for (const section of map.querySelectorAll(".ib-graph-topic")) section.remove();
		placed = new Map();
		status.hidden = next.topics.length > 0;
		if (!next.topics.length) status.textContent = "There is no Curriculum Graph to draw yet.";
		for (const topic of next.topics) {
			const section = el(map, "section", "ib-graph-topic");
			section.dataset.topic = topic.id;
			el(section, "h2", "ib-graph-topic-title", topic.label);
			const row = el(section, "ul", "ib-graph-row");
			row.setAttribute("aria-label", topic.label);
			for (const subtopic of topic.subtopics) {
				const name = `${topic.label} · ${subtopic.label}`;
				const node = el(row, "li", "ib-graph-node");
				node.dataset.testid = "graph-subtopic";
				node.dataset.subtopic = subtopic.id;
				node.dataset.state = subtopic.state ?? "new";
				const check = el(node, "input", "ib-graph-check");
				check.type = "checkbox";
				check.dataset.testid = "graph-select";
				check.setAttribute("aria-label", `Select ${name}`);
				check.checked = selected.has(subtopic.id);
				check.addEventListener("change", () => { if (check.checked) selected.add(subtopic.id); else selected.delete(subtopic.id); refresh(); }, { signal });
				const open = el(node, "button", "ib-graph-open");
				open.type = "button";
				open.dataset.testid = "graph-open";
				open.setAttribute("aria-controls", detail.id);
				el(open, "span", "ib-graph-name", subtopic.label);
				if (subtopic.state) el(open, "span", "ib-graph-state", STATE_LABELS[subtopic.state]);
				open.addEventListener("click", event => {
					focused = focused === subtopic.id ? null : subtopic.id;
					failure.hidden = true;
					refresh();
					// Enter and Space click with detail 0: take the keyboard on to this Subtopic's actions once they repaint.
					if (focused && event.detail === 0) requestAnimationFrame(() => { if (focused === subtopic.id) actions.querySelector<HTMLElement>("button:enabled")?.focus(); });
				}, { signal });
				placed.set(subtopic.id, { subtopic, topic, name, node, open });
			}
		}
		for (const id of selected) if (!placed.has(id)) selected.delete(id);
		if (focused && !placed.has(focused)) focused = null;
		drawEdges();
		root.dataset.ready = "true";
	}

	let reads = 0;
	async function load() {
		const read = ++reads;
		try {
			const next = await ctx.call<GraphPage>(GRAPH_PAGE);
			if (!signal.aborted && read === reads) draw(next);
		} catch (error) {
			if (signal.aborted || read !== reads) return;
			status.hidden = false;
			status.textContent = "Your knowledge graph couldn't load. Reload the page to try again.";
			console.warn("[ib] The graph page could not load:", error);
		}
	}

	root.addEventListener("keydown", event => {
		if (event.key !== "Escape" || !focused) return;
		const open = placed.get(focused)?.open;
		focused = null;
		refresh();
		open?.focus();
	}, { signal });
	const resized = new ResizeObserver(scheduleEdges);
	resized.observe(map);
	const unsubscribe = ctx.onAppEvent(event => { if (CHANGES.has(event.type)) void load(); });
	const unresync = ctx.onResync(() => void load());
	signal.addEventListener("abort", () => { resized.disconnect(); unsubscribe(); unresync(); cancelAnimationFrame(frame); }, { once: true });
	void load();
}
