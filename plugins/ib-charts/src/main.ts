import type { PluginCodeBlockProps, PluginFrontendModule } from "learnharness-plugin-api";
import { balances, describeEvent, formatChange, formatRate, moved, NAMES, readScenario, shownLines, value } from "./flow.ts";
import { STATEMENTS } from "./statements.ts";

export const activate: PluginFrontendModule["activate"] = ctx =>
	ctx.registerCodeBlock({ language: "statement-flow", mount: mountStatementFlow });

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

/** One Scenario, opened on its last event. The student steps back and forth and can show every line. */
export function mountStatementFlow(container: HTMLElement, block: Pick<PluginCodeBlockProps, "source" | "incomplete">): () => void {
	const root = el("div", "statement-flow");
	root.dataset.testid = "statement-flow";
	const dispose = () => root.remove();
	if (block.incomplete) {
		root.append(el("p", "statement-flow__pending", "Opening the Statement Flow…"));
		container.append(root);
		return dispose;
	}
	const { taxRate, steps } = readScenario(block.source);
	let at = steps.length - 1;
	let showAll = false;

	const status = el("p", "statement-flow__status");
	status.dataset.testid = "statement-flow-step";
	const title = el("p", "statement-flow__event");
	title.dataset.testid = "statement-flow-event";
	const about = el("p", "statement-flow__about");
	const button = (label: string, testid: string, onClick: () => void) => {
		const node = el("button", "statement-flow__button", label);
		node.type = "button";
		node.dataset.testid = testid;
		node.addEventListener("click", onClick);
		return node;
	};
	const previous = button("Previous", "statement-flow-previous", () => { at--; render(); });
	const next = button("Next", "statement-flow-next", () => { at++; render(); });
	const toggle = button("Show all lines", "statement-flow-show-all", () => { showAll = !showAll; render(); });
	const controls = el("div", "statement-flow__controls");
	if (steps.length > 1) controls.append(previous, next);
	controls.append(toggle);
	const head = el("div", "statement-flow__head");
	const heading = el("div");
	heading.append(status, title, about);
	head.append(heading, controls);
	const table = el("table", "statement-flow__table");
	const scroll = el("div", "statement-flow__scroll");
	scroll.append(table);
	const note = el("p", "statement-flow__note", "Figures are changes from before the Scenario began.");
	const balance = el("p", "statement-flow__balance");
	balance.dataset.testid = "statement-flow-balance";
	root.append(head, scroll, note, balance);

	function render() {
		const step = steps[at]!;
		const event = describeEvent(step.event);
		status.textContent = `Statement Flow · Step ${at + 1} of ${steps.length} · Tax rate ${formatRate(taxRate)}`;
		title.textContent = event.title;
		about.textContent = event.about;
		previous.disabled = at === 0;
		next.disabled = at === steps.length - 1;
		toggle.setAttribute("aria-pressed", String(showAll));
		table.replaceChildren(...STATEMENTS.map(statement => {
			const body = el("tbody");
			const header = el("tr", "statement-flow__statement");
			header.append(el("th", undefined, NAMES[statement]), ...step.years.map((_, y) => el("th", undefined, `Year ${y + 1}`)));
			body.append(header);
			for (const line of shownLines(step, statement, showAll)) {
				const row = el("tr", line.kind === "total" ? "statement-flow__total" : undefined);
				row.dataset.line = `${statement}.${line.id}`;
				const label = el("th", undefined, line.label);
				label.scope = "row";
				row.append(label, ...step.years.map((year, y) => {
					const cell = el("td", undefined, formatChange(value(year, statement, line.id)));
					if (y === step.event.year - 1 && moved(value(step.change, statement, line.id))) cell.dataset.changed = "";
					return cell;
				}));
				body.append(row);
			}
			return body;
		}));
		const off = step.years.findIndex(year => !balances(year));
		balance.textContent = off < 0
			? "The balance sheet balances: total assets equal total liabilities and equity."
			: `The balance sheet does not balance in year ${off + 1}.`;
		balance.classList.toggle("statement-flow__balance--off", off >= 0);
	}
	render();
	container.append(root);
	return dispose;
}
