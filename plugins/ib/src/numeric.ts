import type { NumericAnswer, NumericAnswers, NumericUnit } from "./bank.ts";

export interface QuoteEntry {
	readonly quote: string;
	readonly negative: boolean;
}

export type Unclear =
	| "no quote"
	| "not in message"
	| "cut"
	| "no number"
	| "several numbers";

export type Grade =
	| { readonly status: "right" | "wrong"; readonly given: number }
	| { readonly status: "wrong"; readonly why: "wrong unit" }
	| { readonly status: "unclear"; readonly why: Unclear };

type WrittenUnit = Exclude<NumericUnit, "none"> | "bps" | "¢" | "months";

interface Written {
	readonly size: number;
	readonly unit: WrittenUnit | null;
	readonly scale: number | null;
	readonly decimal: boolean;
	readonly at: number;
	readonly end: number;
}

export function normalize(text: string): string {
	return text.normalize("NFKC")
		.replace(/[\u2010-\u2013\u2212\uFE63\uFF0D]/g, "-")
		.replace(/[\u2018\u2019\u201B\u2032]/g, "'")
		.replace(/[\u201C\u201D\u201F\u2033]/g, "\"")
		.replace(/\s+/g, run => run.includes("\n") ? "\n" : " ")
		.trim()
		.toLowerCase();
}

