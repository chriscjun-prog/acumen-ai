import { EVENTS } from "./events.ts";
import { applyScenario, parseScenario, type Step } from "./scenario.ts";
import { TEMPLATE, type LineId, type Statement, type Statements } from "./statements.ts";

export const NAMES: { readonly [S in Statement]: string } = {
	income: "Income statement",
	cashFlow: "Cash flow statement",
	balance: "Balance sheet",
};

const SECTION_TOTALS = {
	income: ["pretax-income", "net-income"],
	cashFlow: ["operating", "investing", "financing"],
	balance: ["total-assets", "total-liabilities", "total-equity"],
} as const satisfies { readonly [S in Statement]: readonly LineId<S>[] };

export interface Line {
	readonly id: string;
	readonly label: string;
	readonly kind: "input" | "linked" | "total";
}

const ROUNDING_NOISE = 1e-9;
export const moved = (value: number): boolean => !(Math.abs(value) <= ROUNDING_NOISE);

export const value = (statements: Statements, statement: Statement, id: string): number =>
	(statements[statement] as Readonly<Record<string, number>>)[id]!;

export function shownLines(step: Step, statement: Statement, showAll: boolean): readonly Line[] {
	return (TEMPLATE[statement] as readonly Line[]).filter(line => line.kind === "total"
		? (SECTION_TOTALS[statement] as readonly string[]).includes(line.id)
		: showAll || moved(value(step.change, statement, line.id)));
}

export const balances = (year: Statements): boolean =>
	!moved(year.balance["total-assets"] - year.balance["total-liabilities-and-equity"]);

const changeFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4, signDisplay: "exceptZero" });
const amountFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });
const rateFormat = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 });

export const formatChange = (n: number): string => changeFormat.format(moved(n) ? n : 0);
export const formatRate = (rate: number): string => rateFormat.format(rate);

export function describeEvent({ event, amount, year }: Step["event"]): { title: string; about: string } {
	return { title: `${EVENTS[event].label}: ${amountFormat.format(amount)} in year ${year}`, about: EVENTS[event].description };
}

export function readScenario(source: string): { taxRate: number; steps: readonly Step[] } {
	let raw: unknown;
	try { raw = JSON.parse(source); }
	catch { throw new Error("The Statement Flow needs a Scenario written as JSON."); }
	const parsed = parseScenario(raw);
	if (!parsed.ok) {
		const reasons = parsed.refusals.map(r => r.unknownEvent === undefined
			? `${r.path || "Scenario"}: ${r.message}`
			: `"${r.unknownEvent}" is not in the Accounting Event library`);
		throw new Error(`The Statement Flow refused this Scenario. ${reasons.join("; ")}.`);
	}
	return { taxRate: parsed.scenario.taxRate, steps: applyScenario(parsed.scenario) };
}
