import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { EVENTS, type EventId } from "../plugins/ib-charts/src/events.ts";
import { applyScenario, MAX_EVENTS, MAX_YEARS, parseScenario, type Scenario } from "../plugins/ib-charts/src/scenario.ts";
import { STATEMENTS, type Statements } from "../plugins/ib-charts/src/statements.ts";

type Moved = Partial<Record<keyof Statements, Record<string, number>>>;
/** The lines that changed, by statement. */
function moved(statements: Statements): Moved {
	return Object.fromEntries(STATEMENTS
		.map(s => [s, Object.fromEntries(Object.entries(statements[s]).filter(([, value]) => value !== 0))] as const)
		.filter(([, lines]) => Object.keys(lines).length));
}
function assertBalanced(statements: Statements, where: string) {
	const { "total-assets": assets, "total-liabilities-and-equity": claims } = statements.balance;
	assert.ok(Math.abs(assets - claims) < 1e-9, `${where}: total assets ${assets} but total liabilities and equity ${claims}`);
}
function parsed(raw: unknown): Scenario {
	const result = parseScenario(raw);
	assert.ok(result.ok, JSON.stringify(result));
	return result.scenario;
}

// Standard three-statement answers for each event at $10 and a 25% tax rate, worked by hand.
const ANSWER_KEY: Record<EventId, Moved> = {
	depreciation: {
		income: { "d-and-a": 10, "operating-income": -10, "pretax-income": -10, "income-tax": -2.5, "net-income": -7.5 },
		cashFlow: { "net-income": -7.5, "d-and-a": 10, operating: 2.5, "net-change-in-cash": 2.5 },
		balance: { cash: 2.5, ppe: -10, "total-assets": -7.5, "retained-earnings": -7.5, "total-equity": -7.5, "total-liabilities-and-equity": -7.5 },
	},
	"interest-expense": {
		income: { "interest-expense": 10, "pretax-income": -10, "income-tax": -2.5, "net-income": -7.5 },
		cashFlow: { "net-income": -7.5, operating: -7.5, "net-change-in-cash": -7.5 },
		balance: { cash: -7.5, "total-assets": -7.5, "retained-earnings": -7.5, "total-equity": -7.5, "total-liabilities-and-equity": -7.5 },
	},
	"stock-based-compensation": {
		income: { "operating-expenses": 10, "operating-income": -10, "pretax-income": -10, "income-tax": -2.5, "net-income": -7.5 },
		cashFlow: { "net-income": -7.5, "stock-based-compensation": 10, operating: 2.5, "net-change-in-cash": 2.5 },
		balance: { cash: 2.5, "total-assets": 2.5, "common-stock": 10, "retained-earnings": -7.5, "total-equity": 2.5, "total-liabilities-and-equity": 2.5 },
	},
	"revenue-on-credit": {
		income: { revenue: 10, "operating-income": 10, "pretax-income": 10, "income-tax": 2.5, "net-income": 7.5 },
		cashFlow: { "net-income": 7.5, "accounts-receivable": -10, operating: -2.5, "net-change-in-cash": -2.5 },
		balance: { cash: -2.5, "accounts-receivable": 10, "total-assets": 7.5, "retained-earnings": 7.5, "total-equity": 7.5, "total-liabilities-and-equity": 7.5 },
	},
	"receivable-collected": {
		cashFlow: { "accounts-receivable": 10, operating: 10, "net-change-in-cash": 10 },
		balance: { cash: 10, "accounts-receivable": -10 },
	},
	"inventory-purchased": {
		cashFlow: { inventory: -10, operating: -10, "net-change-in-cash": -10 },
		balance: { cash: -10, inventory: 10 },
	},
	capex: {
		cashFlow: { capex: -10, investing: -10, "net-change-in-cash": -10 },
		balance: { cash: -10, ppe: 10 },
	},
	"debt-issued": {
		cashFlow: { "debt-issued": 10, financing: 10, "net-change-in-cash": 10 },
		balance: { cash: 10, "total-assets": 10, debt: 10, "total-liabilities": 10, "total-liabilities-and-equity": 10 },
	},
	"debt-repaid": {
		cashFlow: { "debt-repaid": -10, financing: -10, "net-change-in-cash": -10 },
		balance: { cash: -10, "total-assets": -10, debt: -10, "total-liabilities": -10, "total-liabilities-and-equity": -10 },
	},
	"equity-issued": {
		cashFlow: { "equity-issued": 10, financing: 10, "net-change-in-cash": 10 },
		balance: { cash: 10, "total-assets": 10, "common-stock": 10, "total-equity": 10, "total-liabilities-and-equity": 10 },
	},
	"dividends-paid": {
		cashFlow: { dividends: -10, financing: -10, "net-change-in-cash": -10 },
		balance: { cash: -10, "total-assets": -10, "retained-earnings": -10, "total-equity": -10, "total-liabilities-and-equity": -10 },
	},
};

