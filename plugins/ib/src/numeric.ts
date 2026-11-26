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
	/** No number the learner stated for the value disagrees with it, and one agrees. */
	| { readonly status: "correct"; readonly given: StatedNumber }
	/** The size is right, but the direction is opposite or not stated, and no number for the value disagrees in size. */
	| { readonly status: "sign"; readonly given: StatedNumber }
	/** Every number the learner stated for the value disagrees with it; `given` is the last one. */
	| { readonly status: "wrong"; readonly given: StatedNumber }
	/** `given` agrees or has the right size, and `other` disagrees; or, when `other` is null, `given` agrees but is not stated as the answer for this value. */
	| { readonly status: "unclear"; readonly given: StatedNumber; readonly other: StatedNumber | null }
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
const RATIOS: ReadonlySet<StatedNumber["unit"] | NumericUnit> = new Set(["%", "x"]);
const couldAnswer = (given: StatedNumber, answer: NumericAnswer) => fits(given, answer) || (RATIOS.has(given.unit) && RATIOS.has(answer.unit));

/** A number read in its clause. */
interface Said {
	readonly number: StatedNumber;
	readonly input: boolean;
	readonly naming: boolean;
	readonly onlyFor: number | null;
}

const OPERATOR = String.raw`(?:[-−–+×*/÷]|x|plus|minus|less|times|divided\s+by|multiplied\s+by)`;
const LABEL = String.raw`(?:[A-Za-z&'’.\-]+(?![A-Za-z&'’.\-])\s*)*`;
const OPERATOR_GAP = new RegExp(String.raw`^[\s()]*${OPERATOR}[\s(]*${LABEL}[\s($]*$`, "i");
const SIGN_GAP = new RegExp(String.raw`^[\s()]*${LABEL}[\s()]*$`, "i");
const RESULT_GAP = new RegExp(String.raw`^[\s()]*${LABEL}[\s()]*[=≈][\s($]*$`, "i");
const NAMING = /\b(?:year|yr|quarter|month|week|day|part|step|follow-up|round|tranche|scenario|case|stage|phase|section|tier|company)\s*$/i;
/** Where a clause starts: the end of a sentence, line or phrase, or a linking word. */
const CLAUSE_START = /[.;!?](?=\s|$)|\n|,(?=\s)|\b(?:then|so|but|therefore|thus|hence|whereas|while|or)\b/gi;
/** Where a clause's subject ends: "EBITDA = ...", "Tax: ...", "net income is ...". */
const SUBJECT_END = /=|:|≈|\b(?:is|are|was|were|equals?)\b/i;
const GENERIC = new Set(["a", "an", "the", "of", "in", "on", "to", "for", "from", "at", "by", "and", "or", "per", "as", "with", "each", "change", "net", "new", "total", "implied", "pro", "forma", "value", "year", "after", "before"]);
const NO_SUBJECT = new Set(["answer", "final", "result", "it", "its", "this", "that", "which", "there", "here", "i", "we", "you", "my", "our", "your", "number"]);
const ALIASES: Readonly<Record<string, string>> = { ev: "enterprise", tev: "enterprise", ni: "income", fcf: "free", lfcf: "levered", ufcf: "unlevered" };
const stems = (text: string) => (text.toLowerCase().match(/[a-z][a-z&]+/g) ?? [])
	.map(word => ALIASES[word] ?? word)
	.map(word => (word.length > 4 ? word.replace(/s$/, "") : word).slice(0, 6));

function ownWords(answers: NumericAnswers): ReadonlySet<string>[] {
	const words = answers.map(a => new Set(stems(a.label.replace(/\([^)]*\)/g, " ")).filter(w => !GENERIC.has(w))));
	return words.map((set, i) => new Set([...set].filter(w => !words.some((other, j) => j !== i && other.has(w)))));
}

function valueNamed(clause: string, own: readonly ReadonlySet<string>[]): number | null {
	const end = SUBJECT_END.exec(clause);
	const subject = end ? stems(clause.slice(0, end.index)).filter(w => !GENERIC.has(w) && !NO_SUBJECT.has(w)) : [];
	const words = subject.length ? subject : stems(clause);
	const named = own.flatMap((set, i) => words.some(w => set.has(w)) ? [i] : []);
	return named.length === 1 ? named[0]! : null;
}

