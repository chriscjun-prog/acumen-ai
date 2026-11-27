import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import type { PluginBackendContext, PluginInstructions } from "../src/core/plugins.ts";
import { activate } from "../plugins/ib-charts/src/backend.ts";
import { EVENTS } from "../plugins/ib-charts/src/events.ts";
import { readScenario, shownLines } from "../plugins/ib-charts/src/flow.ts";
import { mountStatementFlow } from "../plugins/ib-charts/src/main.ts";
import { applyScenario, parseScenario, type Scenario, type Step } from "../plugins/ib-charts/src/scenario.ts";
import { complete, STATEMENTS, TEMPLATE } from "../plugins/ib-charts/src/statements.ts";

const DEBT_FUNDED_CAPEX = { taxRate: 0.25, events: [{ event: "debt-issued", amount: 100, year: 1 }, { event: "capex", amount: 100, year: 1 }] };

function steps(raw: unknown): readonly Step[] {
	const parsed = parseScenario(raw);
	assert.ok(parsed.ok, JSON.stringify(parsed));
	return applyScenario(parsed.scenario as Scenario);
}
const ids = (step: Step, showAll = false) =>
	Object.fromEntries(STATEMENTS.map(statement => [statement, shownLines(step, statement, showAll).map(line => line.id)]));

const CLOSES_NO_SECTION = ["operating-income", "net-change-in-cash", "total-liabilities-and-equity"];

test("a step shows the lines its event changed, each under its section's subtotal, in template order", () => {
	const [, capex] = steps(DEBT_FUNDED_CAPEX);
	assert.deepEqual(ids(capex!), {
		income: ["pretax-income", "net-income"],
		cashFlow: ["operating", "capex", "investing", "financing"],
		balance: ["cash", "ppe", "total-assets", "total-liabilities", "total-equity"],
	});
});

test("Show all lines shows every line, and still no total that closes no section", () => {
	const [, capex] = steps(DEBT_FUNDED_CAPEX);
	assert.deepEqual(ids(capex!, true), Object.fromEntries(STATEMENTS.map(s => [s, TEMPLATE[s].map(line => line.id).filter(id => !CLOSES_NO_SECTION.includes(id))])));
});

test("a change under 1e-9 counts as unchanged, leaving only the section subtotals", () => {
	const [step] = steps(DEBT_FUNDED_CAPEX);
	const tiny = { ...step!, change: complete({ cashFlow: { capex: -1e-10 }, balance: { ppe: 1e-10 } }, 0.25) };
	assert.deepEqual(ids(tiny), {
		income: ["pretax-income", "net-income"],
		cashFlow: ["operating", "investing", "financing"],
		balance: ["total-assets", "total-liabilities", "total-equity"],
	});
});

function mount(scenario: unknown, incomplete = false) {
	const { document } = parseHTML("<html><body><div></div></body></html>");
	Object.assign(globalThis, { document });
	const container = document.querySelector("div")!;
	const dispose = mountStatementFlow(container as unknown as HTMLElement, { source: JSON.stringify(scenario), incomplete });
	const text = (testid: string) => container.querySelector(`[data-testid="${testid}"]`)?.textContent ?? "";
	const click = (testid: string) => (container.querySelector(`[data-testid="${testid}"]`) as unknown as HTMLButtonElement).click();
	const rows = () => [...container.querySelectorAll("tr[data-line]")].map(row => [row.getAttribute("data-line"), ...[...row.querySelectorAll("td")].map(cell => cell.textContent + (cell.hasAttribute("data-changed") ? "*" : ""))].join(" "));
	return { container, dispose, text, click, rows };
}

test("the Statement Flow opens on the last event and steps back and forth one event at a time", () => {
	const flow = mount(DEBT_FUNDED_CAPEX);
	assert.equal(flow.text("statement-flow-step"), "Statement Flow · Step 2 of 2 · Tax rate 25%");
	assert.equal(flow.text("statement-flow-event"), "Capex: 100 in year 1");
	assert.deepEqual(flow.rows(), [
		"income.pretax-income 0", "income.net-income 0",
		"cashFlow.operating 0", "cashFlow.capex -100*", "cashFlow.investing -100*", "cashFlow.financing +100",
		"balance.cash 0*", "balance.ppe +100*", "balance.total-assets +100", "balance.total-liabilities +100", "balance.total-equity 0",
	]);
	assert.match(flow.text("statement-flow-balance"), /^The balance sheet balances/);
	flow.click("statement-flow-previous");
	assert.equal(flow.text("statement-flow-event"), "Debt issued: 100 in year 1");
	assert.ok(flow.rows().includes("cashFlow.debt-issued +100*"));
	assert.ok(!flow.rows().some(row => row.startsWith("cashFlow.capex")), "capex is not shown before its step");
	assert.equal((flow.container.querySelector('[data-testid="statement-flow-previous"]') as unknown as HTMLButtonElement).disabled, true);
	flow.click("statement-flow-next");
	assert.equal(flow.text("statement-flow-event"), "Capex: 100 in year 1");
	flow.click("statement-flow-show-all");
	assert.equal(flow.rows().length, STATEMENTS.reduce((n, s) => n + TEMPLATE[s].length, 0) - CLOSES_NO_SECTION.length);
	assert.ok(flow.rows().includes("balance.debt +100"), "an unchanged line shows its value without the change mark");
	flow.dispose();
	assert.equal(flow.container.childElementCount, 0);
});

