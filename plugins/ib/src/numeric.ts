import type { NumericAnswer, NumericAnswers, NumericUnit } from "./bank.ts";

/** The Practitioner's entry for one value: the learner's final answer copied from their latest message, and the signed number it reads there in the value's unit and scale. */
export interface Quoted {
	readonly quote: string;
	readonly value: number;
}

export type Unclear =
	| "no quote"
	| "not in message"
	| "cut"
	| "no number"
	| "several numbers"
	| "value differs"
	| "sign differs";

export type Grade =
	| { readonly status: "right" | "wrong"; readonly given: number }
	| { readonly status: "wrong"; readonly why: "wrong unit" }
	| { readonly status: "unclear"; readonly why: Unclear };

type WrittenUnit = Exclude<NumericUnit, "none"> | "bps" | "¢" | "months";

interface Written {
	readonly size: number;
	readonly sign: -1 | 1 | null;
	readonly unit: WrittenUnit | null;
	readonly scale: number | null;
	readonly decimal: boolean;
	readonly at: number;
	readonly end: number;
}

export function normalize(text: string): string {
	return text.normalize("NFKC")
		.replace(/[‐-–−﹣－]/g, "-")
		.replace(/[‘’‛′]/g, "'")
		.replace(/[“”‟″]/g, "\"")
		.replace(/\s+/g, run => run.includes("\n") ? "\n" : " ")
		.trim()
		.toLowerCase();
}

const SCALES: ReadonlyArray<readonly [RegExp, number]> = [
	[/^(?:k|thousands?)$/i, 1e3],
	[/^(?:m|mm|mn|millions?)$/i, 1e6],
	[/^(?:b|bn|billions?)$/i, 1e9],
	[/^(?:t|tn|trillions?)$/i, 1e12],
];
const MULTIPLE_AGAINST_NUMBER_UNLESS_A_NUMBER_TOUCHES = String.raw`[x×](?![a-z\d$(])`;
const SPACED_MULTIPLE_UNLESS_A_NUMBER_FOLLOWS = String.raw`(?:[x×]|times\b)(?![a-z])(?![^\S\n]*[\d$(])`;
const UNIT_WORD = String.raw`%|pct\b|percent(?:age points?)?\b|per cent\b|bps?\b|basis points?\b|¢|cents?\b|years?\b|yrs?\b|months?\b|mos?\b|dollars?\b`;
const UNIT = String.raw`${MULTIPLE_AGAINST_NUMBER_UNLESS_A_NUMBER_TOUCHES}|[^\S\n]*(?:${SPACED_MULTIPLE_UNLESS_A_NUMBER_FOLLOWS}|${UNIT_WORD})`;
const NUMBER = new RegExp([
	String.raw`([-+][^\S\n]?)?(\$[^\S\n]*)?(-)?`,
	String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)`,
	String.raw`(?:[^\S\n]*(k|thousands?|mm|mn|m|millions?|bn|b|billions?|tn|t|trillions?)(?![a-z]))?`,
	String.raw`(${UNIT})?`,
].join(""), "g");
const WORD_NUMBERS: ReadonlyArray<readonly [RegExp, number, WrittenUnit | null]> = [
	[/\b(?:no (?:net )?(?:change|impact|effect)|unchanged|(?:does ?not|doesn't|did ?not|didn't|will ?not|won't) change|(?:stays?|remains?) the same|neither accretive nor dilutive|zero)\b/g, 0, null],
	[/\bat par\b/g, 100, "%"],
];
const GLUED = /[\p{L}\p{N}_]/u;
const LETTER = /[\p{L}_]/u;
const insideWord = (text: string, at: number, end: number) =>
	(text[at] !== "$" && LETTER.test(text[at - 1] ?? "")) || GLUED.test(text[end] ?? "");
const cutsWord = (text: string, at: number) => GLUED.test(text[at - 1] ?? "") && GLUED.test(text[at] ?? "");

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
		const [whole, sign, dollar, innerSign, digits, scaleWord, unitWord] = match;
		const end = match.index + whole.trimEnd().length;
		if (insideWord(text, match.index, end)) continue;
		const open = /(\$\s*)?\(\s*$/.exec(text.slice(0, match.index)), close = /^\s*\)/.exec(text.slice(end));
		const bracketed = !sign && !innerSign && open !== null && close !== null;
		const attached = sign?.length === 1 ? sign : innerSign;
		found.push({
			size: Number(digits!.replace(/,/g, "")),
			sign: attached === "-" ? -1 : attached === "+" ? 1 : null,
			unit: unitOf(unitWord?.trim(), Boolean(dollar) || (bracketed && open[1] !== undefined)),
			scale: scaleWord ? SCALES.find(([pattern]) => pattern.test(scaleWord))![1] : null,
			decimal: digits!.includes("."),
			at: bracketed ? open.index : match.index,
			end: bracketed ? end + close[0].length : end,
		});
	}
	for (const [pattern, size, unit] of WORD_NUMBERS) {
		for (const match of text.matchAll(pattern)) found.push({ size, sign: null, unit, scale: null, decimal: false, at: match.index, end: match.index + match[0].length });
	}
	return found.sort((a, b) => a.at - b.at);
}

export const followsGuide = (answers: NumericAnswers) => answers.some(a => /\bper guide\b/i.test(a.label));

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

const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
const within = (value: number, answer: NumericAnswer) =>
	Math.abs(value - answer.value) <= answer.tolerance + 1e-9 * Math.max(1, Math.abs(answer.value));

function grade(answer: NumericAnswer, given: Written, value: number): Grade {
	if (!fitsUnit(given, answer)) return { status: "wrong", why: "wrong unit" };
	if (!sizes(given, answer).some(size => same(size, Math.abs(value)))) return { status: "unclear", why: "value differs" };
	if (given.sign !== null && value !== 0 && Math.sign(value) !== given.sign) return { status: "unclear", why: "sign differs" };
	return { status: within(value, answer) ? "right" : "wrong", given: value };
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

export function gradeQuotes(answers: NumericAnswers, entries: readonly (Quoted | null)[], message: string): Grade[] {
	const text = normalize(message);
	const numbers = readNumbers(text), flatMessage = flat(text);
	return answers.map((answer, i): Grade => {
		const entry = entries[i];
		if (!entry) return { status: "unclear", why: "no quote" };
		const given = quoted(flatMessage, numbers, entry.quote);
		return typeof given === "string" ? { status: "unclear", why: given } : grade(answer, given, entry.value);
	});
}
