/**
 * Draft each Topic's dictation key terms from the Question Bank and write
 * them to content/dictation-key-terms.json. Opt-in: CI has no content repo.
 *
 *   LH_CONTENT_DIR="/path/to/content" npx tsx scripts/draft-key-terms.ts
 *
 * A term is an acronym the bank uses (PP&E, WACC, MOIC) or a JARGON word,
 * kept for a Topic when at least two of its items use it. Each Topic keeps
 * its 50 most-used terms. The combined list (Free for all, and any session
 * with no Topic) ranks every kept term by how many bank items use it and
 * stops at 100 terms or at Deepgram's 500-token keyterm limit, whichever
 * comes first. Edit STOP or JARGON and rerun to change the lists.
 */
import fs from "node:fs";
import path from "node:path";
import { loadBank, type BankItem } from "../plugins/ib/src/bank.ts";
import { TOPICS } from "../plugins/ib/src/topics.ts";

const PER_TOPIC = 50;
const COMBINED = 100;
const MIN_ITEMS = 2;
const TOKEN_LIMIT = 500;

/** Left out: bank shorthand that students don't say aloud; acronyms that are
 * also common words, which boosting would wrongly transcribe ("IS" for
 * "is"); and everyday acronyms a general speech model already knows. */
const STOP = new Set([
	"IS", "BS", "SCF", "CFS", "SE", "NI", "RE", "PF", "BV", "TV", "GM", "EqV", "CoD", "PPE", "FY1", "FY2",
	"IT", "US", "AR", "AP", "II", "ABC", "MULTI", "STEP", "McDonald",
	"CEO", "AI", "COVID", "EU",
]);

/** Finance words that a general speech model rarely hears. Phrases made of
 * everyday words, such as "free cash flow", are left out on purpose. */
const JARGON: readonly { term: string; pattern: RegExp }[] = [
	"accretive", "dilutive", "accretion", "unlevered", "levered", "deleveraging", "mezzanine",
	"pari passu", "fulcrum", "debtor-in-possession", "earn-out", "recapitalization", "amortization",
	"perpetuity", "subordinated", "revolver", "Gordon Growth", "treasury stock method", "sum-of-the-parts",
	"cram-down",
].map((term) => ({ term, pattern: new RegExp(`(?<![A-Za-z])${term.replace(/[- ]/g, "[- ]?")}(?![A-Za-z])`, "i") }));

const ACRONYM = /(?<![A-Za-z0-9&])[A-Z][A-Za-z0-9]*(?:[&/][A-Z][A-Za-z0-9]*)*(?![A-Za-z0-9&])/g;
const capitals = (word: string) => word.replace(/[^A-Z]/g, "").length;

/** One acronym as written, to the terms it stands for: plurals become
 * singular, and a ratio splits into its parts unless every part is a single
 * letter (P/E stays, EV/EBITDA becomes EV and EBITDA). */
function acronymTerms(word: string): string[] {
	const singular = word.replace(/(?<=[A-Z])s$/, "");
	const parts = singular.split("/");
	const terms = parts.every((part) => part.length === 1) ? [singular] : parts;
	return terms.filter((term) => capitals(term) >= 2 && !STOP.has(term));
}

function itemTerms(item: BankItem): Set<string> {
	const text = [item.question, item.modelAnswer, ...item.rubric.map((r) => r.point), ...item.commonWrongAnswers.flatMap((w) => [w.answer, w.why])].join("\n");
	const terms = new Set([...text.matchAll(ACRONYM)].flatMap((m) => acronymTerms(m[0])));
	for (const { term, pattern } of JARGON) if (pattern.test(text)) terms.add(term);
	return terms;
}

function countItems(items: readonly BankItem[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const item of items) for (const term of itemTerms(item)) counts.set(term, (counts.get(term) ?? 0) + 1);
	return counts;
}

const ranked = (counts: Map<string, number>, terms: Iterable<string>) =>
	[...terms].sort((a, b) => counts.get(b)! - counts.get(a)! || a.localeCompare(b, "en"));

/** An upper bound on Deepgram's token count: a token covers at least one
 * byte of ASCII text, plus one separator per term. */
const tokenBound = (terms: readonly string[]) => terms.reduce((sum, term) => sum + Buffer.byteLength(term) + 1, 0);

function main() {
	const directory = process.env.LH_CONTENT_DIR;
	if (!directory) {
		console.error("Set LH_CONTENT_DIR to the content checkout (the folder that holds bank/).");
		process.exit(2);
	}
	const bank = loadBank(directory);
	if (bank.rejects.length) console.warn(`${bank.rejects.length} rejected item(s) left out; run scripts/check-bank.ts`);
	const bankCounts = countItems(bank.items);

	const topics: Record<string, string[]> = {};
	const report: string[] = [];
	for (const topic of TOPICS.topics) {
		const items = bank.items.filter((item) => item.topic === topic.id);
		const counts = countItems(items);
		const kept = ranked(counts, [...counts.keys()].filter((term) => counts.get(term)! >= MIN_ITEMS));
		const list = kept.slice(0, PER_TOPIC);
		if (!list.length) throw new Error(`no key terms for ${topic.id}`);
		topics[topic.id] = list;
		report.push(`${topic.id} (${items.length} items, ${kept.length} recurring, kept ${list.length}): ${list.map((t) => `${t} ${counts.get(t)}`).join(", ")}`);
		if (kept.length > PER_TOPIC) report.push(`  cut: ${kept.slice(PER_TOPIC).map((t) => `${t} ${counts.get(t)}`).join(", ")}`);
	}

	const union = ranked(bankCounts, new Set(Object.values(topics).flat()));
	const combined: string[] = [];
	for (const term of union) {
		if (combined.length === COMBINED || tokenBound([...combined, term]) > TOKEN_LIMIT) break;
		combined.push(term);
	}
	report.push(`combined (${union.length} distinct, kept ${combined.length}, token bound ${tokenBound(combined)}): ${combined.map((t) => `${t} ${bankCounts.get(t)}`).join(", ")}`);
	report.push(`  cut: ${union.slice(combined.length).map((t) => `${t} ${bankCounts.get(t)}`).join(", ")}`);

	const line = (terms: readonly string[]) => JSON.stringify(terms).replaceAll('","', '", "');
	const out = [
		"{",
		`  "status": "draft",`,
		`  "note": "Drafted by scripts/draft-key-terms.ts from ${bank.items.length} Question Bank items. Not reviewed yet.",`,
		`  "topics": {`,
		Object.entries(topics).map(([id, terms]) => `    ${JSON.stringify(id)}: ${line(terms)}`).join(",\n"),
		"  },",
		`  "combined": ${line(combined)}`,
		"}",
		"",
	].join("\n");
	fs.writeFileSync(path.join(import.meta.dirname, "..", "content", "dictation-key-terms.json"), out);
	console.log(report.join("\n"));
}

main();