test("a multi-year Scenario shows a column per year, marking only the event's year", () => {
	const flow = mount({ taxRate: 0.25, events: [{ event: "debt-issued", amount: 100, year: 1 }, { event: "debt-repaid", amount: 40, year: 2 }] });
	assert.deepEqual([...flow.container.querySelectorAll("tbody:first-child th")].map(th => th.textContent).slice(0, 3), ["Income statement", "Year 1", "Year 2"]);
	assert.ok(flow.rows().includes("balance.cash +100 +60*"));
	assert.ok(flow.rows().includes("cashFlow.debt-repaid 0 -40*"));
	assert.ok(flow.rows().includes("cashFlow.financing +100 -40*"), "cash flow columns are each year's change");
	assert.match(flow.container.textContent ?? "", /cash flow figures are each year's change\. Balance sheet figures are the change since the Scenario began\./);
});

test("the figures a step shows add up, with no rounding gap between a total and its parts", () => {
	const flow = mount({ taxRate: 0.21, events: [{ event: "debt-issued", amount: 100, year: 1 }, { event: "interest-expense", amount: 12.5, year: 1 }] });
	const shown = Object.fromEntries(flow.rows().map(row => row.replaceAll("*", "").split(" ")).map(([line, figure]) => [line, Number(figure)]));
	assert.equal(shown["balance.total-assets"], shown["balance.total-liabilities"]! + shown["balance.total-equity"]!);
	assert.equal(shown["income.net-income"], shown["income.pretax-income"]! - shown["income.income-tax"]!);
	assert.match(flow.text("statement-flow-balance"), /^The balance sheet balances/);
});

test("a total too large to compute never shows as balanced", () => {
	const flow = mount({ taxRate: 0.25, events: [{ event: "debt-issued", amount: 1e308, year: 1 }, { event: "debt-issued", amount: 1e308, year: 1 }] });
	assert.equal(flow.text("statement-flow-balance"), "The balance sheet does not balance in year 1.");
});

test("a single event has no step buttons, and a refused Scenario throws a reason the student can read", () => {
	const flow = mount({ taxRate: 0.25, events: [{ event: "depreciation", amount: 10, year: 1 }] });
	assert.equal(flow.text("statement-flow-step"), "Statement Flow · Step 1 of 1 · Tax rate 25%");
	assert.equal(flow.container.querySelector('[data-testid="statement-flow-next"]'), null);
	assert.deepEqual(flow.rows(), [
		"income.d-and-a +10*", "income.pretax-income -10*", "income.income-tax -2.5*", "income.net-income -7.5*",
		"cashFlow.net-income -7.5*", "cashFlow.d-and-a +10*", "cashFlow.operating +2.5*", "cashFlow.investing 0", "cashFlow.financing 0",
		"balance.cash +2.5*", "balance.ppe -10*", "balance.total-assets -7.5*", "balance.total-liabilities 0", "balance.retained-earnings -7.5*", "balance.total-equity -7.5*",
	]);
	assert.throws(() => mount({ taxRate: 0.25, events: [{ event: "goodwill-impairment", amount: 10, year: 1 }] }),
		/^Error: The Statement Flow refused this Scenario\. "goodwill-impairment" is not in the Accounting Event library\.$/);
	assert.throws(() => mount("not json"), /refused this Scenario\. Scenario: /);
	assert.throws(() => readScenario("{\"taxRate\": 0.25,"), /needs a Scenario written as JSON/);
	assert.match(mount({}, true).container.textContent ?? "", /Opening the Statement Flow/);
});

test("only the tutor is told how to open it: the teacher one event per check, the Practitioner after the answer", async () => {
	const registered: PluginInstructions[] = [];
	const ctx = { registerInstructions: (contribution: PluginInstructions) => { registered.push(contribution); return () => {}; } } as unknown as PluginBackendContext;
	await activate(ctx);
	assert.deepEqual(registered.map(r => r.agents), [["teacher"], ["practice"]]);
	for (const { text } of registered) for (const id of Object.keys(EVENTS)) assert.ok(text.includes(`\`${id}\``), `instructions list ${id}`);
	assert.match(registered[0]!.text, /one Accounting Event per reasoning step/);
	assert.match(registered[0]!.text, /check that event with your check tool, `quiz` or `explain` under Free recall \(type `check`\)/);
	assert.match(registered[1]!.text, /only as the reveal, in your reply after `conclude`/);
});
