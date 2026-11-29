import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseHTML } from "linkedom";
import type { GraphPage } from "../plugins/ib/src/graph-page.ts";
import { GRAPH_PAGE, mountGraphPage } from "../plugins/ib/src/graph-view.ts";

const page = {
	topics: [
		{ id: "accounting", label: "Accounting", subtopics: [
			{ id: "accounting.wc", label: "Working capital", state: "shaky", history: "0 right, 1 missed · today", cards: 3, ideas: ["wc-1", "wc-2"] },
			{ id: "accounting.tax", label: "Taxes", state: null, history: null, cards: 0, ideas: ["tax-1"] },
		] },
		{ id: "dcf", label: "DCF", subtopics: [
			{ id: "dcf.wacc", label: "WACC", state: "holding", history: "2 right, 0 missed · 3 days ago", cards: 4, ideas: ["wacc-1"] },
		] },
	],
	edges: [{ from: "accounting.tax", to: "dcf.wacc" }],
} as unknown as GraphPage;

type Props = { label: string; disabled?: boolean; onClick: () => void };
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

async function mount(openPractice: (options: unknown) => Promise<void> = async () => {}, serve: () => Promise<GraphPage> = async () => page) {
	const { document, window } = parseHTML("<body><main></main></body>");
	Object.assign(globalThis, {
		ResizeObserver: class { observe() {} disconnect() {} },
		requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
		cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
	});
	const container = document.querySelector("main") as unknown as HTMLElement;
	const calls: string[] = [], practiced: unknown[] = [], learned: unknown[] = [];
	const listeners: ((event: { type: string }) => void)[] = [];
	const ctx = {
		call: async (operation: string) => { calls.push(operation); return serve(); },
		onAppEvent: (listener: (event: { type: string }) => void) => { listeners.push(listener); return () => {}; },
		onResync: () => () => {},
		ui: {
			mountButton(slot: HTMLElement, props: Props) {
				const button = slot.ownerDocument.createElement("button");
				let current = props;
				const paint = () => { button.textContent = current.label; button.toggleAttribute("disabled", !!current.disabled); };
				paint();
				button.addEventListener("click", () => { if (!current.disabled) current.onClick(); });
				slot.append(button);
				return { update(next: Partial<Props>) { current = { ...current, ...next }; paint(); }, dispose() {} };
			},
		},
		app: {
			openPractice: (options: unknown) => { practiced.push(options); return openPractice(options); },
			openNewSession: (options: unknown) => { learned.push(options); },
		},
	};
	mountGraphPage(ctx as never, container, new AbortController().signal);
	await tick(); await tick();
	const $ = (selector: string) => container.querySelector(selector) as unknown as HTMLElement & { click(): void };
	const node = (id: string) => $(`[data-subtopic="${id}"]`);
	const press = (testid: string) => $(`[data-testid="${testid}"] button`).click();
	const select = (id: string) => {
		const box = node(id).querySelector("input") as unknown as HTMLInputElement;
		box.checked = !box.checked;
		box.dispatchEvent(new window.Event("change"));
	};
	const emit = (type: string) => { for (const listener of listeners) listener({ type }); };
	return { window, container, $, node, press, select, calls, practiced, learned, emit };
}