function inputsOf(text: string, numbers: readonly StatedNumber[]): Set<number> {
	const gap = (k: number) => text.slice(numbers[k - 1]!.end, numbers[k]!.at);
	const operator = (k: number) => OPERATOR_GAP.test(gap(k)) || (/^[-−–+]/.test(numbers[k]!.text) && SIGN_GAP.test(gap(k)));
	const inputs = new Set<number>();
	let run: number[] = [];
	for (let k = 0; k < numbers.length; k++) {
		if (run.length && operator(k)) { run.push(k); continue; }
		if (run.length > 1 && RESULT_GAP.test(gap(k))) for (const j of run) inputs.add(j);
		run = [k];
	}
	return inputs;
}

function inContext(text: string, numbers: readonly StatedNumber[], answers: NumericAnswers): Said[] {
	const own = ownWords(answers);
	const inputs = inputsOf(text, numbers);
	const said: Said[] = [];
	for (const [k, number] of numbers.entries()) {
		const before = text.slice(0, number.at);
		const backReference = /\bthe\s*\$?\s*$/i.test(before) && numbers.slice(0, k).some(n => Math.abs(n.value) === Math.abs(number.value));
		const label = NAMING.test(before) && number.unit === null && Number.isInteger(number.value);
		const previous = said.findLast(s => !s.input)?.number.end ?? 0;
		const boundary = [...before.matchAll(CLAUSE_START)].at(-1);
		const clause = text.slice(Math.max(previous, boundary ? boundary.index + boundary[0].length : 0), number.at);
		said.push({ number, input: inputs.has(k), naming: backReference || label, onlyFor: valueNamed(clause, own) });
	}
	return said;
}

type Verdict = "match" | "unsigned" | "opposite" | "miss";

function mark(i: number, answers: NumericAnswers, said: readonly Said[], millions: boolean): NumericMark {
	const answer = answers[i]!;
	const verdict = (n: StatedNumber): Verdict => {
		if (!fits(n, answer)) return "miss";
		const values = readings(n, answer, millions);
		if (values.some(value => within(value, answer))) return "match";
		if (answer.value !== 0 && values.some(value => within(-value, answer))) return n.signed ? "opposite" : "unsigned";
		return "miss";
	};
	const anywhere = said.filter(s => couldAnswer(s.number, answer));
	const forValue = anywhere.filter(s => s.onlyFor === null || s.onlyFor === i);
	const claimed = forValue.filter(s => !s.input && !s.naming);
	const claims = (claimed.length ? claimed : forValue).map(s => ({ ...s, verdict: verdict(s.number) }));
	const first = (...verdicts: Verdict[]) => claims.find(c => verdicts.includes(c.verdict))?.number;
	const match = first("match"), disagrees = first("opposite", "miss");
	const namedForIt = answers.length === 1 || said.every(s => s.onlyFor === null) || claims.some(c => c.onlyFor === i && c.verdict === "match");
	if (match && !disagrees && namedForIt) return { status: "correct", given: match };
	const agrees = match ?? anywhere.find(s => verdict(s.number) === "match")?.number;
	if (agrees) return { status: "unclear", given: agrees, other: disagrees ?? null };
	if (!claims.length) return { status: "missing" };
	const size = first("unsigned", "opposite"), miss = first("miss");
	if (size) return miss ? { status: "unclear", given: size, other: miss } : { status: "sign", given: size };
	return { status: "wrong", given: claims.at(-1)!.number };
}

/** Check each numeric answer against every number the learner stated for it in `text`. */
export function checkNumeric(answers: NumericAnswers, text: string): NumericResult[] {
	const said = inContext(text, readNumbers(text), answers);
	const millions = !answers.some(a => labelScale(a.label) !== null);
	return answers.map((answer, i) => ({ answer, mark: mark(i, answers, said, millions) }));
}
