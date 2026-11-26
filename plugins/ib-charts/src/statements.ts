/** The three statements, in the order an Accounting Event flows through them. */
export const STATEMENTS = ["income", "cashFlow", "balance"] as const;
export type Statement = (typeof STATEMENTS)[number];

interface LineSpec {
	readonly id: string;
	readonly label: string;
	readonly kind: "input" | "linked" | "total";
	readonly into?: string;
	readonly sign?: -1;
}

/**
 * Every line any Accounting Event can touch, in display order. Values are
 * changes since the Scenario began. Expenses are positive amounts (D&A up 10
 * is `+10`); cash flow lines are signed cash effects; balance sheet lines are
 * signed balance changes.
 */
export const TEMPLATE = {
	income: [
		{ id: "revenue", label: "Revenue", kind: "input", into: "operating-income" },
		{ id: "operating-expenses", label: "Operating expenses", kind: "input", into: "operating-income", sign: -1 },
		{ id: "d-and-a", label: "D&A", kind: "input", into: "operating-income", sign: -1 },
		{ id: "operating-income", label: "Operating income", kind: "total", into: "pretax-income" },
		{ id: "interest-expense", label: "Interest expense", kind: "input", into: "pretax-income", sign: -1 },
		{ id: "pretax-income", label: "Pre-tax income", kind: "total", into: "net-income" },
		{ id: "income-tax", label: "Income tax", kind: "linked", into: "net-income", sign: -1 },
		{ id: "net-income", label: "Net income", kind: "total" },
	],
	cashFlow: [
		{ id: "net-income", label: "Net income", kind: "linked", into: "operating" },
		{ id: "d-and-a", label: "D&A", kind: "input", into: "operating" },
		{ id: "stock-based-compensation", label: "Stock-based compensation", kind: "input", into: "operating" },
		{ id: "accounts-receivable", label: "Change in accounts receivable", kind: "input", into: "operating" },
		{ id: "inventory", label: "Change in inventory", kind: "input", into: "operating" },
		{ id: "operating", label: "Cash from operations", kind: "total", into: "net-change-in-cash" },
		{ id: "capex", label: "Capital expenditures", kind: "input", into: "investing" },
		{ id: "investing", label: "Cash from investing", kind: "total", into: "net-change-in-cash" },
		{ id: "debt-issued", label: "Debt issued", kind: "input", into: "financing" },
		{ id: "debt-repaid", label: "Debt repaid", kind: "input", into: "financing" },
		{ id: "equity-issued", label: "Equity issued", kind: "input", into: "financing" },
		{ id: "dividends", label: "Dividends paid", kind: "input", into: "financing" },
		{ id: "financing", label: "Cash from financing", kind: "total", into: "net-change-in-cash" },
		{ id: "net-change-in-cash", label: "Net change in cash", kind: "total" },
	],
	balance: [
		{ id: "cash", label: "Cash", kind: "linked", into: "total-assets" },
		{ id: "accounts-receivable", label: "Accounts receivable", kind: "input", into: "total-assets" },
		{ id: "inventory", label: "Inventory", kind: "input", into: "total-assets" },
		{ id: "ppe", label: "PP&E, net", kind: "input", into: "total-assets" },
		{ id: "total-assets", label: "Total assets", kind: "total" },
		{ id: "debt", label: "Debt", kind: "input", into: "total-liabilities" },
		{ id: "total-liabilities", label: "Total liabilities", kind: "total", into: "total-liabilities-and-equity" },
		{ id: "common-stock", label: "Common stock and APIC", kind: "input", into: "total-equity" },
		{ id: "retained-earnings", label: "Retained earnings", kind: "input", into: "total-equity" },
		{ id: "total-equity", label: "Total equity", kind: "total", into: "total-liabilities-and-equity" },
		{ id: "total-liabilities-and-equity", label: "Total liabilities and equity", kind: "total" },
	],
} as const satisfies Record<Statement, readonly LineSpec[]>;

type Line<S extends Statement> = (typeof TEMPLATE)[S][number];
export type LineId<S extends Statement> = Line<S>["id"];
export type InputLineId<S extends Statement> = Extract<Line<S>, { kind: "input" }>["id"];

export type Statements = { readonly [S in Statement]: Readonly<Record<LineId<S>, number>> };
export type Entries = { readonly [S in Statement]?: Readonly<Partial<Record<InputLineId<S>, number>>> };

type Get = <S extends Statement>(statement: S, id: LineId<S>) => number;
type Link = (get: Get, taxRate: number) => number;
const LINKS: { readonly [S in Statement]: Readonly<Partial<Record<LineId<S>, Link>>> } = {
	income: { "income-tax": (get, taxRate) => taxRate * get("income", "pretax-income") },
	cashFlow: { "net-income": get => get("income", "net-income") },
	balance: { cash: get => get("cashFlow", "net-change-in-cash"), "retained-earnings": get => get("income", "net-income") },
};

export function complete(entries: Entries, taxRate: number): Statements {
	const values: Record<Statement, Record<string, number>> = { income: {}, cashFlow: {}, balance: {} };
	const get = (statement: Statement, id: string): number => values[statement][id] ??=
		((entries[statement] as Readonly<Partial<Record<string, number>>> | undefined)?.[id] ?? 0)
		+ ((LINKS[statement] as Readonly<Partial<Record<string, Link>>>)[id]?.(get as Get, taxRate) ?? 0)
		+ (TEMPLATE[statement] as readonly LineSpec[]).reduce((sum, line) => line.into === id ? sum + (line.sign ?? 1) * get(statement, line.id) : sum, 0);
	const lines = (statement: Statement) => Object.fromEntries(TEMPLATE[statement].map(line => [line.id, get(statement, line.id)]));
	return { income: lines("income"), cashFlow: lines("cashFlow"), balance: lines("balance") } as Statements;
}

export function add(a: Statements, b: Statements): Statements {
	const sum = (x: Record<string, number>, y: Record<string, number>) => Object.fromEntries(Object.entries(x).map(([id, value]) => [id, value + y[id]!]));
	return { income: sum(a.income, b.income), cashFlow: sum(a.cashFlow, b.cashFlow), balance: sum(a.balance, b.balance) } as Statements;
}
