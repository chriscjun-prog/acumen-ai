import type { Entries } from "./statements.ts";

interface EventSpec {
	/** Shown on the event's step, such as "D&A". */
	readonly label: string;
	/** What happened and what the rule assumes, for the tutor and the reviewer. */
	readonly description: string;
	/**
	 * The event's entries for a positive amount. The engine adds income tax at
	 * the Scenario's rate, net income, the cash change and retained earnings.
	 */
	readonly rule: (amount: number) => Entries;
}

/**
 * The Accounting Event library. DRAFT: these rules follow standard
 * three-statement accounting and have not had their banker review yet.
 */
export const EVENTS = {
	depreciation: {
		label: "D&A",
		description: "Depreciation of PP&E. Non-cash and tax-deductible.",
		rule: a => ({ income: { "d-and-a": a }, cashFlow: { "d-and-a": a }, balance: { ppe: -a } }),
	},
	"interest-expense": {
		label: "Interest expense",
		description: "Interest on debt, paid in cash. Tax-deductible.",
		rule: a => ({ income: { "interest-expense": a } }),
	},
	"stock-based-compensation": {
		label: "Stock-based compensation",
		description: "Employees paid in new shares. Non-cash and tax-deductible.",
		rule: a => ({ income: { "operating-expenses": a }, cashFlow: { "stock-based-compensation": a }, balance: { "common-stock": a } }),
	},
	"revenue-on-credit": {
		label: "Revenue on credit",
		description: "Revenue earned and billed but not yet collected. Tax on it is paid in cash.",
		rule: a => ({ income: { revenue: a }, cashFlow: { "accounts-receivable": -a }, balance: { "accounts-receivable": a } }),
	},
	"receivable-collected": {
		label: "Receivable collected",
		description: "Cash collected on revenue already recorded.",
		rule: a => ({ cashFlow: { "accounts-receivable": a }, balance: { "accounts-receivable": -a } }),
	},
	"inventory-purchased": {
		label: "Inventory purchased",
		description: "Inventory bought with cash. Not an expense until it is sold.",
		rule: a => ({ cashFlow: { inventory: -a }, balance: { inventory: a } }),
	},
	capex: {
		label: "Capex",
		description: "PP&E bought with cash. Expensed later through D&A.",
		rule: a => ({ cashFlow: { capex: -a }, balance: { ppe: a } }),
	},
	"debt-issued": {
		label: "Debt issued",
		description: "New debt raised for cash.",
		rule: a => ({ cashFlow: { "debt-issued": a }, balance: { debt: a } }),
	},
	"debt-repaid": {
		label: "Debt repaid",
		description: "Debt principal paid back in cash.",
		rule: a => ({ cashFlow: { "debt-repaid": -a }, balance: { debt: -a } }),
	},
	"equity-issued": {
		label: "Equity issued",
		description: "New shares sold for cash.",
		rule: a => ({ cashFlow: { "equity-issued": a }, balance: { "common-stock": a } }),
	},
	"dividends-paid": {
		label: "Dividends paid",
		description: "Cash dividends to shareholders. Not an expense.",
		rule: a => ({ cashFlow: { dividends: -a }, balance: { "retained-earnings": -a } }),
	},
} satisfies Record<string, EventSpec>;

export type EventId = keyof typeof EVENTS;

export function isEventId(value: string): value is EventId {
	return Object.hasOwn(EVENTS, value);
}