const single = (event: string, amount = 10, taxRate = 0.25) => ({ taxRate, events: [{ event, amount, year: 1 }] });

test("D&A up $10 at a 25% tax rate moves every line correctly, and the balance sheet balances", () => {
	const [step] = applyScenario(parsed(single("depreciation")));
	assert.deepEqual(moved(step!.change), ANSWER_KEY.depreciation);
	assert.deepEqual(step!.years, [step!.change]);
	assertBalanced(step!.change, "D&A");
});

test("each event moves exactly the lines in its answer key", () => {
	for (const event of Object.keys(EVENTS)) {
		const [step] = applyScenario(parsed(single(event)));
		assert.deepEqual(moved(step!.change), ANSWER_KEY[event as EventId], event);
	}
});

test("every event leaves the balance sheet balanced at any amount and tax rate", () => {
	for (const event of Object.keys(EVENTS)) for (const amount of [0.01, 7, 100, 12345.67]) for (const taxRate of [0, 0.21, 0.25, 0.35, 0.4]) {
		const [step] = applyScenario(parsed(single(event, amount, taxRate)));
		assertBalanced(step!.change, `${event} ${amount} at ${taxRate}`);
		assert.ok(Math.abs(step!.change.balance.cash - step!.change.cashFlow["net-change-in-cash"]) < 1e-9, `${event}: cash ties to the cash flow statement`);
	}
});

test("a multi-year Scenario adds a column per year and carries the balance sheet forward", () => {
	const events = [
		["debt-issued", 100, 1], ["capex", 100, 1], ["depreciation", 10, 1], ["interest-expense", 5, 1],
		["depreciation", 10, 2], ["interest-expense", 5, 2], ["debt-repaid", 50, 2],
	].map(([event, amount, year]) => ({ event, amount, year }));
	const steps = applyScenario(parsed({ taxRate: 0.25, events }));
	assert.deepEqual(steps.map(s => s.years.length), [1, 1, 1, 1, 2, 2, 2]);
	for (const [i, step] of steps.entries()) step.years.forEach((year, y) => assertBalanced(year, `step ${i + 1}, year ${y + 1}`));
	const income = { "d-and-a": 10, "operating-income": -10, "interest-expense": 5, "pretax-income": -15, "income-tax": -3.75, "net-income": -11.25 };
	const [year1, year2] = steps.at(-1)!.years;
	assert.deepEqual(moved(year1!), {
		income,
		cashFlow: { "net-income": -11.25, "d-and-a": 10, operating: -1.25, capex: -100, investing: -100, "debt-issued": 100, financing: 100, "net-change-in-cash": -1.25 },
		balance: { cash: -1.25, ppe: 90, "total-assets": 88.75, debt: 100, "total-liabilities": 100, "retained-earnings": -11.25, "total-equity": -11.25, "total-liabilities-and-equity": 88.75 },
	});
	assert.deepEqual(moved(year2!), {
		income,
		cashFlow: { "net-income": -11.25, "d-and-a": 10, operating: -1.25, "debt-repaid": -50, financing: -50, "net-change-in-cash": -51.25 },
		balance: { cash: -52.5, ppe: 80, "total-assets": 27.5, debt: 50, "total-liabilities": 50, "retained-earnings": -22.5, "total-equity": -22.5, "total-liabilities-and-equity": 27.5 },
	});
	assert.deepEqual(steps[3]!.years[0], year1, "year 2 events leave year 1 alone");
});

