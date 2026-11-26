import type { NumericAnswer, NumericAnswers, NumericUnit } from "./bank.ts";

export interface StatedNumber {
	/** The value in the scale the answer wrote it in, sign applied. */
	readonly value: number;
	/** The written unit, or null when the answer wrote none. */
	readonly unit: Exclude<NumericUnit, "none"> | null;
	/** The multiplier of a written scale word (k, M, bn), or null when there is none. */
	readonly scale: number | null;
	/** The text gives the sign: a minus or plus, parentheses, a direction word such as "down", or a phrase such as "no change". */
	readonly signed: boolean;
	readonly text: string;
	/** Where the number starts and ends in the answer. */
	readonly at: number;
	readonly end: number;
}

export type NumericMark =
	| { readonly status: "correct"; readonly given: StatedNumber }
	/** The size is right, but the direction is opposite or not stated. */
	| { readonly status: "sign"; readonly given: StatedNumber }
	/** Their final answer for the value, or the nearest number with a fitting unit when they state none for it. */
	| { readonly status: "wrong"; readonly given: StatedNumber }
	/** `given` matches, but `later` may be their final answer for the value. */
	| { readonly status: "unclear"; readonly given: StatedNumber; readonly later: StatedNumber }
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
	String.raw`(?:\s*(%|percent(?:age points?)?\b|¢|cents\b|x(?![a-z])${NOT_A_UNIT_IF_A_NUMBER_FOLLOWS}|×${NOT_A_UNIT_IF_A_NUMBER_FOLLOWS}|times\b${NOT_A_UNIT_IF_A_NUMBER_FOLLOWS}|years?\b|yrs?\b|dollars?\b))?`,
].join(""), "gi");
const DOWN = String.raw`down|decreas(?:e|es|ed|ing)|declin(?:e|es|ed|ing)|fall(?:s|ing)?|fell|drop(?:s|ped|ping)?|lower(?:s|ed|ing)?|reduc(?:e|es|ed|ing|tion)|negative|minus|loss(?:es)?\s+of|outflow\s+of|dilutive|dilution\s+of`;
const UP = String.raw`up|increas(?:e|es|ed|ing)|ris(?:e|es|ing)|rose|grow(?:s|ing)?|grew|higher|rais(?:e|es|ed|ing)|positive|plus|gains?\s+of|inflow\s+of|accretive|accretion\s+of`;
/** A direction word just before a number: "down 16", "up by 15", "lowers net income by 7.5". Never "falls to 50". */
const DIRECTION_BEFORE = new RegExp(String.raw`\b(?:(${DOWN})|(${UP}))(?:\s+(?:by|of))?(?:\s+(?!to\b|from\b)[a-z&'’.-]+){0,3}?(?:\s+by)?\s*[~≈]?\s*$`, "i");
const DIRECTION_AFTER = /^\s*(?:(lower|less|smaller|(?:pre-?tax\s+)?loss(?:es)?|dilutive|decrease|decline|drop|fall|reduction)|(higher|more|greater|accretive|increase|rise|gain))\b(?!\s+(?:to|from)\b)/i;
const ACCOUNTING_NEGATIVE_BEFORE = /(?:^|[:=,;\n$]|\b(?:is|are|was|were|be|of|by|at))\s*\(\s*\$?\s*$/i;
const VALUES_WITHOUT_DIGITS: ReadonlyArray<readonly [RegExp, number, StatedNumber["unit"]]> = [
	[/\b(?:no\s+(?:net\s+)?(?:change|impact|effect)|unchanged|(?:does\s*not|doesn['’]t|did\s*not|didn['’]t|will\s*not|won['’]t)\s+change|(?:stays?|remains?)\s+the\s+same|neither\s+accretive\s+nor\s+dilutive|zero)\b/gi, 0, null],
	[/\bat\s+par\b/gi, 100, "%"],
];

function unitOf(written: string | undefined, dollar: boolean): StatedNumber["unit"] {
	if (!written) return dollar ? "$" : null;
	const w = written.toLowerCase();
	if (w === "%" || w.startsWith("percent") || w === "¢" || w === "cents") return "%";
	if (w === "x" || w === "×" || w === "times") return "x";
	if (w.startsWith("dollar")) return "$";
	return "years";
}

/** Every number `text` states, in order of appearance, with its unit, scale and sign as written. */
export function readNumbers(text: string): StatedNumber[] {
	const found: StatedNumber[] = [];
	for (const match of text.matchAll(NUMBER)) {
		const [whole, sign, dollar, innerSign, digits, scaleWord, unitWord] = match;
		// Part of a word, ID or range, such as "Q4", "acc-0003" or "2024-2025".
		if (/[\p{L}\p{N}_]/u.test(text[match.index - 1] ?? "")) continue;
		const before = text.slice(0, match.index), after = text.slice(match.index + whole.length);
		const bracketed = !sign && !innerSign && ACCOUNTING_NEGATIVE_BEFORE.test(before) && /^\s*\)/.test(after);
		const minus = Boolean(sign && sign.trim() !== "+") || Boolean(innerSign) || bracketed;
		const direction = sign || innerSign || bracketed ? null : DIRECTION_AFTER.exec(after) ?? DIRECTION_BEFORE.exec(before);
		const magnitude = Number(digits!.replace(/,/g, ""));
		found.push({
			value: minus || direction?.[1] ? -magnitude : magnitude,
			unit: unitOf(unitWord, Boolean(dollar) || (bracketed && /\$\s*\(\s*$/.test(before))),
			scale: scaleWord ? SCALES.find(([pattern]) => pattern.test(scaleWord))![1] : null,
			signed: Boolean(sign || innerSign || bracketed || direction),
			text: bracketed ? `(${whole.trim()})` : whole.trim(),
			at: match.index,
			end: match.index + whole.trimEnd().length,
		});
	}
	for (const [pattern, value, unit] of VALUES_WITHOUT_DIGITS) {
		for (const match of text.matchAll(pattern)) found.push({ value, unit, scale: null, signed: true, text: match[0], at: match.index, end: match.index + match[0].length });
	}
	return found.sort((a, b) => a.at - b.at);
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
const fits = (given: StatedNumber, answer: NumericAnswer) => given.unit === null || given.unit === answer.unit;

/** The owner of a number stated for another quantity: "EBIT = 200" when the item asks for EBITDA. */
const OTHER = -1;

/** A number read in its clause. */
interface Said {
	readonly number: StatedNumber;
	/** An input to arithmetic: the 600 in "1,000 - 600 = 400". */
	readonly operand: boolean;
	/** Names a number rather than states one: "the 600", "Year 5", or a number in parentheses. */
	readonly aside: boolean;
	/** Offered as an alternative or a correction: "or maybe 600", "actually 600". */
	readonly hedged: boolean;
	/** The value its clause states it for, null when the clause names none, or OTHER when its subject is another quantity. */
	readonly owner: number | null;
}

const OPERATOR_AFTER = /^\s*\)*\s*(?:[-−–+×*/÷]|x(?=\s*[\d$(.])|(?:plus|minus|less|times|divided\s+by|multiplied\s+by)\b)/i;
const OPERATOR_BEFORE = /(?:[-−–+×*/÷]|\bx|\b(?:plus|minus|less|times|divided\s+by|multiplied\s+by))\s*\(*\s*$/i;
const NAMING = /(?:\bthe|\b(?:year|yr|quarter|month|week|day|part|step|follow-up|round|tranche|scenario|case|stage|phase|section|tier|company))\s*$/i;
/** Where a clause starts: the end of a sentence, line or phrase, or a linking word. */
const CLAUSE_START = /[.;!?](?=\s|$)|\n|,(?=\s)|\b(?:then|so|but|therefore|thus|hence|whereas|while|or)\b/gi;
const HEDGE = /\b(?:or|maybe|perhaps|actually|wait|instead|rather|would|could|might)\b/i;
/** Where a clause's subject ends: "EBITDA = ...", "Tax: ...", "net income is ...". */
const SUBJECT_END = /=|:|≈|\b(?:is|are|was|were|equals?)\b/i;
const GENERIC = new Set(["a", "an", "the", "of", "in", "on", "to", "for", "from", "at", "by", "and", "or", "per", "as", "with", "each", "change", "net", "new", "total", "implied", "pro", "forma", "value", "year", "after", "before"]);
const NO_SUBJECT = new Set(["answer", "final", "result", "it", "its", "this", "that", "which", "there", "here", "i", "we", "you", "my", "our", "your", "number"]);
const ALIASES: Readonly<Record<string, string>> = { ev: "enterprise", tev: "enterprise", ni: "income", fcf: "free", lfcf: "levered", ufcf: "unlevered" };
const stems = (text: string) => (text.toLowerCase().match(/[a-z][a-z&]+/g) ?? [])
	.map(word => ALIASES[word] ?? word)
	.map(word => (word.length > 4 ? word.replace(/s$/, "") : word).slice(0, 6));
const inParentheses = (before: string) => (before.match(/\(/g)?.length ?? 0) > (before.match(/\)/g)?.length ?? 0);

interface LabelWords {
	/** Every word of every label. */
	readonly all: ReadonlySet<string>;
	/** Per value, the words of its label that no other label of the item has. */
	readonly own: readonly ReadonlySet<string>[];
}

function labelWords(answers: NumericAnswers): LabelWords {
	const words = answers.map(a => new Set(stems(a.label.replace(/\([^)]*\)/g, " ")).filter(w => !GENERIC.has(w))));
	return {
		all: new Set(words.flatMap(set => [...set])),
		own: words.map((set, i) => new Set([...set].filter(w => !words.some((other, j) => j !== i && other.has(w))))),
	};
}

/** The value a clause states its number for: the one its subject names, else the first it names at all. */
function ownerOf(clause: string, names: LabelWords): number | null {
	const end = SUBJECT_END.exec(clause);
	const subject = end ? stems(clause.slice(0, end.index)).filter(w => !GENERIC.has(w) && !NO_SUBJECT.has(w)) : [];
	if (subject.length && !subject.some(w => names.all.has(w))) return OTHER;
	const words = subject.length ? subject : stems(clause);
	let owner: number | null = null, first = Infinity;
	for (const [i, own] of names.own.entries()) {
		const at = words.findIndex(w => own.has(w));
		if (at !== -1 && at < first) { first = at; owner = i; }
	}
	return owner;
}

function inContext(text: string, numbers: readonly StatedNumber[], answers: NumericAnswers): Said[] {
	const names = labelWords(answers);
	const said: Said[] = [];
	for (const [k, number] of numbers.entries()) {
		const before = text.slice(0, number.at);
		const binarySign = /^[-−–+]/.test(number.text) && k > 0 && !text.slice(numbers[k - 1]!.end, number.at).trim();
		const operand = binarySign || OPERATOR_BEFORE.test(before) || OPERATOR_AFTER.test(text.slice(number.end));
		const previous = said.findLast(s => !s.operand)?.number.end ?? 0;
		const boundary = [...before.matchAll(CLAUSE_START)].at(-1);
		const clause = text.slice(Math.max(previous, boundary ? boundary.index + boundary[0].length : 0), number.at);
		const hedged = HEDGE.test(boundary && boundary.index >= previous ? text.slice(boundary.index, number.at) : clause);
		said.push({ number, operand, aside: NAMING.test(before) || inParentheses(before), hedged, owner: ownerOf(clause, names) });
	}
	return said;
}

/**
 * Grade value `i` on the learner's final stated answer for it. A match is
 * correct unless a later number may replace it: one stated for the same
 * value, one offered as an alternative, or, when the item has one value,
 * any later number that is not arithmetic input or an aside. A later number
 * that clearly restates a one-value item's answer makes it wrong; any other
 * makes it unclear, for the Practitioner to confirm.
 */
function mark(i: number, answers: NumericAnswers, said: readonly Said[], millions: boolean): NumericMark {
	const answer = answers[i]!, single = answers.length === 1;
	const hits = (s: Said, a = answer) => fits(s.number, a) && readings(s.number, a, millions).some(value => within(value, a));
	const flipped = (s: Said) => answer.value !== 0 && readings(s.number, answer, millions).some(value => within(-value, answer));
	const forThis = (s: Said) => s.owner === i || (s.owner === OTHER && hits(s)) ||
		(s.owner === null && (hits(s) || !answers.some((other, j) => j !== i && hits(s, other))));
	const candidates = said.filter(s => fits(s.number, answer) && !s.operand && forThis(s));
	const claims = candidates.filter(s => !s.aside);
	const match = claims.findLast(s => hits(s)) ?? candidates.findLast(s => hits(s));
	if (match) {
		const rival = claims.findLast(s => (match.aside || s.number.at > match.number.at) && !hits(s) && /\d/.test(s.number.text) && (s.owner === i || s.hedged || single));
		if (!rival) return { status: "correct", given: match.number };
		if (rival.owner === i && single && !rival.hedged) return { status: flipped(rival) ? "sign" : "wrong", given: rival.number };
		return { status: "unclear", given: match.number, later: rival.number };
	}
	const final = claims.findLast(s => s.owner === i) ?? claims.at(-1);
	if (final) {
		const input = said.find(s => hits(s));
		if (input && !single) return { status: "unclear", given: input.number, later: final.number };
		return { status: flipped(final) ? "sign" : "wrong", given: final.number };
	}
	let sign: StatedNumber | undefined, nearest: StatedNumber | undefined, gap = Infinity;
	for (const s of said) {
		if (!fits(s.number, answer)) continue;
		if (hits(s)) return { status: "correct", given: s.number };
		if (!sign && flipped(s)) sign = s.number;
		for (const value of readings(s.number, answer, millions)) {
			if (Math.abs(value - answer.value) < gap) { gap = Math.abs(value - answer.value); nearest = s.number; }
		}
	}
	if (sign) return { status: "sign", given: sign };
	return nearest ? { status: "wrong", given: nearest } : { status: "missing" };
}

/** Check each numeric answer against the learner's final stated answer for it in `text`. */
export function checkNumeric(answers: NumericAnswers, text: string): NumericResult[] {
	const said = inContext(text, readNumbers(text), answers);
	const millions = !answers.some(a => labelScale(a.label) !== null);
	return answers.map((answer, i) => ({ answer, mark: mark(i, answers, said, millions) }));
}
