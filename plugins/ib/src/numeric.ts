import type { NumericAnswer, NumericAnswers, NumericUnit } from "./bank.ts";

/** Why code could not grade a value from the Practitioner's quote. */
export type Unclear =
	| "no quote"
	| "not in message"
	| "cut"
	| "no number"
	| "several numbers"
	| "not an answer"
	| "no direction";

/**
 * Code's grade of one numeric value, from the Practitioner's quote of the
 * learner's final answer for it. `given` is the quoted number read in the
 * value's unit and scale, or null when the quote's unit cannot mean it.
 */
export type Grade =
	| { readonly status: "right"; readonly given: number }
	| { readonly status: "wrong"; readonly given: number | null }
	| { readonly status: "unclear"; readonly why: Unclear };

type WrittenUnit = Exclude<NumericUnit, "none"> | "bps" | "¢";

/** A number as the learner wrote it, read from their whole message. */
interface Written {
	/** With a minus sign or accounting parentheses applied. */
	readonly value: number;
	readonly unit: WrittenUnit | null;
	/** The multiplier of a written scale word (k, M, bn). */
	readonly scale: number | null;
	/** An attached sign, accounting parentheses, a direction word in the quote, or a word number such as "no change" fixes the sign. */
	readonly signed: boolean;
	/** Written with a decimal point, so a percent may mean it as a fraction. */
	readonly decimal: boolean;
	readonly at: number;
	readonly end: number;
}

/**
 * Map characters that mean the same thing for a number to one form, so a
 * quote that copies a message with others still matches it. A run of
 * whitespace becomes one space, or one line break when it holds one.
 */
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
/** An "x" written against the number is a multiple unless a number touches it ("7x100"); a spaced one is a multiple unless a number follows ("7 x 100"). */
const UNIT = String.raw`[x×](?![a-z\d$(])|[^\S\n]*(?:(?:[x×]|times\b)(?![a-z])(?![^\S\n]*[\d$(])|%|pct\b|percent(?:age points?)?\b|per cent\b|bps?\b|basis points?\b|¢|cents?\b|years?\b|yrs?\b|dollars?\b)`;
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

function unitOf(word: string | undefined, dollar: boolean): WrittenUnit | null {
	if (!word) return dollar ? "$" : null;
	if (word === "%" || word.startsWith("p")) return "%";
	if (word.startsWith("b")) return "bps";
	if (word === "¢" || word.startsWith("cent")) return "¢";
	if (word === "x" || word === "×" || word === "times") return "x";
	if (word.startsWith("dollar")) return "$";
	return "years";
}