test("a year with no events carries the balance sheet and has no flows", () => {
	const steps = applyScenario(parsed({ taxRate: 0.25, events: [{ event: "debt-issued", amount: 10, year: 1 }, { event: "capex", amount: 10, year: 3 }] }));
	const [, year2, year3] = steps[1]!.years;
	assert.deepEqual(moved(year2!), { balance: { cash: 10, "total-assets": 10, debt: 10, "total-liabilities": 10, "total-liabilities-and-equity": 10 } });
	assert.deepEqual(moved(year3!).balance, { ppe: 10, "total-assets": 10, debt: 10, "total-liabilities": 10, "total-liabilities-and-equity": 10 });
});

test("an unknown event is refused, never improvised, and the whole Scenario with it", () => {
	for (const event of ["goodwill-impairment", "Depreciation", "toString", "__proto__"]) {
		const result = parseScenario({ taxRate: 0.25, events: [{ event: "capex", amount: 10, year: 1 }, { event, amount: 10, year: 1 }] });
		assert.equal(result.ok, false, event);
		assert.deepEqual(!result.ok && result.refusals.map(r => [r.path, r.unknownEvent]), [["events.1.event", event]]);
	}
});

test("a malformed Scenario is refused", () => {
	const ok = { taxRate: 0.25, events: [{ event: "capex", amount: 10, year: 1 }] };
	const withEvent = (fields: object) => ({ ...ok, events: [{ ...ok.events[0], ...fields }] });
	assert.equal(parseScenario(ok).ok, true);
	assert.equal(parseScenario(withEvent({ year: MAX_YEARS })).ok, true);
	assert.equal(parseScenario({ ...ok, events: Array(MAX_EVENTS).fill(ok.events[0]) }).ok, true);
	for (const bad of [
		{ ...ok, taxRate: 25 },
		{ ...ok, taxRate: 1 },
		{ ...ok, taxRate: -0.1 },
		{ events: ok.events },
		{ ...ok, events: [] },
		{ ...ok, events: Array(MAX_EVENTS + 1).fill(ok.events[0]) },
		{ ...ok, extra: true },
		withEvent({ amount: 0 }),
		withEvent({ amount: -10 }),
		withEvent({ amount: "10" }),
		withEvent({ year: 0 }),
		withEvent({ year: MAX_YEARS + 1 }),
		withEvent({ year: 1.5 }),
		withEvent({ taxRate: 0.3 }),
		{ ...ok, events: [{ event: "capex", amount: 10, year: 2 }, { event: "capex", amount: 10, year: 1 }] },
		null, [], "capex",
	]) {
		const result = parseScenario(bad);
		assert.equal(result.ok, false, JSON.stringify(bad));
		assert.ok(!result.ok && result.refusals.length && result.refusals.every(r => r.unknownEvent === undefined && r.message), JSON.stringify(result));
	}
});

test("the bundled engine computes the same steps and keeps readable refusals", async t => {
	const plugin = path.join(import.meta.dirname, "..", "plugins", "ib-charts");
	const { build } = createRequire(path.join(plugin, "package.json"))("esbuild") as typeof import("esbuild");
	const out = await build({ absWorkingDir: plugin, entryPoints: ["src/index.ts"], bundle: true, minify: true, format: "cjs", platform: "neutral", target: "es2022", write: false });
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "ib-charts-bundle-")); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	const bundle = path.join(root, "engine.cjs");
	fs.writeFileSync(bundle, out.outputFiles[0]!.text);
	const good = single("depreciation"), bad = { taxRate: 25, events: [{ event: "capex", amount: -1, year: 1 }] };
	// A fresh process: zod keeps its message config on globalThis, which this process already set.
	const run = spawnSync(process.execPath, ["-e", "const e = require(process.argv[1]), [good, bad] = JSON.parse(process.argv[2]); process.stdout.write(JSON.stringify([e.applyScenario(e.parseScenario(good).scenario), e.parseScenario(bad)]))", bundle, JSON.stringify([good, bad])], { encoding: "utf8" });
	assert.equal(run.status, 0, run.stderr);
	assert.deepEqual(JSON.parse(run.stdout), JSON.parse(JSON.stringify([applyScenario(parsed(good)), parseScenario(bad)])));
});
