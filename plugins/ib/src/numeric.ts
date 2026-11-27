import type { NumericAnswer, NumericAnswers, NumericUnit } from "./bank.ts";

export type Unclear =
	| "no quote"
	| "not in message"
	| "cut"
	| "no number"
	| "several numbers"
	| "not an answer"
	| "no direction";

export type Grade =
	| { readonly status: "right"; readonly given: number }
	| { readonly status: "wrong"; readonly given: number }
	| { readonly status: "wrong"; readonly why: "wrong unit" }
	| { readonly status: "unclear"; readonly why: Unclear };

type WrittenUnit = Exclude<NumericUnit, "none"> | "bps" | "¢";

interface Written {
	readonly value: number;
	readonly unit: WrittenUnit | null;
	readonly scale: number | null;
	readonly signed: boolean;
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
	[/^(?:m|mm|mn|millions?)$/i, 1e6],
	[/^(?:b|bn|billions?)$/i, 1e9],
	[/^(?:t|tn|trillions?)$/i, 1e12],
];
const MULTIPLE_AGAINST_NUMBER_UNLESS_A_NUMBER_TOUCHES = String.raw`[x×](?![a-z\d$(])`;
const SPACED_MULTIPLE_UNLESS_A_NUMBER_FOLLOWS = String.raw`(?:[x×]|times\b)(?![a-z])(?![^\S\n]*[\d$(])`;
const UNIT_WORD = String.raw`%|pct\b|percent(?:age points?)?\b|per cent\b|bps?\b|basis points?\b|¢|cents?\b|years?\b|yrs?\b|dollars?\b`;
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
const ACCOUNTING_NEGATIVE_BEFORE = /(?:^|[:=,;$]|\b(?:is|are|was|were|be|of|by|at))\s*\(\s*\$?\s*$/;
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
	return "years";
}

function readNumbers(text: string): Written[] {
	const found: Written[] = [];
	for (const match of text.matchAll(NUMBER)) {
		const [whole, sign, dollar, innerSign, digits, scaleWord, unitWord] = match;
		const end = match.index + whole.trimEnd().length;
		if (insideWord(text, match.index, end)) continue;
		const before = text.slice(0, match.index), after = text.slice(end);
		const close = /^\s*\)/.exec(after);
		const bracketed = !sign && !innerSign && close !== null && ACCOUNTING_NEGATIVE_BEFORE.test(before);
		const dollarOutside = bracketed && /\$\s*\(\s*$/.test(before);
		const paren = before.lastIndexOf("(");
		const magnitude = Number(digits!.replace(/,/g, ""));
		const maybeDash = sign !== undefined && sign.length > 1;
		found.push({
			value: (sign?.startsWith("-") || innerSign || bracketed) ? -magnitude : magnitude,
			unit: unitOf(unitWord?.trim(), Boolean(dollar) || dollarOutside),
			scale: scaleWord ? SCALES.find(([pattern]) => pattern.test(scaleWord))![1] : null,
			signed: Boolean((sign && !maybeDash) || innerSign || bracketed),
			decimal: digits!.includes("."),
			at: !bracketed ? match.index : dollarOutside ? before.lastIndexOf("$", paren) : paren,
			end: bracketed ? end + close[0].length : end,
		});
	}
	for (const [pattern, value, unit] of WORD_NUMBERS) {
		for (const match of text.matchAll(pattern)) found.push({ value, unit, scale: null, signed: true, decimal: false, at: match.index, end: match.index + match[0].length });
	}
	return found.sort((a, b) => a.at - b.at);
}

