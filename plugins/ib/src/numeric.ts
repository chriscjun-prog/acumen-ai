import type { NumericAnswer, NumericAnswers, NumericUnit } from "./bank.ts";

export interface StatedNumber {
	/** The value in the scale the answer wrote it in, sign applied. */
	readonly value: number;
	/** The written unit, or null when the answer wrote none. */
	readonly unit: Exclude<NumericUnit, "none"> | null;
	/** The multiplier of a written scale word (k, M, bn), or null when there is none. */
	readonly scale: number | null;
	/** The text gives the sign: a minus or plus, a direction word such as "down", or a phrase such as "no change". */
	readonly signed: boolean;
	readonly text: string;
}

export type NumericMark =
	| { readonly status: "correct"; readonly given: StatedNumber }
	/** The size is right, but the direction is opposite or not stated. */
	| { readonly status: "sign"; readonly given: StatedNumber }
	/** The nearest number with a fitting unit, outside the tolerance. */
	| { readonly status: "wrong"; readonly given: StatedNumber }
	| { readonly status: "missing" };

export interface NumericResult { readonly answer: NumericAnswer; readonly mark: NumericMark }

const SCALES: ReadonlyArray<readonly [RegExp, number]> = [
	[/^(?:k|thousands?)$/i, 1e3],
	[/^(?:m|mm|mn|millions?)$/i, 1e6],
	[/^(?:b|bn|billions?)$/i, 1e9],
	[/^(?:t|tn|trillions?)$/i, 1e12],
];
const NOT_A_UNIT_IF_A_NUMBER_FOLLOWS = String.raw`(?!\s*[\d$(])`;
const NUMBER = new RegExp([
	String.raw`([-−–+]\s*)?(\$\s*)?([-−–]\s*)?`,
	String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)`,
	String.raw`(?:[^\S\n]*(k|thousands?|mm|mn|m|millions?|bn|b|billions?|tn|t|trillions?)(?![a-z]))?`,
	String.raw`(?:\s*(%|percent(?:age points?)?\b|¢|cents\b|x(?![a-z])${NOT_A_UNIT_IF_A_NUMBER_FOLLOWS}|×${NOT_A_UNIT_IF_A_NUMBER_FOLLOWS}|times\b${NOT_A_UNIT_IF_A_NUMBER_FOLLOWS}|years?\b|yrs?\b))?`,
].join(""), "gi");
const DOWN = String.raw`down|decreas(?:e|es|ed|ing)|declin(?:e|es|ed|ing)|fall(?:s|ing)?|fell|drop(?:s|ped|ping)?|lower(?:s|ed|ing)?|reduc(?:e|es|ed|ing|tion)|negative|minus|loss(?:es)?\s+of|outflow\s+of|dilutive|dilution\s+of`;
const UP = String.raw`up|increas(?:e|es|ed|ing)|ris(?:e|es|ing)|rose|grow(?:s|ing)?|grew|higher|rais(?:e|es|ed|ing)|positive|plus|gains?\s+of|inflow\s+of|accretive|accretion\s+of`;
/** A direction word just before a number: "down 16", "up by 15", "lowers net income by 7.5". Never "falls to 50". */
const DIRECTION_BEFORE = new RegExp(String.raw`\b(?:(${DOWN})|(${UP}))(?:\s+(?:by|of))?(?:\s+(?!to\b|from\b)[a-z&'’.-]+){0,3}?(?:\s+by)?\s*[~≈]?\s*$`, "i");
const DIRECTION_AFTER = /^\s*(?:(lower|less|smaller|(?:pre-?tax\s+)?loss(?:es)?|dilutive)|(higher|more|greater|accretive))\b/i;
const VALUES_WITHOUT_DIGITS: ReadonlyArray<readonly [RegExp, number, StatedNumber["unit"]]> = [
	[/\b(?:no\s+(?:net\s+)?(?:change|impact|effect)|unchanged|(?:does\s*not|doesn['’]t|did\s*not|didn['’]t|will\s*not|won['’]t)\s+change|(?:stays?|remains?)\s+the\s+same|neither\s+accretive\s+nor\s+dilutive|zero)\b/gi, 0, null],
	[/\bat\s+par\b/gi, 100, "%"],
];

function unitOf(written: string | undefined, dollar: boolean): StatedNumber["unit"] {
	if (!written) return dollar ? "$" : null;
	const w = written.toLowerCase();
	if (w === "%" || w.startsWith("percent") || w === "¢" || w === "cents") return "%";
	if (w === "x" || w === "×" || w === "times") return "x";
	return "years";
}

/** Every number `text` states, in order of appearance, with its unit, scale and sign as written. */
export function readNumbers(text: string): StatedNumber[] {
	const found: { at: number; number: StatedNumber }[] = [];
	for (const match of text.matchAll(NUMBER)) {
		const [whole, sign, dollar, innerSign, digits, scaleWord, unitWord] = match;
		// Part of a word, ID or range, such as "Q4", "acc-0003" or "2024-2025".
		if (/[\p{L}\p{N}_]/u.test(text[match.index - 1] ?? "")) continue;
		const before = text.slice(0, match.index), after = text.slice(match.index + whole.length);
		const minus = Boolean(sign && sign.trim() !== "+") || Boolean(innerSign);
		const direction = sign || innerSign ? null : DIRECTION_AFTER.exec(after) ?? DIRECTION_BEFORE.exec(before);
		const magnitude = Number(digits!.replace(/,/g, ""));
		found.push({ at: match.index, number: {
			value: minus || direction?.[1] ? -magnitude : magnitude,
			unit: unitOf(unitWord, Boolean(dollar)),
			scale: scaleWord ? SCALES.find(([pattern]) => pattern.test(scaleWord))![1] : null,
			signed: Boolean(sign || innerSign || direction),
			text: whole.trim(),
		} });
	}
	for (const [pattern, value, unit] of VALUES_WITHOUT_DIGITS) {
		for (const match of text.matchAll(pattern)) found.push({ at: match.index, number: { value, unit, scale: null, signed: true, text: match[0] } });
	}
	return found.sort((a, b) => a.at - b.at).map(f => f.number);
}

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
 * The values `given` can mean for `answer`, in its label's scale. A written
 * scale converts when the label has one too, and so do full digits. When the
 * label has none, a written scale reads in plain units, or also in millions
 * when no label of the item names a scale (`millions`); never as if it were
 * not written. A bare number for a percent may be a decimal fraction.
 */
function readings(given: StatedNumber, answer: NumericAnswer, millions: boolean): number[] {
	const scale = labelScale(answer.label);
	if (given.scale === null) {
		const plain = scale === null ? [given.value] : [given.value, given.value / scale];
		return answer.unit === "%" && given.unit === null && given.text.includes(".") ? [...plain, given.value * 100] : plain;
	}
	if (scale !== null) return [given.value * given.scale / scale];
	const absolute = given.value * given.scale;
	return millions ? [absolute, absolute / 1e6] : [absolute];
}

const within = (value: number, answer: NumericAnswer) =>
	Math.abs(value - answer.value) <= answer.tolerance + 1e-9 * Math.max(1, Math.abs(answer.value));

function mark(answer: NumericAnswer, stated: readonly StatedNumber[], millions: boolean): NumericMark {
	let sign: StatedNumber | undefined, nearest: StatedNumber | undefined, gap = Infinity;
	for (const given of stated) {
		if (given.unit !== null && given.unit !== answer.unit) continue;
		for (const value of readings(given, answer, millions)) {
			if (within(value, answer)) return { status: "correct", given };
			if (!sign && answer.value !== 0 && within(-value, answer)) sign = given;
			if (Math.abs(value - answer.value) < gap) { gap = Math.abs(value - answer.value); nearest = given; }
		}
	}
	if (sign) return { status: "sign", given: sign };
	return nearest ? { status: "wrong", given: nearest } : { status: "missing" };
}

/**
 * Check each numeric answer against the numbers `text` states. A value is
 * correct when any stated number with a fitting unit is within its tolerance.
 */
export function checkNumeric(answers: NumericAnswers, text: string): NumericResult[] {
	const stated = readNumbers(text);
	const millions = !answers.some(a => labelScale(a.label) !== null);
	return answers.map(answer => ({ answer, mark: mark(answer, stated, millions) }));
}