describe("the graph page view", () => {
	it("draws every Subtopic by Topic, gray until it has a label, with the prerequisite edges", async () => {
		const view = await mount();
		assert.deepEqual(view.calls, [GRAPH_PAGE]);
		assert.equal(view.$('[data-testid="graph-page"]').dataset.ready, "true");
		assert.deepEqual([...view.container.querySelectorAll(".ib-graph-topic-title")].map(h => h.textContent), ["Accounting", "DCF"]);
		assert.deepEqual([...view.container.querySelectorAll('[data-testid="graph-subtopic"]')].map(n => [n.getAttribute("data-subtopic"), n.getAttribute("data-state"), n.textContent]), [
			["accounting.wc", "shaky", "Working capitalShaky"],
			["accounting.tax", "new", "Taxes"],
			["dcf.wacc", "holding", "WACCHolding"],
		]);
		assert.deepEqual([...view.container.querySelectorAll("path")].map(p => [p.getAttribute("data-from"), p.getAttribute("data-to")]), [["accounting.tax", "dcf.wacc"]]);
		assert.equal(view.$('[data-testid="graph-detail"]').hidden, true, "nothing is open until a tap");
	});

	it("a tap shows the label and history, and Practice this and Learn this open that Subtopic, never naming an Idea", async () => {
		const view = await mount();
		(view.node("accounting.wc").querySelector("button") as unknown as { click(): void }).click();
		assert.equal(view.$('[data-testid="graph-detail"]').hidden, false);
		assert.equal(view.$(".ib-graph-detail-title").textContent, "Accounting · Working capital");
		assert.equal(view.$('[data-testid="graph-detail-label"]').textContent, "Shaky");
		assert.equal(view.$('[data-testid="graph-detail-history"]').textContent, "0 right, 1 missed · today");
		view.press("graph-practice");
		assert.deepEqual(view.practiced, [{ title: "Accounting · Working capital", subtopics: ["accounting.wc"], topic: "accounting" }]);
		view.press("graph-learn");
		assert.deepEqual(view.learned, [{ topic: "accounting", propositions: ["wc-1", "wc-2"], label: "Accounting · Working capital" }]);
		assert.ok(!view.container.textContent!.includes("wc-1"), "Idea IDs never show");
	});

	it("an untouched Subtopic reads Not started, and one with no cards cannot be practiced", async () => {
		const view = await mount();
		(view.node("accounting.tax").querySelector("button") as unknown as { click(): void }).click();
		assert.equal(view.$('[data-testid="graph-detail-label"]').textContent, "Not started");
		assert.equal(view.$('[data-testid="graph-detail-history"]').textContent, "No cards answered yet");
		assert.ok(view.$('[data-testid="graph-practice"] button').hasAttribute("disabled"));
		assert.ok(view.node("dcf.wacc").classList.contains("is-linked"), "its prerequisite edge lights the Subtopic it leads to");
	});

	it("several selected Subtopics practice together, across Topics", async () => {
		const view = await mount();
		assert.equal(view.$('[data-testid="graph-selection"]').hidden, true);
		view.select("accounting.wc");
		assert.equal(view.$('[data-testid="graph-practice-selected"] button').textContent, "Practice this");
		view.select("dcf.wacc");
		assert.equal(view.$(".ib-graph-selection-count").textContent, "2 Subtopics selected");
		view.press("graph-practice-selected");
		assert.deepEqual(view.practiced, [{ title: "Accounting · Working capital and DCF · WACC", subtopics: ["accounting.wc", "dcf.wacc"] }]);
		view.press("graph-clear");
		assert.equal(view.$('[data-testid="graph-selection"]').hidden, true);
	});

	it("redraws when a lesson's merge or a session change lands while the page is open", async () => {
		let served = page;
		const view = await mount(undefined, async () => served);
		const taught = { ...page, topics: page.topics.map(topic => ({ ...topic, subtopics: topic.subtopics.map(s => s.id === "accounting.tax" ? { ...s, state: "taught" } : s) })) } as GraphPage;
		for (const type of ["activity-changed", "sources-changed", "chats-changed"]) {
			served = type === "chats-changed" ? taught : page;
			view.emit(type);
			await tick(); await tick();
		}
		assert.equal(view.calls.length, 4, "each event reads the page again");
		assert.equal(view.node("accounting.tax").dataset.state, "taught");
	});

	it("draws the newest read when an older one answers last", async () => {
		const pending: ((value: GraphPage) => void)[] = [];
		let first = true;
		const view = await mount(undefined, () => first ? (first = false, Promise.resolve(page)) : new Promise<GraphPage>(resolve => pending.push(resolve)));
		const solid = { ...page, topics: page.topics.map(topic => ({ ...topic, subtopics: topic.subtopics.map(s => s.id === "accounting.wc" ? { ...s, state: "solid" } : s) })) } as GraphPage;
		view.emit("record-changed");
		view.emit("record-changed");
		pending[1]!(solid);
		await tick();
		pending[0]!(page);
		await tick();
		assert.equal(view.node("accounting.wc").dataset.state, "solid");
	});

	it("a refused start shows why and lets the student try again", async () => {
		const view = await mount(async () => { throw new Error("Subtopics narrow a Practice session's deck"); });
		view.select("accounting.wc");
		view.press("graph-practice-selected");
		await tick();
		assert.equal(view.$('[data-testid="graph-error"]').hidden, false);
		assert.equal(view.$('[data-testid="graph-error"]').textContent, "Subtopics narrow a Practice session's deck");
		assert.ok(!view.$('[data-testid="graph-practice-selected"] button').hasAttribute("disabled"));
	});

	it("Enter on a Subtopic takes the keyboard to its first action, Escape brings it back, and a tap leaves focus put", async () => {
		const view = await mount();
		const focused: unknown[] = [];
		view.window.HTMLElement.prototype.focus = function () { focused.push(this); };
		const open = (id: string, detail: number) => view.node(id).querySelector("button")!.dispatchEvent(Object.assign(new view.window.Event("click"), { detail }));
		open("accounting.wc", 0);
		await tick();
		assert.equal(focused.at(-1), view.$('[data-testid="graph-practice"] button'), "Practice this, on a Subtopic with cards");
		open("accounting.tax", 0);
		await tick();
		assert.equal(focused.at(-1), view.$('[data-testid="graph-learn"] button'), "Learn this, when there are no cards to practice");
		view.$('[data-testid="graph-learn"] button').dispatchEvent(Object.assign(new view.window.Event("keydown", { bubbles: true }), { key: "Escape" }));
		assert.equal(focused.at(-1), view.node("accounting.tax").querySelector("button"));
		assert.equal(view.$('[data-testid="graph-detail"]').hidden, true);
		const before = focused.length;
		open("dcf.wacc", 1);
		await tick();
		assert.equal(view.$('[data-testid="graph-detail"]').hidden, false);
		assert.equal(focused.length, before, "a tap does not move focus");
	});
});