const DOWN = String.raw`down|decreas(?:e|es|ed|ing)|declin(?:e|es|ed|ing)|fall(?:s|ing)?|fell|drop(?:s|ped|ping)?|lower(?:s|ed|ing)?|reduc(?:e|es|ed|ing|tion)|negative|minus|loss(?:es)?\s+of|outflow\s+of|dilutive|dilution\s+of`;
const UP = String.raw`up|increas(?:e|es|ed|ing)|ris(?:e|es|ing)|rose|grow(?:s|ing)?|grew|higher|rais(?:e|es|ed|ing)|positive|plus|gains?\s+of|inflow\s+of|accretive|accretion\s+of`;
const DIRECTION_BEFORE = new RegExp(String.raw`\b(?:(${DOWN})|(${UP}))(?:\s+(?:by|of))?(?:\s+(?!to\b|from\b)[a-z&'.-]+){0,3}?(?:\s+by)?\s*[~≈]?\s*$`);
const DIRECTION_AFTER = /^\s*(?:(lower|less|smaller|(?:pre-?tax\s+)?loss(?:es)?|dilutive|decrease|decline|drop|fall|reduction)|(higher|more|greater|accretive|increase|rise|gain))\b(?!\s+(?:to|from)\b)/;
const NEGATES_OR_BOUNDS_WHAT_FOLLOWS = /(?:\b(?:not|no|never|nor|under|over|below|above|beyond|exceeds?|than|least|most)|n't)\s+$/;
const ASKED = /^\s*\?/;
const NOT_AN_ANSWER = /n't\b|\?|\b(?:not|no|never|nor|cannot|wrong|incorrect|but|except|instead|rather|if|unless|under|over|below|above|exceed(?:s|ed|ing)?|beyond|too|at (?:least|most)|(?:less|more|greater|fewer|lower|higher|smaller|bigger|larger) than|or (?:more|less|higher|lower|above|below|greater|fewer))\b/;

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
	if (given.unit === "¢") return answer.unit === "$" || answer.unit === "%";
	return given.unit === null || given.unit === answer.unit;
}

function readings(given: Written, answer: NumericAnswer): number[] {
	const hundredths = given.unit === "bps" || (given.unit === "¢" && answer.unit === "$");
	const value = hundredths ? given.value / 100 : given.value;
	const scale = labelScale(answer.label);
	if (given.scale === null) {
		const plain = scale === null ? [value] : [value, value / scale];
		return answer.unit === "%" && given.unit === null && given.decimal ? [...plain, value * 100] : plain;
	}
	return [value * given.scale / (scale ?? 1)];
}

const within = (value: number, answer: NumericAnswer) =>
	Math.abs(value - answer.value) <= answer.tolerance + 1e-9 * Math.max(1, Math.abs(answer.value));

function grade(answer: NumericAnswer, given: Written): Grade {
	if (!fitsUnit(given, answer)) return { status: "wrong", why: "wrong unit" };
	const values = readings(given, answer);
	const hit = values.find(value => within(value, answer));
	if (hit !== undefined) return { status: "right", given: hit };
	if (!given.signed && answer.value !== 0 && values.some(value => within(-value, answer))) return { status: "unclear", why: "no direction" };
	const nearest = values.reduce((a, b) => Math.abs(b - answer.value) < Math.abs(a - answer.value) ? b : a);
	return { status: "wrong", given: nearest };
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
		const number = inside[0]!;
		const before = flatMessage.slice(s, number.at), after = flatMessage.slice(number.end, e);
		if (NOT_AN_ANSWER.test(`${before} ${after}`)) return "not an answer";
		if (NEGATES_OR_BOUNDS_WHAT_FOLLOWS.test(flatMessage.slice(0, s)) || ASKED.test(flatMessage.slice(e))) return "not an answer";
		if (number.signed) return number;
		const direction = DIRECTION_AFTER.exec(after) ?? DIRECTION_BEFORE.exec(before);
		if (!direction) return number;
		return { ...number, value: direction[1] ? -Math.abs(number.value) : Math.abs(number.value), signed: true };
	}
	return cut ? "cut" : "not in message";
}

export function gradeQuotes(answers: NumericAnswers, quotes: readonly (string | null)[], message: string): Grade[] {
	const text = normalize(message);
	const numbers = readNumbers(text), flatMessage = flat(text);
	return answers.map((answer, i) => {
		const quote = quotes[i];
		const given = quote ? quoted(flatMessage, numbers, quote) : "no quote";
		return typeof given === "string" ? { status: "unclear", why: given } : grade(answer, given);
	});
}