const SCALES: ReadonlyArray<readonly [RegExp, number]> = [
	[/^(?:k|thousands?)$/i, 1e3],
	[/^(?:m|mm|mn|mil|millions?)$/i, 1e6],
	[/^(?:b|bn|bil|billions?)$/i, 1e9],
	[/^(?:t|tn|trillions?)$/i, 1e12],
];
const MULTIPLE_AGAINST_NUMBER_UNLESS_A_NUMBER_TOUCHES = String.raw`[x×](?![a-z\d$(])`;
const SPACED_MULTIPLE_UNLESS_A_NUMBER_FOLLOWS = String.raw`(?:[x×]|times\b)(?![a-z])(?![^\S\n]*[\d$(])`;
const UNIT_WORD = String.raw`%|pct\b|percent(?:age points?)?\b|per cent\b|bps?\b|basis points?\b|¢|cents?\b|years?\b|yrs?\b|months?\b|mos?\b|dollars?\b`;
const UNIT = String.raw`${MULTIPLE_AGAINST_NUMBER_UNLESS_A_NUMBER_TOUCHES}|[^\S\n]*${SPACED_MULTIPLE_UNLESS_A_NUMBER_FOLLOWS}|(?:[^\S\n]*|-)(?:${UNIT_WORD})`;
const NUMBER = new RegExp([
	String.raw`([-+][^\S\n]?)?(\$[^\S\n]*)?(?:[-+][^\S\n]?)?`,
	String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?: \d{3})+(?:\.\d+)?(?!\d)|\d+(?:\.\d+)?|\.\d+)`,
	String.raw`(?:[^\S\n]*(k|thousands?|mm|mn|mil|m|millions?|bn|bil|b|billions?|tn|t|trillions?)(?![a-z&]|\/[a-z]\b))?`,
	String.raw`(${UNIT})?`,
].join(""), "g");
const WORD_NUMBERS: ReadonlyArray<readonly [RegExp, number, WrittenUnit | null]> = [
	[/\b(?:no (?:net )?(?:change|impact|effect)|unchanged|(?:does ?not|doesn't|did ?not|didn't|will ?not|won't) change|(?:stays?|remains?) the same|neither accretive nor dilutive|zero)\b/g, 0, null],
	[/\bat par\b/g, 100, "%"],
];
const GLUED = /[\p{L}\p{N}_]/u;
const LETTER = /[\p{L}_]/u;
const JOINER = /[-+]/;
const times = (text: string, at: number) => /[x×]/.test(text[at] ?? "") && /\d/.test(text[at - 1] ?? "") && /\d/.test(text[at + 1] ?? "");
const glued = (text: string, at: number) => GLUED.test(text[at] ?? "");
const insideWord = (text: string, at: number, end: number) =>
	(text[at] !== "$" && LETTER.test(text[at - 1] ?? "") && !times(text, at - 1)) || (glued(text, end) && !times(text, end));

function cutsWord(text: string, at: number): boolean {
	if (glued(text, at - 1)) return glued(text, at) || (JOINER.test(text[at] ?? "") && glued(text, at + 1));
	return JOINER.test(text[at - 1] ?? "") && glued(text, at - 2) && glued(text, at);
}

function unitOf(word: string | undefined, dollar: boolean): WrittenUnit | null {
	if (!word) return dollar ? "$" : null;
	if (word === "%" || word.startsWith("p")) return "%";
	if (word.startsWith("b")) return "bps";
	if (word === "¢" || word.startsWith("cent")) return "¢";
	if (word === "x" || word === "×" || word === "times") return "x";
	if (word.startsWith("dollar")) return "$";
	if (word.startsWith("mo")) return "months";
	return "years";
}

function readNumbers(text: string): Written[] {
	const found: Written[] = [];
	for (const match of text.matchAll(NUMBER)) {
		const [whole, lead = "", dollar, digits, scaleWord, unitWord] = match;
		const end = match.index + whole.trimEnd().length;
		if (insideWord(text, match.index, end)) continue;
		const open = /(\$\s*)?\(\s*$/.exec(text.slice(0, match.index)), close = /^\s*\)/.exec(text.slice(end));
		const bracketed = open !== null && close !== null;
		found.push({
			size: Number(digits!.replace(/[, ]/g, "")),
			unit: unitOf(unitWord?.replace(/^[\s-]+/, ""), Boolean(dollar) || (bracketed && open[1] !== undefined)),
			scale: scaleWord ? SCALES.find(([pattern]) => pattern.test(scaleWord))![1] : null,
			decimal: digits!.includes("."),
			at: bracketed ? open.index : match.index + lead.length,
			end: bracketed ? end + close[0].length : end,
		});
	}
	for (const [pattern, size, unit] of WORD_NUMBERS) {
		for (const match of text.matchAll(pattern)) found.push({ size, unit, scale: null, decimal: false, at: match.index, end: match.index + match[0].length });
	}
	return found.sort((a, b) => a.at - b.at);
}

export const followsGuide = (answers: readonly NumericAnswer[]) => answers.some(a => /\bper guide\b/i.test(a.label));

const KEYED_TO_ONE_TIMING: ReadonlySet<string> = new Set(["val-0265"]);
export const gradedInCode = (id: string, answers: readonly NumericAnswer[] | null): answers is NumericAnswers =>
	!!answers?.length && !followsGuide(answers) && !KEYED_TO_ONE_TIMING.has(id);

export function labelScale(label: string): number | null {
	for (const group of label.matchAll(/\(([^)]*)\)/g)) {
		if (group[1]!.trim() === "$") return 1;
		for (const word of group[1]!.split(/[\s,/$]+/)) {
			const found = SCALES.find(([pattern]) => pattern.test(word));
			if (found) return found[1];
		}
	}
	return null;
}

function fitsUnit(given: Written, answer: NumericAnswer): boolean {
	if (given.unit === "bps") return answer.unit === "%";
	if (given.unit === "¢") return answer.unit === "$" || (answer.unit === "%" && /\b(?:par|cents?)\b/i.test(answer.label));
	if (given.unit === "months") return answer.unit === "years";
	return given.unit === null || given.unit === answer.unit;
}

function sizes(given: Written, answer: NumericAnswer): number[] {
	const hundredths = given.unit === "bps" || (given.unit === "¢" && answer.unit === "$");
	const size = hundredths ? given.size / 100 : given.unit === "months" ? given.size / 12 : given.size;
	const scale = labelScale(answer.label);
	if (given.scale === null) {
		const plain = scale === null ? [size] : [size, size / scale];
		return answer.unit === "%" && given.unit === null && given.decimal ? [...plain, size * 100] : plain;
	}
	return [size * given.scale / (scale ?? 1)];
}

const within = (value: number, answer: NumericAnswer) =>
	Math.abs(value - answer.value) <= answer.tolerance + 1e-9 * Math.max(1, Math.abs(answer.value));

function grade(answer: NumericAnswer, given: Written, negative: boolean): Grade {
	if (!fitsUnit(given, answer)) return { status: "wrong", why: "wrong unit" };
	const values = sizes(given, answer).map(size => negative ? -size : size);
	const hit = values.find(value => within(value, answer));
	if (hit !== undefined) return { status: "right", given: hit };
	return { status: "wrong", given: values.reduce((a, b) => Math.abs(b - answer.value) < Math.abs(a - answer.value) ? b : a) };
}

const flat = (text: string) => text.replace(/\n/g, " ");

function quoted(flatMessage: string, numbers: readonly Written[], quote: string): Written | Unclear {
	const q = flat(normalize(quote));
	if (!q) return "no quote";
	let cut = false;
	for (let s = flatMessage.indexOf(q); s !== -1; s = flatMessage.indexOf(q, s + 1)) {
		const e = s + q.length;
		const inside = numbers.filter(n => n.at < e && n.end > s);
		if (cutsWord(flatMessage, s) || cutsWord(flatMessage, e) || inside.some(n => n.at < s || n.end > e)) {
			cut = true;
			continue;
		}
		if (!inside.length) return "no number";
		if (inside.length > 1) return "several numbers";
		return inside[0]!;
	}
	return cut ? "cut" : "not in message";
}

export function gradeQuotes(answers: NumericAnswers, entries: readonly (QuoteEntry | null)[], message: string): Grade[] {
	const text = normalize(message);
	const numbers = readNumbers(text), flatMessage = flat(text);
	return answers.map((answer, i): Grade => {
		const entry = entries[i];
		if (!entry) return { status: "unclear", why: "no quote" };
		const given = quoted(flatMessage, numbers, entry.quote);
		return typeof given === "string" ? { status: "unclear", why: given } : grade(answer, given, entry.negative);
	});
}
