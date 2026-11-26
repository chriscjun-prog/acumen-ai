/** The three statements, in the order an Accounting Event flows through them. */
export const STATEMENTS = ["income", "cashFlow", "balance"] as const;
export type Statement = (typeof STATEMENTS)[number];

interface LineSpec {
	readonly id: string;
	readonly label: string;
	/**
	 * Accounting Events write `input` lines. A `linked` line comes from another
	 * statement (see `LINKS`). A `total` sums the lines that roll into it.
	 */
	readonly kind: "input" | "linked" | "total";
	/** The total this line rolls into. Expense lines subtract (`sign: -1`). */
	readonly into?: string;
	readonly sign?: -1;
}

/**
 * Every line any Accounting Event can touch, in display order. Values are
 * changes since the Scenario began. Expenses are positive amounts (D&A up 10
 * is `+10`); cash flow lines are signed cash effects; balance sheet lines are
 * signed balance changes. A line rolls into a total listed below it.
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

/** A value for every line of all three statements. */
export type Statements = { readonly [S in Statement]: Readonly<Record<LineId<S>, number>> };
/** What one Accounting Event writes: input lines only. `complete` fills in the rest. */
export type Entries = { readonly [S in Statement]?: Readonly<Partial<Record<InputLineId<S>, number>>> };

type Links = { readonly [S in Statement]: Readonly<Partial<Record<LineId<S>, (done: Statements, taxRate: number) => number>>> };
/**
 * How the three statements tie together. Lines are computed top to bottom,
 * statement by statement, so a link reads only lines above it. Retained
 * earnings also takes entries, such as dividends.
 */
const LINKS: Links = {
	income: { "income-tax": (done, taxRate) => taxRate * done.income["pretax-income"] },
	cashFlow: { "net-income": done => done.income["net-income"] },
	balance: { cash: done => done.cashFlow["net-change-in-cash"], "retained-earnings": done => done.income["net-income"] },
};

/** Every line's value from an event's entries: its own entries, then links, then totals. */
export function complete(entries: Entries, taxRate: number): Statements {
	const zeros = (s: Statement) => Object.fromEntries(TEMPLATE[s].map(line => [line.id, 0]));
	const done: Record<Statement, Record<string, number>> = { income: zeros("income"), cashFlow: zeros("cashFlow"), balance: zeros("balance") };
	for (const statement of STATEMENTS) {
		const values = done[statement], own: Partial<Record<string, number>> = entries[statement] ?? {};
		const links: Partial<Record<string, (done: Statements, taxRate: number) => number>> = LINKS[statement];
		for (const line of TEMPLATE[statement] as readonly LineSpec[]) {
			values[line.id]! += (own[line.id] ?? 0) + (links[line.id]?.(done as Statements, taxRate) ?? 0);
			if (line.into) values[line.into]! += (line.sign ?? 1) * values[line.id]!;
		}
	}
	return done as Statements;
}

/** Line-by-line sum of two sets of statements. */
export function add(a: Statements, b: Statements): Statements {
	const sum = (s: Statement) => Object.fromEntries(Object.keys(a[s]).map(id => [id, a[s][id as never] + b[s][id as never]]));
	return { income: sum("income"), cashFlow: sum("cashFlow"), balance: sum("balance") } as Statements;
}