/** Every number in a normalized message, with its sign, unit and scale as written, in order. */
function readNumbers(text: string): Written[] {
	const found: Written[] = [];
	for (const match of text.matchAll(NUMBER)) {
		const [whole, sign, dollar, innerSign, digits, scaleWord, unitWord] = match;
		const end = match.index + whole.trimEnd().length;
		// Part of a word or ID, such as "q4", "fy2024", "acc-0003" or "4th".
		if ((!whole.startsWith("$") && LETTER.test(text[match.index - 1] ?? "")) || GLUED.test(text[end] ?? "")) continue;
		const before = text.slice(0, match.index), after = text.slice(end);
		const close = /^\s*\)/.exec(after);
		const bracketed = !sign && !innerSign && close !== null && ACCOUNTING_NEGATIVE_BEFORE.test(before);
		const dollarOutside = bracketed && /\$\s*\(\s*$/.test(before);
		const paren = before.lastIndexOf("(");
		const magnitude = Number(digits!.replace(/,/g, ""));
		// "Net income - 35" may be a minus or a dash, so it can confirm a negative answer but never contradicts a positive one.
		const spaced = sign !== undefined && sign.length > 1;
		found.push({
			value: (sign?.startsWith("-") || innerSign || bracketed) ? -magnitude : magnitude,
			unit: unitOf(unitWord?.trim(), Boolean(dollar) || dollarOutside),
			scale: scaleWord ? SCALES.find(([pattern]) => pattern.test(scaleWord))![1] : null,
			signed: Boolean((sign && !spaced) || innerSign || bracketed),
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
/** A direction word before the number: "down 16", "up by 15", "lowers net income by 7.5". Never "falls to 50". */
const DIRECTION_BEFORE = new RegExp(String.raw`\b(?:(${DOWN})|(${UP}))(?:\s+(?:by|of))?(?:\s+(?!to\b|from\b)[a-z&'.-]+){0,3}?(?:\s+by)?\s*[~≈]?\s*$`);
const DIRECTION_AFTER = /^\s*(?:(lower|less|smaller|(?:pre-?tax\s+)?loss(?:es)?|dilutive|decrease|decline|drop|fall|reduction)|(higher|more|greater|accretive|increase|rise|gain))\b(?!\s+(?:to|from)\b)/;
/** Words that make a quoted number something other than a stated answer: a negation, a bound, a condition or a question. */
const NOT_AN_ANSWER = /n't\b|\?|\b(?:not|no|never|nor|cannot|wrong|incorrect|but|except|instead|rather|if|unless|under|over|below|above|exceed(?:s|ed|ing)?|beyond|too|at (?:least|most)|(?:less|more|greater|fewer|lower|higher|smaller|bigger|larger) than|or (?:more|less|higher|lower|above|below|greater|fewer))\b/;

/** The scale a label states for its value: "($M)" is millions, "($)" is plain dollars. Null when it states none. */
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

/**
 * The values `given` can mean for `answer`, in its label's scale, or null when
 * its unit cannot mean it. A written scale converts to the label's scale, or
 * to plain units when the label names none, and so do full digits. A bare
 * decimal for a percent may be a fraction.
 */
function readings(given: Written, answer: NumericAnswer): number[] | null {
	let value = given.value;
	if (given.unit === "bps") {
		if (answer.unit !== "%") return null;
		value /= 100;
	} else if (given.unit === "¢") {
		if (answer.unit === "$") value /= 100;
		else if (answer.unit !== "%") return null;
	} else if (given.unit !== null && given.unit !== answer.unit) return null;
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
	const values = readings(given, answer);
	if (!values) return { status: "wrong", given: null };
	const hit = values.find(value => within(value, answer));
	if (hit !== undefined) return { status: "right", given: hit };
	if (!given.signed && answer.value !== 0 && values.some(value => within(-value, answer))) return { status: "unclear", why: "no direction" };
	const nearest = values.reduce((a, b) => Math.abs(b - answer.value) < Math.abs(a - answer.value) ? b : a);
	return { status: "wrong", given: nearest };
}

const cutsWord = (text: string, at: number) => GLUED.test(text[at - 1] ?? "") && GLUED.test(text[at] ?? "");

const flat = (text: string) => text.replace(/\n/g, " ");

/**
 * The one number a quote holds, read where the quote sits in the message,
 * with a direction word in the quote applied. `message` is flattened, so a
 * quote may copy a line break as a space; `numbers` were read with the lines.
 */
function quoted(message: string, numbers: readonly Written[], quote: string): Written | Unclear {
	const q = flat(normalize(quote));
	if (!q) return "no quote";
	let cut = false;
	for (let s = message.indexOf(q); s !== -1; s = message.indexOf(q, s + 1)) {
		const e = s + q.length;
		const inside = numbers.filter(n => n.at < e && n.end > s);
		if (cutsWord(message, s) || cutsWord(message, e) || inside.some(n => n.at < s || n.end > e)) {
			cut = true;
			continue;
		}
		if (!inside.length) return "no number";
		if (inside.length > 1) return "several numbers";
		const number = inside[0]!;
		const before = message.slice(s, number.at), after = message.slice(number.end, e);
		if (NOT_AN_ANSWER.test(`${before} ${after}`)) return "not an answer";
		if (number.signed) return number;
		const direction = DIRECTION_AFTER.exec(after) ?? DIRECTION_BEFORE.exec(before);
		if (!direction) return number;
		return { ...number, value: direction[1] ? -Math.abs(number.value) : Math.abs(number.value), signed: true };
	}
	return cut ? "cut" : "not in message";
}

/**
 * Grade each of an item's numeric answers from the Practitioner's quote of
 * the learner's final answer for it (null when it gave none). Code never
 * picks which number is the answer: it checks that each quote is in the
 * learner's message word for word and holds exactly one number, then grades
 * that number within the value's tolerance.
 */
export function gradeQuotes(answers: NumericAnswers, quotes: readonly (string | null)[], message: string): Grade[] {
	const text = normalize(message);
	const numbers = readNumbers(text), searchable = flat(text);
	return answers.map((answer, i) => {
		const quote = quotes[i];
		const given = quote ? quoted(searchable, numbers, quote) : "no quote";
		return typeof given === "string" ? { status: "unclear", why: given } : grade(answer, given);
	});
}
