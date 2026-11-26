// Apply a Scenario file with the built engine (dist/engine.cjs) and print what each
// event changed. Exits 2 when the Scenario is refused, 1 when a balance sheet is off.
// Usage: npm run build && node scripts/run-scenario.mjs examples/d-and-a.json
import fs from "node:fs";
import { createRequire } from "node:module";

const { applyScenario, EVENTS, parseScenario, STATEMENTS, TEMPLATE } = createRequire(import.meta.url)("../dist/engine.cjs");
const NAMES = { income: "Income statement", cashFlow: "Cash flow statement", balance: "Balance sheet" };
const KEY_TOTALS = [["income", "net-income"], ["cashFlow", "net-change-in-cash"], ["balance", "total-assets"], ["balance", "total-liabilities-and-equity"]];
const moved = value => Math.abs(value) > 1e-9;
const money = value => (moved(value) ? (value < 0 ? "-" : "+") + Math.abs(value).toFixed(2) : "0.00").padStart(12);
const label = (statement, id) => TEMPLATE[statement].find(line => line.id === id).label;

if (!process.argv[2]) { console.error("Usage: node scripts/run-scenario.mjs <scenario.json>"); process.exit(64); }
const parsed = parseScenario(JSON.parse(fs.readFileSync(process.argv[2], "utf8")));
if (!parsed.ok) {
	for (const refusal of parsed.refusals) console.log(`Refused ${refusal.path || "Scenario"}: ${refusal.message}`);
	process.exit(2);
}
console.log(`Tax rate ${+(parsed.scenario.taxRate * 100).toFixed(4)}%`);
const steps = applyScenario(parsed.scenario);
let unbalanced = 0;
for (const [i, step] of steps.entries()) {
	const { event, amount, year } = step.event;
	console.log(`\nStep ${i + 1}. ${EVENTS[event].label} of ${amount}, year ${year} (${event})`);
	for (const statement of STATEMENTS) {
		const lines = TEMPLATE[statement].filter(line => moved(step.change[statement][line.id]));
		if (!lines.length) continue;
		console.log(`  ${NAMES[statement]}`);
		for (const line of lines) console.log(`    ${line.label.padEnd(30)}${money(step.change[statement][line.id])}`);
	}
	const { "total-assets": assets, "total-liabilities-and-equity": claims } = step.years[year - 1].balance;
	const balanced = !moved(assets - claims);
	if (!balanced) unbalanced++;
	console.log(`  Year ${year} balance sheet ${balanced ? "balances" : "DOES NOT BALANCE"}: total assets ${money(assets).trim()}, total liabilities and equity ${money(claims).trim()}`);
}
const years = steps.at(-1).years;
console.log(`\n${"After the last step".padEnd(34)}${years.map((_, y) => `Year ${y + 1}`.padStart(12)).join("")}`);
for (const [statement, id] of KEY_TOTALS) console.log(`  ${label(statement, id).padEnd(32)}${years.map(year => money(year[statement][id])).join("")}`);
process.exitCode = unbalanced ? 1 : 0;
