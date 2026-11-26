import { EVENTS } from "./events.ts";
import { applyScenario, parseScenario, type Step } from "./scenario.ts";
import { TEMPLATE, type Statement, type Statements } from "./statements.ts";

export const NAMES: { readonly [S in Statement]: string } = {
	income: "Income statement",
	cashFlow: "Cash flow statement",
	balance: "Balance sheet",
};

/** Every step shows these lines, changed or not (ADR 0003). */
export const KEY_TOTALS: { readonly [S in Statement]: readonly string[] } = {
	income: ["net-income"],
	cashFlow: ["net-change-in-cash"],
	balance: ["total-assets", "total-liabilities-and-equity"],
};

export interface Line {
	readonly id: string;
	readonly label: string;
	readonly kind: "input" | "linked" | "total";
}

/** The engine does not round, so a value this close to zero is unchanged. */
export const moved = (value: number): boolean => Math.abs(value) > 1e-9;

export const value = (statements: Statements, statement: Statement, id: string): number =>
	(statements[statement] as Readonly<Record<string, number>>)[id]!;

/** The lines a step shows: the ones its event changed, plus the key totals. */
export function shownLines(step: Step, statement: Statement, showAll: boolean): readonly Line[] {
	return (TEMPLATE[statement] as readonly Line[]).filter(line =>
		showAll || moved(value(step.change, statement, line.id)) || KEY_TOTALS[statement].includes(line.id));
}

export const balances = (year: Statements): boolean =>
	!moved(year.balance["total-assets"] - year.balance["total-liabilities-and-equity"]);

const changeFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, signDisplay: "exceptZero" });
const amountFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const rateFormat = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 });

export const formatChange = (n: number): string => changeFormat.format(moved(n) ? n : 0);
export const formatRate = (rate: number): string => rateFormat.format(rate);

export function describeEvent({ event, amount, year }: Step["event"]): { title: string; about: string } {
	return { title: `${EVENTS[event].label}: ${amountFormat.format(amount)} in year ${year}`, about: EVENTS[event].description };
}

/** Parse the tutor's fence. Throws a message the student can read when the Scenario is refused. */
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
