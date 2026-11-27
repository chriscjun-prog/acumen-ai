#!/usr/bin/env node
// Add a Curriculum Graph source and one teach session's links to a golden-seed data dir:
//   node .claude/skills/verify-acumen/scripts/seed-curriculum.mjs <data dir>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CURRICULUM_SOURCE = "src_curriculum";
export const TEACH_CHAT = "chat_mv27rrra_feff23b6";

const proposition = (id, name, statement) => ({ id, name, statement });
export const UNTAUGHT = [
	proposition("n_c0000000a001", "Depreciation tax shield", "Depreciation is tax-deductible, so each dollar of depreciation lowers taxes by the tax rate."),
	proposition("n_c0000000a002", "Accrual accounting", "Accrual accounting records revenue when it is earned and expenses when they are incurred, not when cash moves."),
	proposition("n_c0000000a003", "Enterprise value", "Enterprise value is the value of a company's operations to all capital providers: equity value plus net debt."),
	proposition("n_c0000000a004", "WACC", "The weighted average cost of capital blends the costs of debt after tax and of equity by their market weights."),
	proposition("n_c0000000a005", "Unlevered free cash flow", "Unlevered free cash flow is the cash a business generates before any payment to its capital providers."),
	proposition("n_c0000000a006", "LBO return drivers", "LBO returns come from EBITDA growth, multiple expansion and debt paydown."),
];
export const TAUGHT = [
	proposition("n_c0000000b001", "Depreciation lowers net income", "A rise in depreciation lowers net income by the expense less its tax saving."),
	proposition("n_c0000000b002", "Cash flow starts from net income", "The cash flow statement starts from net income and adds back non-cash expenses."),
	proposition("n_c0000000b003", "Working capital", "Net working capital is current operating assets less current operating liabilities."),
];

const DELIVERED_AT = "2026-09-01T00:00:00.000Z";
const TAUGHT_AT = "2026-10-10T10:23:02.643Z";

export function seedCurriculum(dataDir, untaught = UNTAUGHT, taught = TAUGHT) {
	const graph = path.join(dataDir, "graph");
	const sourcesFile = path.join(graph, "sources.json");
	const sources = JSON.parse(fs.readFileSync(sourcesFile, "utf8"));
	if (sources[CURRICULUM_SOURCE]) throw new Error(`${sourcesFile} already has ${CURRICULUM_SOURCE}`);
	sources[CURRICULUM_SOURCE] = { id: CURRICULUM_SOURCE, filePath: "IB curriculum", importedAt: DELIVERED_AT };
	fs.writeFileSync(sourcesFile, JSON.stringify(sources, null, "\t"));
	const line = (p, chatId, createdAt) => JSON.stringify({ ...p, aliases: [], createdAt, provenance: [{ chatId, messageId: "" }] });
	const deliveryCreateLines = [...untaught, ...taught].map((p) => line(p, CURRICULUM_SOURCE, DELIVERED_AT));
	const teachLinkLines = taught.map((p) => line(p, TEACH_CHAT, TAUGHT_AT));
	fs.appendFileSync(path.join(graph, "nodes.jsonl"), [...deliveryCreateLines, ...teachLinkLines].join("\n") + "\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const dataDir = process.argv[2];
	if (!dataDir) {
		console.error("usage: seed-curriculum.mjs <data dir>");
		process.exit(2);
	}
	seedCurriculum(dataDir);
	console.log(`seeded ${CURRICULUM_SOURCE}: ${UNTAUGHT.length} untaught, ${TAUGHT.length} taught in ${TEACH_CHAT}`);
}
