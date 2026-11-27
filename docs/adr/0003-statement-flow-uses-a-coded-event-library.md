# The Statement Flow applies a coded Accounting Event library; the model never writes entries

The Statement Flow could let the model write journal entries, with code checking only that the balance sheet balances. Instead, every Accounting Event (D&A, inventory purchase, debt issuance, deferred tax, goodwill impairment, and so on) has fixed rules written in code and reviewed once by a banker. The tutor picks only the events, amounts and assumptions, and plugin code computes every line. An entry can balance and still be wrong, so a balance check alone would let wrong accounting through looking correct. An event that isn't in the library is refused, not improvised.

## Consequences

- The library has to cover the interview canon from launch, about 40–60 events. Missing events show up as refusals, not as wrong pictures.
- The full statement template has every line any event can touch. Each step shows only the lines that changed plus the section totals, with a Show all lines toggle. Since 2026-11-27 a total appears only after its section: after each of the cash flow statement's three sections, under assets, liabilities and equity on the balance sheet, and at pre-tax income and net income on the income statement.
- Scenarios are sequences of events, shown side by side by year, so complex questions stay correct without new rules.
