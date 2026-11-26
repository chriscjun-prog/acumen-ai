import * as z from "zod";
import "./zod-messages.ts";
import { EVENTS, isEventId, type EventId } from "./events.ts";
import { add, complete, type Statements } from "./statements.ts";

export const MAX_YEARS = 10;
export const MAX_EVENTS = 50;

export interface ScenarioEvent {
	readonly event: EventId;
	/** Always positive. The event's ID says which way it moves the statements. */
	readonly amount: number;
	/** 1 for the first year. Events are in year order. */
	readonly year: number;
}
export interface Scenario {
	/** A fraction: 0.25 for 25%. */
	readonly taxRate: number;
	readonly events: readonly ScenarioEvent[];
}

export interface Refusal {
	/** Where in the Scenario, such as `events.2.amount`. */
	readonly path: string;
	readonly message: string;
	/** Set when the refusal is for an event the library does not have. */
	readonly unknownEvent?: string;
}
export type ScenarioParse =
	| { readonly ok: true; readonly scenario: Scenario }
	| { readonly ok: false; readonly refusals: readonly Refusal[] };

const scenarioSchema = z.strictObject({
	taxRate: z.number().min(0).lt(1, "must be a fraction below 1, such as 0.25 for 25%"),
	events: z.array(z.strictObject({
		event: z.string(),
		amount: z.number().positive(),
		year: z.int().min(1).max(MAX_YEARS),
	})).min(1).max(MAX_EVENTS),
});

/** Parse a Scenario from the tutor. An event the library does not have is refused, never improvised. */
export function parseScenario(raw: unknown): ScenarioParse {
	const parsed = scenarioSchema.safeParse(raw);
	if (!parsed.success) return { ok: false, refusals: parsed.error.issues.map(i => ({ path: i.path.join("."), message: i.message })) };
	const refusals: Refusal[] = [];
	parsed.data.events.forEach(({ event, year }, i) => {
		if (!isEventId(event)) refusals.push({ path: `events.${i}.event`, unknownEvent: event, message: `"${event}" is not in the Accounting Event library. Known events: ${Object.keys(EVENTS).join(", ")}` });
		const previous = parsed.data.events[i - 1];
		if (previous && year < previous.year) refusals.push({ path: `events.${i}.year`, message: `year ${year} comes after year ${previous.year}; list events in year order` });
	});
	return refusals.length ? { ok: false, refusals } : { ok: true, scenario: parsed.data as Scenario };
}

export interface Step {
	readonly event: ScenarioEvent;
	/** What this event alone changed, in its year. */
	readonly change: Statements;
	/**
	 * Every year column so far, after this event; index 0 is year 1. Income and
	 * cash flow lines are that year's flows. The balance sheet is the change
	 * since the Scenario began, at that year's end.
	 */
	readonly years: readonly Statements[];
}

const NOTHING = complete({}, 0);

/** Apply a Scenario one event at a time, computing every line of every year from the event library. */
export function applyScenario(scenario: Scenario): readonly Step[] {
	const years: Statements[] = [];
	return scenario.events.map(event => {
		const change = complete(EVENTS[event.event].rule(event.amount), scenario.taxRate);
		while (years.length < event.year) years.push({ ...NOTHING, balance: years.at(-1)?.balance ?? NOTHING.balance });
		years[event.year - 1] = add(years[event.year - 1]!, change);
		return { event, change, years: [...years] };
	});
}
