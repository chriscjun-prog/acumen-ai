# IB charts

Acumen's IB chart engine. It starts with the Accounting Event engine behind the
Statement Flow ([ADR 0003](../../docs/adr/0003-statement-flow-uses-a-coded-event-library.md)).
Terms are defined in [GLOSSARY.md](../../GLOSSARY.md).

This package is not a Core plugin yet. The Statement Flow renderer (BUILD-PLAN S2)
adds its manifest, its tutor tool and its entry in `core-plugins.json`.

## The event library is a draft

> **Draft, awaiting banker review.** The 11 Accounting Events in `src/events.ts`
> follow standard three-statement accounting. No banker has checked them yet, so
> nothing here is a reviewed answer. The full library (40–60 events) comes from the
> Accounting Event library lane in the build plan.

Each event's rule names only its own entries. The engine adds the links every event
shares, written once in `src/statements.ts`: income tax, net income on the cash flow
statement, cash on the balance sheet, and net income into retained earnings.

Assumptions every rule shares:

- Income tax is the Scenario's tax rate times the change in pre-tax income, paid in
  cash. A loss gives a tax saving. A non-deductible event will need a new rule.
- Values are changes since the Scenario began, not balances. Expenses are positive
  amounts, cash flow lines are signed cash effects, and balance sheet lines are
  signed balance changes.
- Values are not rounded. The renderer rounds for display.

## Scenarios

The tutor writes a Scenario. Code computes every line, and a Scenario with an event
the library does not have is refused, not improvised.

```json
{ "taxRate": 0.25, "events": [{ "event": "depreciation", "amount": 10, "year": 1 }] }
```

- `taxRate` is a fraction below 1: 0.25 for 25%.
- `amount` is positive. The event says which way it moves the statements.
- `year` runs from 1 to 10, and events are listed in year order.

`parseScenario` checks a Scenario and returns its refusals. `applyScenario` returns
one step per event: what that event changed, and every year column after it. Income
statement and cash flow lines are each year's flows. The balance sheet is the change
since the Scenario began, at each year's end. `TEMPLATE` lists every line in display
order.

## Build and run

`npm run build` bundles `src/` into `dist/engine.cjs`. The engine uses no Node or
browser API, so the renderer can run it on either side. The build fails on a Node
import, and `npm run typecheck` fails on a Node or browser global.

`scripts/run-scenario.mjs` applies a Scenario file with the built engine and prints
the lines each event moved, whether the balance sheet balances, and the key totals
for each year. It exits 2 when the Scenario is refused and 1 when a balance sheet is
off. To review every rule at once, run it on `examples/every-event.json`:

```sh
npm run build
node scripts/run-scenario.mjs examples/every-event.json
```

`examples/d-and-a.json` is the build plan's example, and
`examples/debt-funded-capex.json` is a two-year Scenario.
