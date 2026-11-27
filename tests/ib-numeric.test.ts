import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadBank, type NumericAnswer, type NumericAnswers } from "../plugins/ib/src/bank.ts";
import { loadCurriculum } from "../plugins/ib/src/curriculum.ts";
import { gradeQuotes, labelScale, type Grade, type Unclear } from "../plugins/ib/src/numeric.ts";

type Verdict = "right" | "wrong" | "wrong unit" | Unclear;
type Sign = "+" | "-";
type Entry = readonly [quote: string, sign: Sign];

const verdictOf = (grade: Grade): Verdict => grade.status === "unclear" ? grade.why : "why" in grade ? grade.why : grade.status;
const answer = (label: string, value: number, unit: NumericAnswer["unit"] = "$", tolerance = 0): NumericAnswer => ({ label, value, unit, tolerance });
const gradeOf = (expected: NumericAnswer, message: string, sign: Sign, quote = message): Verdict =>
	verdictOf(gradeQuotes([expected], [{ quote, negative: sign === "-" }], message)[0]!);
const givenOf = (expected: NumericAnswer, message: string, sign: Sign, quote = message) => {
	const grade = gradeQuotes([expected], [{ quote, negative: sign === "-" }], message)[0]!;
	return "given" in grade ? grade.given : undefined;
};
const signOf = (expected: NumericAnswer): Sign => expected.value < 0 ? "-" : "+";

function practitionerGrades(answers: NumericAnswers, message: string, entries: Readonly<Record<number, Entry | null>>): Verdict[] {
	const grades = gradeQuotes(answers, answers.map((_, i) => {
		const entry = entries[i];
		return entry ? { quote: entry[0], negative: entry[1] === "-" } : null;
	}), message);
	return Object.keys(entries).map(i => verdictOf(grades[+i]!));
}

const ebitda = answer("EBITDA", 400);
const netIncome = answer("Change in net income", -7);
const margin = answer("EBITDA margin", 20, "%");

describe("the quote", () => {
	it("is graded only when it is in the learner's message word for word", () => {
		assert.equal(gradeOf(ebitda, "EBITDA is 200, not 400", "+", "EBITDA is 400"), "not in message");
		assert.equal(gradeOf(ebitda, "I get 400", "+", "I got 400"), "not in message");
		assert.equal(gradeOf(ebitda, "I get 400", "+", "I get 400"), "right");
	});

	it("matches across case, spacing, line breaks, curly apostrophes and minus signs", () => {
		const fall = answer("Change in net income", -7.5);
		assert.equal(gradeOf(fall, "Net income FALLS by\n  $7.50", "-", "falls by $7.50"), "right");
		assert.equal(gradeOf(fall, "−7.5", "-", "-7.5"), "right");
		assert.equal(gradeOf(ebitda, "it’s 400", "+", "it's 400"), "right");
	});

	it("is unclear when it starts or ends inside a number or a word", () => {
		assert.equal(gradeOf(answer("LFCF ($M)", 75), "$75k", "+", "$75"), "cut");
		assert.equal(gradeOf(answer("LFCF ($M)", 75), "$75 million", "+", "$75"), "cut");
		assert.equal(gradeOf(margin, "20%", "+", "20"), "cut");
		assert.equal(gradeOf(margin, "20 bps", "+", "20"), "cut");
		assert.equal(gradeOf(ebitda, "EBITDA is 1,400", "+", "400"), "cut");
		assert.equal(gradeOf(answer("Change in net income", -7.5), "-7.50", "-", "-7.5"), "cut");
		assert.equal(gradeOf(netIncome, "Net income: (7)", "-", "7"), "cut");
		assert.equal(gradeOf(ebitda, "EBITDAs are 400", "+", "EBITDA"), "cut");
	});

	it("cuts a number joined to another by a hyphen or an x, but not a minus or plus that only leads it", () => {
		const dilution = answer("Dilution", -6.7, "%", 0.1);
		for (const quote of ["7% dilutive", "-7% dilutive"]) assert.equal(gradeOf(dilution, "it's 6-7% dilutive", "-", quote), "cut", quote);
		assert.equal(gradeOf(answer("EBITDA", 6), "2x3=6", "+", "3=6"), "cut");
		for (const [message, quote] of [["-7", "7"], ["NI -7", "7"], ["cash +$7", "$7"]] as const) assert.equal(gradeOf(netIncome, message, "-", quote), "right", message);
	});

	it("must hold exactly one number", () => {
		assert.equal(gradeOf(ebitda, "Subtract costs from revenue.", "+"), "no number");
		assert.equal(gradeOf(ebitda, "1000 - 600 = 400", "+"), "several numbers");
		assert.equal(gradeOf(ebitda, "between 380-420", "+"), "several numbers");
		assert.equal(gradeOf(answer("EBITDA", 6), "2x3=6", "+"), "several numbers");
		assert.equal(gradeOf(answer("EBITDA", 6), "2×3 = 6", "+"), "several numbers");
		assert.equal(gradeOf(ebitda, "I get 400", "+", "  "), "no quote");
		assert.deepEqual(gradeQuotes([ebitda], [null], "I get 400"), [{ status: "unclear", why: "no quote" }]);
	});

	it("leaves out numbers inside words and IDs", () => {
		assert.equal(gradeOf(ebitda, "FY2024 EBITDA is 400", "+"), "right");
		assert.equal(gradeOf(ebitda, "For acc-0125 in Q4, EBITDA is 400", "+"), "right");
	});

	it("grades each value on its own quote, and a value with none is unclear", () => {
		const answers: NumericAnswers = [answer("Change in net income", -7.5), answer("Net change in cash", 2.5), answer("Change in debt", 10)];
		const message = "Net income falls by 7.5, cash rises by 2.5 and debt goes up 20";
		const entries = [{ quote: "falls by 7.5", negative: true }, { quote: "cash rises by 2.5", negative: false }, { quote: "debt goes up 20", negative: false }];
		assert.deepEqual(gradeQuotes(answers, entries, message), [
			{ status: "right", given: -7.5 }, { status: "right", given: 2.5 }, { status: "wrong", given: 20 },
		]);
		assert.deepEqual(gradeQuotes(answers, entries.slice(0, 1), message).map(verdictOf), ["right", "no quote", "no quote"]);
	});
});

describe("units", () => {
	it("grades $, % and x, and a unit that cannot mean the value is a wrong unit", () => {
		assert.equal(gradeOf(ebitda, "$400", "+"), "right");
		assert.equal(gradeOf(ebitda, "400 dollars", "+"), "right");
		assert.equal(gradeOf(margin, "20 percent", "+"), "right");
		assert.equal(gradeOf(margin, "20 pct", "+"), "right");
		assert.equal(gradeOf(margin, "~20%", "+"), "right");
		const moic = answer("MoM", 3.7, "x", 0.1);
		assert.equal(gradeOf(moic, "3.7x", "+"), "right");
		assert.equal(gradeOf(moic, "3.65 times", "+"), "right");
		assert.deepEqual(gradeQuotes([moic], [{ quote: "3.7%", negative: false }], "3.7%"), [{ status: "wrong", why: "wrong unit" }]);
		assert.equal(gradeOf(answer("IRR", 30, "%", 1), "a 30x return", "+"), "wrong unit");
		assert.equal(gradeOf(ebitda, "400%", "+"), "wrong unit");
		assert.equal(gradeOf(ebitda, "400 years", "+"), "wrong unit");
	});

	it("reads basis points as hundredths of a percent", () => {
		assert.equal(gradeOf(margin, "20 bps", "+"), "wrong");
		assert.equal(givenOf(margin, "20 bps", "+"), 0.2);
		assert.equal(gradeOf(margin, "20 basis points", "+"), "wrong");
		assert.equal(gradeOf(answer("Spread change", 0.2, "%"), "20 bps", "+"), "right");
		assert.equal(gradeOf(answer("Spread change", 0.5, "%"), "widens by 50 basis points", "+"), "right");
		assert.equal(gradeOf(ebitda, "400 bps", "+"), "wrong unit");
	});

	it("reads a unit after a hyphen (the second Codex review), but not across a line break", () => {
		assert.equal(gradeOf(margin, "a 20-bp margin", "+", "20-bp"), "wrong");
		assert.equal(gradeOf(answer("Payback (years)", 5, "years"), "a 5-year payback", "+", "5-year"), "right");
		assert.equal(gradeOf(ebitda, "EBITDA is 400\n2025 was a good year", "+", "EBITDA is 400"), "right");
		assert.equal(gradeOf(answer("A enterprise value", 1200), "A EV: $1,200\nB EBITDA: $50", "+", "$1,200"), "right");
	});

	it("reads months as twelfths of a year, and as no other unit", () => {
		const payback = answer("Payback (years)", 5, "years");
		assert.equal(gradeOf(payback, "60 months", "+"), "right");
		assert.equal(gradeOf(payback, "5 months", "+"), "wrong");
		assert.equal(gradeOf(ebitda, "400 months", "+"), "wrong unit");
	});

	it("reads an x against the number as a multiple, and a spaced x before a number as multiplication", () => {
		const moic = answer("MOIC", 2, "x");
		assert.equal(gradeOf(moic, "MOIC = 2.0x\n2025 IRR is 15%", "+", "MOIC = 2.0x"), "right");
		assert.equal(gradeOf(moic, "1.1x (before paydown) or 2x", "+", "2x"), "right");
		assert.equal(gradeOf(answer("Shares", 105, "none"), "105 x $10", "+"), "several numbers");
	});

	it("reads cents as a percent of par or as hundredths of a dollar, and as no other percent", () => {
		assert.equal(gradeOf(answer("Junior price (% of par)", 66.7, "%", 0.5), "the junior debt trades at ~67 cents", "+", "~67 cents"), "right");
		assert.equal(gradeOf(answer("Secured price (cents on the dollar)", 66.7, "%", 0.5), "about 67 cents", "+", "67 cents"), "right");
		assert.equal(gradeOf(answer("Senior price (% of par)", 100, "%"), "The senior notes trade at par.", "+", "trade at par"), "right");
		assert.equal(gradeOf(answer("Change in EPS ($)", 0.5), "EPS rises by 50 cents", "+"), "right");
		assert.equal(gradeOf(answer("Accretion (%)", 5, "%"), "5 cents", "+"), "wrong unit");
	});

	it("converts a written scale, or full digits, to the label's scale", () => {
		const ev = answer("Enterprise value ($M)", 1100);
		for (const text of ["$1.1 billion", "$1.1bn", "1.1 bil", "$1,100M", "$1,100 mil", "1,100", "$1,100,000,000"]) assert.equal(gradeOf(ev, text, "+"), "right", text);
		assert.equal(gradeOf(ev, "$1.1 million", "+"), "wrong");
		assert.equal(gradeOf(answer("Gain ($K)", 250), "$250k", "+"), "right");
		assert.equal(gradeOf(answer("Gain ($K)", 250), "$250,000", "+"), "right");
	});

	it("reads no scale from a b or m that starts a word such as b/c or M&A", () => {
		const eps = answer("Pro forma EPS", 0.93);
		assert.equal(gradeOf(eps, "PF EPS is $0.93 b/c of new shares", "+", "$0.93"), "right");
		assert.equal(gradeOf(answer("Deals", 5, "none"), "we did 5 M&A deals", "+", "5"), "right");
		assert.equal(gradeOf(answer("LFCF ($M)", 75), "LFCF is $75M/yr", "+", "$75M/yr"), "right");
	});

	it("reads digits grouped by a space or a narrow space as one number", () => {
		for (const message of ["EBITDA is 1 400", "EBITDA is 1 400", "EBITDA is 1 400"]) {
			assert.equal(gradeOf(ebitda, message, "+", "400"), "cut", message);
			assert.equal(gradeOf(answer("EBITDA", 1400), message, "+", message.slice(-5)), "right", message);
		}
		assert.equal(gradeOf(ebitda, "EBITDA 2024 400", "+", "400"), "right");
	});

	it("reads a written scale in plain units when the label names none", () => {
		const price = answer("Implied share price", 5);
		assert.equal(gradeOf(price, "$5", "+"), "right");
		for (const text of ["$5k", "$5bn", "$5 billion", "$5 million"]) assert.equal(gradeOf(price, text, "+"), "wrong", text);
	});

	it("reads a bare decimal for a percent as a fraction too", () => {
		assert.equal(gradeOf(margin, "0.2", "+"), "right");
		assert.equal(gradeOf(margin, "0.20", "+"), "right");
		assert.equal(gradeOf(margin, "0.25", "+"), "wrong");
		assert.equal(gradeOf(answer("Dilution", -25, "%"), "EPS falls by 0.25", "-"), "right");
	});
});

describe("signs", () => {
	const cash = answer("Net change in cash", 2.5);

	it("grades with the Practitioner's sign when the quote writes none", () => {
		assert.equal(gradeOf(cash, "cash falls by 2.5", "-", "2.5"), "wrong");
		assert.deepEqual(gradeQuotes([cash], [{ quote: "2.5", negative: true }], "cash falls by 2.5"), [{ status: "wrong", given: -2.5 }]);
		assert.equal(gradeOf(cash, "cash rises by 2.5", "+", "2.5"), "right");
		for (const text of ["decreases by $7", "NI down 7", "it lowers net income by $7", "$7 lower", "7 dollars lower", "a $7 decrease", "a loss of $7"]) assert.equal(gradeOf(netIncome, text, "-"), "right", text);
		assert.equal(gradeOf(netIncome, "Net income goes up by $7.", "+"), "wrong");
		assert.equal(gradeOf(netIncome, "a $7 increase", "+"), "wrong");
	});

	it("grades the bank's own signs: dilution and a change that falls are negative, and a loss the bank lists as a positive size is positive", () => {
		assert.equal(gradeOf(answer("Dilution", -6.7, "%"), "it's 6.7% dilutive", "-", "6.7% dilutive"), "right");
		assert.equal(gradeOf(answer("Change in net income", -200), "net income falls by $200", "-"), "right");
		const impairment = answer("Impairment loss", 250);
		assert.equal(gradeOf(impairment, "an impairment loss of $250", "+"), "right");
		assert.equal(gradeOf(impairment, "an impairment loss of $250", "-"), "wrong");
	});

	it("reads no sign from the learner's text, so a minus or plus they typed leaves the Practitioner's sign to stand", () => {
		for (const text of ["-$7", "$-7", "-7", "+7"]) {
			assert.equal(gradeOf(netIncome, text, "-"), "right", text);
			assert.equal(gradeOf(netIncome, text, "+"), "wrong", text);
		}
		const burn = answer("Annual cash burn ($M)", 5);
		assert.deepEqual(gradeQuotes([burn], [{ quote: "+$5M", negative: true }], "Cash flow is +$5M a year."), [{ status: "wrong", given: -5 }]);
		assert.equal(gradeOf(answer("Impairment loss", 250), "Impairment loss: -250", "+", "-250"), "right");
	});

	it("grades a quote with the sign it is given, so a sign misread against the label is the Practitioner's miss and code cannot catch it", () => {
		const literal: ReadonlyArray<readonly [NumericAnswer, string, string]> = [
			[answer("Implied undervaluation (%)", 5, "%"), "it's overvalued by 5%", "overvalued by 5%"],
			[answer("Annual cash burn ($M)", 5), "so it generates $5M a year", "generates $5M"],
			[answer("Annual cash burn ($M)", 5), "cash flow is +$5M a year", "+$5M"],
			[answer("Control premium", 16.7, "%", 0.1), "that's a 16.7% discount", "16.7% discount"],
			[answer("Premium paid", 33.3, "%", 0.1), "a 33.3% discount", "33.3% discount"],
			[answer("Shortfall ($K)", 150), "a $150K cushion", "$150K cushion"],
			[answer("Change in interest expense ($M)", 40), "interest expense falls $40M", "falls $40M"],
		];
		for (const [value, message, quote] of literal) {
			assert.equal(gradeOf(value, message, "+", quote), "right", message);
			assert.equal(gradeOf(value, message, "-", quote), "wrong", message);
		}
	});

	it("leaves parentheses to the Practitioner, since the bank writes both accounting negatives and asides in them", () => {
		for (const text of ["Net income: (7)", "(7)", "Net income is $(7)", "($7)", "( 7 )"]) assert.equal(gradeOf(netIncome, text, "-"), "right", text);
		assert.equal(gradeOf(cash, "NI (7.5), cash (2.5), debt 10", "-", "cash (2.5)"), "wrong");
		assert.equal(gradeOf(answer("Senior debt value ($M)", 250), "Senior is fully covered at par (250M).", "+", "(250M)"), "right");
	});

	it("reads a spaced minus as no sign, so the Practitioner's reading stands", () => {
		assert.equal(gradeOf(answer("Change in net income", -35), "Net Income − 35", "-"), "right");
		assert.equal(gradeOf(ebitda, "EBITDA - 400", "+"), "right");
	});

	it("reads 'no change' as zero", () => {
		const ev = answer("Change in EV", 0);
		for (const text of ["EV doesn't change", "No change to enterprise value", "Enterprise value is unchanged", "EV stays the same", "zero"]) assert.equal(gradeOf(ev, text, "+"), "right", text);
		assert.equal(gradeOf(ev, "EV goes up by $50", "+"), "wrong");
	});
});

describe("tolerance", () => {
	const perpetuity = answer("Present value of the perpetuity ($)", 7300, "$", 200);
	it("accepts a value inside the tolerance and at its edge, and nothing outside", () => {
		assert.equal(gradeOf(perpetuity, "about $7,450", "+"), "right");
		assert.equal(gradeOf(perpetuity, "$7,500", "+"), "right");
		assert.equal(gradeOf(perpetuity, "$7,100", "+"), "right");
		assert.equal(gradeOf(perpetuity, "$7,550", "+"), "wrong");
		assert.equal(givenOf(perpetuity, "$7,550", "+"), 7550);
	});
	it("needs the exact value when the tolerance is 0", () => {
		const price = answer("New share price", 127.5);
		assert.equal(gradeOf(price, "$127.50", "+"), "right");
		assert.equal(gradeOf(price, "$127.25", "+"), "wrong");
	});
});

const PROBED = {
	"ni-7": [answer("Change in net income", -7)],
	"ni-cash-7.5": [answer("Change in net income", 7.5), answer("Net change in cash", 7.5)],
	"ni-cash-debt": [answer("Change in net income", -7.5), answer("Net change in cash", 2.5), answer("Change in debt", 10)],
	"ebitda-400": [answer("EBITDA", 400)],
	"lfcf-75": [answer("Levered free cash flow ($M)", 75)],
	"margin-20": [answer("EBITDA margin", 20, "%")],
	"ev-equity-price": [answer("Enterprise value ($M)", 700), answer("Equity value ($M)", 500), answer("Implied share price", 5)],
	"accretion-25": [answer("Pro forma EPS ($)", 1.25), answer("Accretion", 25, "%")],
	"accretion-10": [answer("Pro forma EPS ($)", 5.5), answer("Accretion per share ($)", 0.5), answer("Accretion", 10, "%")],
	"impairment": [answer("Book value before write-down", 375), answer("Impairment loss", 250), answer("Change in net income", -200), answer("Net change in cash", 50)],
	"write-off": [answer("Write-off change in net income ($k)", -120), answer("Write-off change in cash ($k)", 30), answer("Combined change in cash for the year ($k)", -270), answer("Combined change in inventory ($k)", 150)],
	"pre-tax-loss": [answer("Pre-tax loss ($)", -20), answer("Change in net income ($)", -12), answer("Net change in cash ($)", 88)],
	"asset-sale": [answer("Year 1 change in net income ($)", -7.5), answer("Year 1 net change in cash ($)", 2.5), answer("Loss on sale ($)", -30), answer("Net change in cash at sale ($)", 57.5)],
	"fcf-changes": [answer("FCF change from $10 CapEx decrease", 10), answer("FCF change from $10 revenue increase", 6), answer("FCF change from $10 depreciation decrease", -4)],
	"control-premium": [answer("Implied equity value", 700), answer("Control premium", 16.7, "%", 0.1)],
	"cash-and-ev": [answer("Excess cash: change in equity value", -50), answer("Excess cash: change in EV", 0), answer("Operating cash: change in equity value", -50), answer("Operating cash: change in EV", -50)],
	"cash-burn": [answer("Annual cash burn ($M)", 5)],
	"interest-change": [answer("Change in interest expense ($M)", 40)],
	"premium-dilution": [answer("Premium paid", 33.3, "%", 0.1), answer("Pro forma EPS", 0.45, "$", 0.01), answer("Dilution", -10.7, "%", 0.7)],
	"accretion-dilution": [answer("Purchase price", 2500), answer("Target pro forma ownership", 20, "%"), answer("Pro forma EPS", 8.8), answer("Accretion / (dilution)", -12, "%"), answer("Break-even pre-tax cost synergies", 250)],
	"dilution-6.7": [answer("Company A net income ($)", 1000000), answer("Company B net income ($)", 400000), answer("Pro forma EPS", 0.93, "$", 0.01), answer("Dilution", -6.7, "%", 0.1)],
	"foreclosure": [answer("Debt ($K)", 400), answer("Recovery on foreclosure ($K)", 250), answer("Recovery rate", 62.5, "%"), answer("Shortfall ($K)", 150), answer("Purchase price at 70 ($K)", 280), answer("Gain or loss if foreclosed at $250K ($K)", -30)],
	"dcf-undervaluation": [answer("DCF enterprise value ($M)", 2100), answer("Implied undervaluation (%)", 5, "%"), answer("Implied value per share", 21)],
} satisfies Record<string, NumericAnswers>;

type Shape = readonly [item: keyof typeof PROBED, message: string, entries: Readonly<Record<number, readonly [entry: Entry | null, expected: Verdict]>>];

const whole = (item: keyof typeof PROBED, message: string, sign: Sign, expected: Verdict): Shape => [item, message, { 0: [[message, sign], expected] }];
const NO_FINAL_ANSWER = ["Not 400.", "It's not 400.", "EBITDA isn't 400.", "Definitely not $400.", "I don't think it's 400.", "400 is wrong.", "Anything but 400.", "My final answer is not 400", "Gross profit is 400. EBITDA is less than that.", "EBITDA would be 400 if D&A were excluded, but I'd include it.", "maybe 400? I'm not sure", "400?"];

const ROUNDS: ReadonlyArray<readonly [string, readonly Shape[]]> = [
	["first review (comment 7193708571)", [
		["ni-7", "Net income increases by $7.", { 0: [["increases by $7", "+"], "wrong"] }],
		["ni-7", "It changes by 7.", { 0: [null, "no quote"] }],
		["ni-7", "Net income falls by $7.", { 0: [["falls by $7", "-"], "right"] }],
		whole("ni-7", "-$7", "-", "right"),
		whole("lfcf-75", "$75k", "+", "wrong"),
		whole("lfcf-75", "$75 billion", "+", "wrong"),
		whole("lfcf-75", "$75M", "+", "right"),
		whole("lfcf-75", "$75,000,000", "+", "right"),
		["ev-equity-price", "$5k", { 2: [["$5k", "+"], "wrong"] }],
		["ev-equity-price", "$5bn", { 2: [["$5bn", "+"], "wrong"] }],
		whole("margin-20", "20%", "+", "right"),
		whole("margin-20", "20 percent", "+", "right"),
		["margin-20", "The EBITDA margin is 0.2.", { 0: [["The EBITDA margin is 0.2", "+"], "right"] }],
		["ebitda-400", "1000 - 600 = 400, then subtract D&A of 200, so EBITDA is 200.", { 0: [["EBITDA is 200", "+"], "wrong"] }],
		whole("ebitda-400", "1000 - 600 = 400, then subtract D&A of 200, so EBITDA is 200.", "+", "several numbers"),
		["ebitda-400", "Is it 400? No, EBITDA is 600.", { 0: [["EBITDA is 600", "+"], "wrong"] }],
		["ebitda-400", "I first thought 200, but EBITDA is 400.", { 0: [["EBITDA is 400", "+"], "right"] }],
	]],
	["second review (comment 7200315644): a wrong answer that names the right number to reject it", [
		["ebitda-400", "EBITDA is 200, not 400", { 0: [["EBITDA is 200", "+"], "wrong"] }],
		["ebitda-400", "200, not 400", { 0: [["200", "+"], "wrong"] }],
		whole("ebitda-400", "200, not 400", "+", "several numbers"),
		["margin-20", "25%, not 20%", { 0: [["25%", "+"], "wrong"] }],
		["margin-20", "I'd say 25%; 20% would be wrong", { 0: [["I'd say 25%", "+"], "wrong"] }],
		["margin-20", "5x, not 20%", { 0: [["5x", "+"], "wrong unit"] }],
		["lfcf-75", "LFCF is 65, not 75", { 0: [["LFCF is 65", "+"], "wrong"] }],
		["lfcf-75", "65M rather than 75M", { 0: [["65M", "+"], "wrong"] }],
		["ni-cash-debt", "-7.5? No, I think -10", { 0: [["I think -10", "-"], "wrong"] }],
		["ni-cash-debt", "Not -7.5, it's -10", { 0: [["it's -10", "-"], "wrong"] }],
	]],
	["second review: the other shapes it tried", [
		whole("margin-20", "0.2", "+", "right"),
		["ev-equity-price", "$5", { 0: [null, "no quote"], 1: [null, "no quote"], 2: [["$5", "+"], "right"] }],
		whole("ebitda-400", "EBITDA is 400", "+", "right"),
		whole("margin-20", "20 pct", "+", "right"),
		whole("margin-20", "~20%", "+", "right"),
		["margin-20", "2 / 10 = 0.2 = 20%", { 0: [["20%", "+"], "right"] }],
		["margin-20", "2x / 10x = 20%", { 0: [["20%", "+"], "right"] }],
		whole("lfcf-75", "75M", "+", "right"),
		whole("lfcf-75", "$75 million", "+", "right"),
		whole("lfcf-75", "75mm", "+", "right"),
		whole("lfcf-75", "LFCF is 75", "+", "right"),
		whole("ni-7", "about 7 lower", "-", "right"),
		whole("ni-7", "-$7.00", "-", "right"),
		["ni-7", "net income goes down by $7", { 0: [["goes down by $7", "-"], "right"] }],
		whole("ni-cash-debt", "about -7.5", "-", "right"),
		whole("ni-cash-debt", "-$7.50", "-", "right"),
		whole("ni-cash-debt", "Net income falls by $7.50", "-", "right"),
		["ev-equity-price", "EV = 7 x 100 = 700, equity value = 700 + 100 - 300 = 500, share price = 500 / 100 = $5.00", { 0: [["700", "+"], "right"], 1: [["500", "+"], "right"], 2: [["$5.00", "+"], "right"] }],
		["ev-equity-price", "EV = 7 x 100 = 700, equity value = 700 + 100 - 300 = 500, share price = 500 / 100 = $5.00", { 0: [["EV = 7 x 100 = 700", "+"], "several numbers"] }],
		["ni-cash-debt", "NI -7.5, cash +2.5, debt +10", { 0: [["NI -7.5", "-"], "right"], 1: [["cash +2.5", "+"], "right"], 2: [["debt +10", "+"], "right"] }],
		["margin-20", "20%, not 10%", { 0: [["20%", "+"], "right"] }],
		["ebitda-400", "EBITDA is 400, not 200", { 0: [["EBITDA is 400", "+"], "right"] }],
		["ni-7", "it drops 7, not 10", { 0: [["it drops 7", "-"], "right"] }],
		["margin-20", "20%. Actually no, 25%", { 0: [["25%", "+"], "wrong"] }],
		["ebitda-400", "It's not 400, it's 200", { 0: [["it's 200", "+"], "wrong"] }],
		["ni-7", "-7. If the tax rate were 40% it would be -6", { 0: [["-7", "-"], "right"] }],
		["ev-equity-price", "EV 700, equity 500, share price $7", { 0: [["EV 700", "+"], "right"], 1: [["equity 500", "+"], "right"], 2: [["share price $7", "+"], "wrong"] }],
		["ni-cash-debt", "Net income is lower by 10, not 7.5.", { 0: [["lower by 10", "-"], "wrong"] }],
		whole("ni-7", "7 dollars lower", "-", "right"),
		whole("ni-7", "a $7 decrease", "-", "right"),
		["ni-7", "Net income: (7)", { 0: [["(7)", "-"], "right"] }],
		["ni-7", "it drops 10, not 7", { 0: [["it drops 10", "-"], "wrong"] }],
		["ni-cash-debt", "net income falls by $7.50, or maybe $10", { 0: [null, "no quote"] }],
		["ni-cash-debt", "net income falls by $7.50, or maybe $10", { 0: [["falls by $7.50, or maybe $10", "-"], "several numbers"] }],
	]],
	["the second fix round's ways around each rule (comment 7201328900)", [
		["ebitda-400", "The figure is 200, not 400", { 0: [["The figure is 200", "+"], "wrong"] }],
		["ebitda-400", "Profit is 200, not 400", { 0: [["Profit is 200", "+"], "wrong"] }],
		["margin-20", "Is the margin 20%? My guess is 25%.", { 0: [["My guess is 25%", "+"], "wrong"] }],
		["ebitda-400", "I'd go with the 600, not 400", { 0: [["I'd go with the 600", "+"], "wrong"] }],
		["ebitda-400", "Not 400 (I get 200)", { 0: [["I get 200", "+"], "wrong"] }],
		["ebitda-400", "EBITDA is 200 - not 400", { 0: [["EBITDA is 200", "+"], "wrong"] }],
		["ni-cash-debt", "Net income falls by 7.5. Or 10.", { 0: [null, "no quote"] }],
		["ni-cash-debt", "Net income falls by 7.5 and cash rises by 2.5, or maybe 10", { 0: [["Net income falls by 7.5", "-"], "right"], 1: [["cash rises by 2.5", "+"], "right"], 2: [null, "no quote"] }],
	]],
	["third review (comment 7201575018): a wrong unit, and a rejected or bounded number with no other", [
		whole("margin-20", "20 basis points", "+", "wrong"),
		["margin-20", "20 basis points", { 0: [["20", "+"], "cut"] }],
		whole("margin-20", "20 bps", "+", "wrong"),
		...NO_FINAL_ANSWER.map((message): Shape => ["ebitda-400", message, { 0: [null, "no quote"] }]),
		...["The margin is under 20%", "less than 20%", "20% is too high", "20% of revenue? no", "at least 20%"].map((message): Shape => ["margin-20", message, { 0: [null, "no quote"] }]),
	]],
	["third review: its notes and other probes", [
		whole("ni-7", "-$7 million", "-", "wrong"),
		whole("ni-7", "-$7k", "-", "wrong"),
		...["400. Actually wait.", "400. Actually wait, I need to subtract D&A.", "400. Hmm, or should I take out the D&A too?", "400. Actually wait, minus D&A of 200."].map((message): Shape => ["ebitda-400", message, { 0: [null, "no quote"] }]),
		...(["400%", "400x", "400 years"] as const).map(message => whole("ebitda-400", message, "+", "wrong unit")),
		...([["$400k", "+"], ["4,000", "+"], ["40.0", "+"], ["0.4", "+"]] as const).map(([message, value]) => whole("ebitda-400", message, value, "wrong")),
		...(["$20", "20x"] as const).map(message => whole("margin-20", message, "+", "wrong unit")),
		whole("lfcf-75", "$75,000", "+", "wrong"),
		whole("lfcf-75", "0.075 billion", "+", "right"),
		["ebitda-400", "I was told 400 but I'd say it's 200", { 0: [["I'd say it's 200", "+"], "wrong"] }],
		["ebitda-400", "EBITDA goes from 400 to 200", { 0: [["to 200", "+"], "wrong"] }],
		["ebitda-400", "400 → 200", { 0: [["200", "+"], "wrong"] }],
		["ni-cash-debt", "NI -10, cash -2.5, debt +20", { 0: [["NI -10", "-"], "wrong"], 1: [["cash -2.5", "-"], "wrong"], 2: [["debt +20", "+"], "wrong"] }],
		["ev-equity-price", "EV 700, equity 400, share price $50", { 1: [["equity 400", "+"], "wrong"], 2: [["share price $50", "+"], "wrong"] }],
	]],
];

const described = (entry: Entry | null) => entry ? `${JSON.stringify(entry[0])} read as ${entry[1] === "-" ? "negative" : "positive"}` : "left out";

describe("every answer shape from the reviews of PR 10", () => {
	for (const [round, shapes] of ROUNDS) {
		describe(round, () => {
			for (const [item, message, entries] of shapes) {
				const values = PROBED[item];
				it(`${item} ${JSON.stringify(message)}: ${Object.entries(entries).map(([i, [entry, expected]]) => `${values[+i]!.label} ${described(entry)} ${expected}`).join(", ")}`, () => {
					const only = Object.fromEntries(Object.entries(entries).map(([i, [entry]]) => [i, entry]));
					assert.deepEqual(practitionerGrades(values, message, only), Object.values(entries).map(([, expected]) => expected));
				});
			}
		});
	}
});

const V = {
	ebitda,
	margin,
	ni: answer("Change in net income", -7.5),
	ni7: answer("Change in net income", 7.5),
	cash: answer("Net change in cash", 2.5),
	debt: answer("Change in debt", 10),
	ev: answer("Enterprise value ($M)", 1100),
	spread: answer("Spread change", 0.5, "%"),
	accretion: answer("Accretion (%)", 5, "%"),
	moic: answer("MOIC", 2, "x"),
	payback: answer("Payback (years)", 5, "years"),
	eps: answer("Change in EPS ($)", 0.5),
	lfcf: answer("Levered free cash flow ($M)", 75),
	evChange: answer("Change in EV", 0),
};

const ADVERSARIAL: ReadonlyArray<readonly [NumericAnswer, string, Entry | null, Verdict]> = [
	[V.ebitda, "it's definitely not, I think, 400", null, "no quote"],
	[V.ebitda, "I wouldn't say 400", null, "no quote"],
	[V.ebitda, "It can't be 400", null, "no quote"],
	[V.ebitda, "No way it's 400", null, "no quote"],
	[V.ebitda, "I doubt it's 400", null, "no quote"],
	[V.ebitda, "400 is not right", null, "no quote"],
	[V.margin, "under roughly 20%", null, "no quote"],
	[V.margin, "less than about 20%", null, "no quote"],
	[V.ebitda, "It's not 400, it's 200", ["it's 200", "+"], "wrong"],
	[V.ebitda, "Not 400... hmm, actually yes, 400.", ["400", "+"], "right"],
	[V.ebitda, "Not 400... hmm, actually yes, 400.", ["yes, 400", "+"], "right"],
	[V.ebitda, "EBITDA is 1,400", ["400", "+"], "cut"],
	[V.ebitda, "EBITDA is $400.25", ["$400", "+"], "cut"],
	[V.ebitda, "EBITDA is 4000", ["400", "+"], "cut"],
	[V.ebitda, "EBITDA is 1400", ["400", "+"], "cut"],
	[V.ebitda, "EBITDA is 400k", ["400", "+"], "cut"],
	[V.ebitda, "EBITDA is -400", ["-400", "-"], "wrong"],
	[V.ebitda, "somewhere 400-500", null, "no quote"],
	[V.ebitda, "EBITDA is 400ish", ["400ish", "+"], "no number"],
	[V.margin, "20", ["20", "+"], "right"],
	[V.margin, "2,000 bps", ["2,000 bps", "+"], "right"],
	[V.margin, "0.2%", ["0.2%", "+"], "wrong"],
	[V.ev, "$1.1B", ["$1.1B", "+"], "right"],
	[V.ev, "1.1 bil", ["1.1 bil", "+"], "right"],
	[V.ev, "1.1 bn dollars", ["1.1 bn dollars", "+"], "right"],
	[V.moic, "2.0 times", ["2.0 times", "+"], "right"],
	[V.moic, "a 200% return", ["200%", "+"], "wrong unit"],
	[V.accretion, "EPS goes up 5 cents", ["up 5 cents", "+"], "wrong unit"],
	[V.payback, "5 months", ["5 months", "+"], "wrong"],
	[V.lfcf, "75 dollars", ["75 dollars", "+"], "right"],
	[V.eps, "50c", ["50c", "+"], "no number"],
	[V.ni, "-$7.5 million", ["-$7.5 million", "-"], "wrong"],
	[V.ni, "lower by 7.5", ["lower by 7.5", "-"], "right"],
	[V.ni, "a decrease of $7.50", ["decrease of $7.50", "-"], "right"],
	[V.ni, "(7.5)", ["(7.5)", "-"], "right"],
	[V.ni, "NI (7.5), cash 2.5, debt 10", ["NI (7.5)", "-"], "right"],
	[V.cash, "NI (7.5), cash (2.5), debt 10", ["cash (2.5)", "-"], "wrong"],
	[V.cash, "NI (7.5), cash (2.5), debt 10", ["(2.5)", "-"], "wrong"],
	[V.debt, "Change in debt (10)", ["(10)", "-"], "wrong"],
	[V.cash, "cash is a $2.5 outflow", ["$2.5 outflow", "-"], "wrong"],
	[V.cash, "a $2.5 hit to cash", ["$2.5 hit", "-"], "wrong"],
	[V.cash, "cash shrinks by 2.5", ["shrinks by 2.5", "-"], "wrong"],
	[V.cash, "we burn 2.5 of cash", ["burn 2.5", "-"], "wrong"],
	[V.spread, "the spread narrows by 50 bps", ["narrows by 50 bps", "-"], "wrong"],
	[V.spread, "spreads tighten 50bps", ["tighten 50bps", "-"], "wrong"],
	[V.margin, "margin contracts by 20%", ["contracts by 20%", "-"], "wrong"],
	[V.accretion, "5% dilution", ["5% dilution", "-"], "wrong"],
	[V.accretion, "it's 5% dilutive", ["5% dilutive", "-"], "wrong"],
	[V.accretion, "dilutive by 5%", ["dilutive by 5%", "-"], "wrong"],
	[V.ni7, "a $7.5 net loss", ["$7.5 net loss", "-"], "wrong"],
	[V.ni7, "NI takes a $7.5 hit", ["$7.5 hit", "-"], "wrong"],
	[V.ni, "NI narrows by 7.5", ["narrows by 7.5", "-"], "right"],
	[V.ni7, "revenue rises so NI falls 7.5", ["revenue rises so NI falls 7.5", "-"], "wrong"],
	[V.ni7, "costs fall so NI rises 7.5", ["costs fall so NI rises 7.5", "+"], "right"],
	[V.ni, "NI: decrease 7.5", ["decrease 7.5", "-"], "right"],
	[V.ni, "NI goes from 100 down to 92.5", ["down to 92.5", "+"], "wrong"],
	[V.ni, "\u22127.5", ["\u22127.5", "-"], "right"],
	[V.ni, "\u20127.5", ["\u20127.5", "-"], "right"],
	[V.ni, "NI \u2014 7.5", null, "no quote"],
	[V.ni7, "NI \u2013 7.5", null, "no quote"],
	[V.ni, "\uFF0D7.5", ["\uFF0D7.5", "-"], "right"],
	[V.ni, "-\u00A07.5", ["-\u00A07.5", "-"], "right"],
	[V.cash, "cash \u22122.5", ["\u22122.5", "-"], "wrong"],
	[V.ebitda, "It's 400. Not 200.", ["400.", "+"], "right"],
	[V.ebitda, "It's 400. Not 200.", ["400. Not", "+"], "right"],
	[V.ebitda, "200. 400 is what I first had", ["200", "+"], "wrong"],
	[V.ebitda, "My first guess was 400. Final: 200", ["Final: 200", "+"], "wrong"],
	[V.ebitda, "EBITDA is\n400", ["EBITDA is 400", "+"], "right"],
	[V.ebitda, "maybe 400?", null, "no quote"],
	[V.ebitda, "maybe 400", null, "no quote"],
	[V.ebitda, "I think it's 400?", null, "no quote"],
	[V.ebitda, "probably around 400", ["around 400", "+"], "right"],
	[V.ebitda, "400, I'm fairly sure", ["400", "+"], "right"],
	[V.ebitda, "Is it 400", null, "no quote"],
	[V.ebitda, "NI-400", ["-400", "+"], "cut"],
	[V.ebitda, "NI-400", ["NI-400", "+"], "no number"],
	[V.ebitda, "EBITDA = 400", ["= 400", "+"], "right"],
	[V.ebitda, "1000-600=400", ["=400", "+"], "right"],
	[V.ebitda, "1000 - 600 = 400 then minus 200 D&A = 200", ["= 200", "+"], "wrong"],
	[V.ebitda, "EBITDA is four hundred", ["four hundred", "+"], "no number"],
	[V.evChange, "EV doesn't change much", ["EV doesn't change much", "+"], "right"],
	[V.evChange, "zero-coupon so EV 0", ["EV 0", "+"], "right"],
	[V.ebitda, "EBITDA is 400 (I excluded D&A)", ["400", "+"], "right"],
	[V.ebitda, "EBITDA is 400 unless you exclude D&A", ["400", "+"], "right"],
	[V.ebitda, "EBITDA is 400 only if D&A is excluded; otherwise 200", null, "no quote"],
];

const REAL_BANK: ReadonlyArray<readonly [keyof typeof PROBED, label: string, message: string, Entry, Verdict]> = [
	["ni-cash-debt", "Net change in cash", "NI (7.5), cash (2.5), debt 10", ["cash (2.5)", "-"], "wrong"],
	["ni-cash-debt", "Net change in cash", "Net income down 7.5, cash is a 2.5 outflow, debt up 10", ["2.5 outflow", "-"], "wrong"],
	["ni-cash-debt", "Net change in cash", "NI falls by 7.5 and cash falls by 2.5", ["falls by 2.5", "-"], "wrong"],
	["ni-cash-debt", "Net change in cash", "NI falls by 7.5 and cash falls by 2.5", ["2.5", "-"], "wrong"],
	["accretion-10", "Accretion", "PF EPS $5.50, so it's 10% dilution", ["10% dilution", "-"], "wrong"],
	["accretion-10", "Accretion", "PF EPS $5.50, so it's 10% dilutive", ["10% dilutive", "-"], "wrong"],
	["accretion-25", "Accretion", "EPS goes to $1.25, a 25% decline", ["25% decline", "-"], "wrong"],
	["accretion-25", "Accretion", "EPS goes to $1.25, 25% worse", ["25% worse", "-"], "wrong"],
	["ni-cash-7.5", "Change in net income", "Net income takes a $7.50 hit", ["$7.50 hit", "-"], "wrong"],
	["ni-cash-7.5", "Change in net income", "Net income: 7.5 loss", ["7.5 loss", "-"], "wrong"],
	["ni-cash-7.5", "Change in net income", "Net income shrinks by $7.50", ["shrinks by $7.50", "-"], "wrong"],
	["ni-cash-7.5", "Net change in cash", "Cash goes down by $7.50", ["down by $7.50", "-"], "wrong"],
	["ni-cash-7.5", "Net change in cash", "Cash -7.5", ["-7.5", "-"], "wrong"],
];


describe("the adversarial review of P1b (comment 7219579736), with a faithful Practitioner's quote and value", () => {
	for (const [expected, message, entry, verdict] of ADVERSARIAL) {
		it(`${expected.label} = ${expected.value}: ${JSON.stringify(message)}, ${described(entry)}: ${verdict}`, () => {
			assert.deepEqual(practitionerGrades([expected], message, { 0: entry }), [verdict]);
		});
	}
	for (const [item, label, message, entry, verdict] of REAL_BANK) {
		it(`${item} ${label}: ${JSON.stringify(message)}, ${described(entry)}: ${verdict}`, () => {
			const values = PROBED[item];
			const i = values.findIndex(value => value.label === label);
			assert.deepEqual(practitionerGrades(values, message, { [i]: entry }), [verdict]);
		});
	}
});

const valueOf = (item: keyof typeof PROBED, label: string): NumericAnswer => PROBED[item].find(value => value.label === label)!;
const W = {
	ev: answer("Enterprise value ($M)", 1100),
	shortfall: answer("Shortfall ($K)", 150),
	shares: answer("Diluted shares (M)", 230, "none"),
	margin,
	costOfDebt: answer("Cost of debt", 5, "%"),
	spread: answer("Spread change", 0.5, "%"),
	moic: answer("MOIC", 2, "x"),
	payback: answer("Payback (years)", 1.5, "years"),
	payback5: answer("Payback (years)", 5, "years"),
	eps: answer("Change in EPS ($)", 0.5),
	accretion: answer("Accretion", 5, "%"),
	bond: answer("Bond price (% of par)", 98, "%"),
	pfEps: answer("Pro forma EPS", 0.93),
	leverage: answer("Leverage", 6.25, "x"),
	interest: answer("Interest expense ($M)", 16),
	dilution: answer("Dilution", -6.7, "%", 0.1),
	ebitda,
	six: answer("EBITDA", 6),
	recovery: answer("Recovery rate", 62.5, "%"),
	evChange: answer("Change in EV", 0),
	cash: answer("Net change in cash", 2.5),
	ni: answer("Change in net income", -7.5),
};

const REVIEW_D90: ReadonlyArray<readonly [NumericAnswer, string, Entry | null, Verdict]> = [
	[W.ev, "EV is 1,100 thousand", ["1,100 thousand", "+"], "wrong"],
	[W.ev, "EV is $1.1 trillion", ["$1.1 trillion", "+"], "wrong"],
	[W.ev, "EV is 1.1B", ["1.1B", "+"], "right"],
	[W.ev, "EV is $1,100,000,000", ["$1,100,000,000", "+"], "right"],
	[W.shortfall, "shortfall is $150M", ["$150M", "+"], "wrong"],
	[W.shortfall, "shortfall is 150 thousand", ["150 thousand", "+"], "right"],
	[W.shares, "230 thousand shares", ["230 thousand", "+"], "wrong"],
	[W.shares, "230 bps", ["230 bps", "+"], "wrong unit"],
	[W.margin, "margin is 20 bps", ["20 bps", "+"], "wrong"],
	[W.margin, "margin is 0.20", ["0.20", "+"], "right"],
	[W.margin, "margin is 0.2%", ["0.2%", "+"], "wrong"],
	[W.costOfDebt, "cost of debt 0.5", ["0.5", "+"], "wrong"],
	[W.spread, "spread widens 50%", ["widens 50%", "+"], "wrong"],
	[W.spread, "spread widens 50", ["widens 50", "+"], "wrong"],
	[W.spread, "spread widens 5 bps", ["widens 5 bps", "+"], "wrong"],
	[W.moic, "MOIC is 2.0x", ["2.0x", "+"], "right"],
	[W.moic, "a 2% return", ["2%", "+"], "wrong unit"],
	[W.moic, "$2 back per dollar", ["$2", "+"], "wrong unit"],
	[W.payback, "about 18 months", ["18 months", "+"], "right"],
	[W.payback, "payback 18m", ["18m", "+"], "wrong"],
	[W.payback5, "5 mos", ["5 mos", "+"], "wrong"],
	[W.eps, "EPS up 50 cents", ["up 50 cents", "+"], "right"],
	[W.eps, "EPS up 50¢", ["up 50¢", "+"], "right"],
	[W.eps, "EPS up 50%", ["up 50%", "+"], "wrong unit"],
	[W.accretion, "EPS up 5 cents", ["up 5 cents", "+"], "wrong unit"],
	[W.bond, "it trades at par", ["at par", "+"], "wrong"],
	[W.bond, "it trades at 98 cents", ["98 cents", "+"], "right"],
	[W.pfEps, "PF EPS is $0.93 b/c of new shares", ["$0.93", "+"], "right"],
	[W.leverage, "leverage is 625%", ["625%", "+"], "wrong unit"],
	[W.interest, "interest is 16 years", ["16 years", "+"], "wrong unit"],
	[W.dilution, "it's 6-7% dilutive", ["6-7% dilutive", "-"], "several numbers"],
	[W.dilution, "it's 6-7% dilutive", ["7% dilutive", "-"], "cut"],
	[W.dilution, "between 6.7 and 8% dilutive", ["8% dilutive", "-"], "wrong"],
	[W.ebitda, "FY2024 EBITDA is 400", ["FY2024 EBITDA is 400", "+"], "right"],
	[W.ebitda, "2024 EBITDA is 400", ["2024 EBITDA is 400", "+"], "several numbers"],
	[W.ebitda, "1000 - 600 = 400", ["1000 - 600 = 400", "+"], "several numbers"],
	[W.six, "2x3=6", ["2x3=6", "+"], "several numbers"],
	[W.recovery, "recovery is 62½%", ["62½%", "+"], "several numbers"],
	[W.evChange, "zero-coupon so EV rises 5", ["zero-coupon so EV rises 5", "+"], "several numbers"],
	[W.evChange, "EV unchanged, equity falls 50", ["EV unchanged", "+"], "right"],
	[W.evChange, "EV doesn't change much, maybe up 5", ["up 5", "+"], "wrong"],
	[W.ebitda, "EBITDA is ４００", ["400", "+"], "right"],
	[W.ebitda, "EBITDA IS 400", ["ebitda is 400", "+"], "right"],
	[W.ebitda, "EBITDA is 4​00", ["400", "+"], "not in message"],
	[W.ebitda, "EBITDA is ٤٠٠", ["٤٠٠", "+"], "no number"],
	[W.ebitda, "it’s 200", ["it's 200", "+"], "wrong"],
	[W.ebitda, "EBITDA is 1 400", ["400", "+"], "cut"],
	[W.ebitda, "EBITDA is 1 400", ["400", "+"], "cut"],
	[W.ebitda, "EBITDA is 400", ["EBITDA  is\t400", "+"], "right"],
	[W.ebitda, "EBITDA is 400", ["EBITDA is 400.0", "+"], "not in message"],
	[W.cash, "cash -2.5? no wait, cash rises 2.5", ["2.5", "+"], "right"],
	[W.cash, "cash rises 2.5. Hmm, actually -2.5", ["2.5", "-"], "wrong"],
	[W.ebitda, "1,400 is EBITDA before D&A; after it's 400", ["400", "+"], "right"],
	[W.ev, "EV 1.1bn, so 1.1 per share", ["1.1", "+"], "wrong"],
	[W.accretion, "5% accretive, not -5%", ["5%", "+"], "right"],
	[W.dilution, "+6.7%", ["+6.7%", "+"], "wrong"],
	[W.dilution, "+6.7% dilutive", ["+6.7% dilutive", "-"], "right"],
	[W.ni, "NI +7.5", ["+7.5", "+"], "wrong"],
	[W.ni, "NI + 7.5", ["+ 7.5", "+"], "wrong"],
	[W.ni, "NI +$7.5", ["+$7.5", "+"], "wrong"],
	[W.ni, "NI $+7.5", ["$+7.5", "+"], "wrong"],
	[W.ni, "NI -(7.5)", ["-(7.5)", "-"], "right"],
	[valueOf("asset-sale", "Loss on sale ($)"), "a $30 loss on sale", ["$30 loss", "-"], "right"],
	[valueOf("asset-sale", "Loss on sale ($)"), "a $30 gain on sale", ["$30 gain", "+"], "wrong"],
	[valueOf("asset-sale", "Year 1 change in net income ($)"), "NI (7.5), cash +2.5", ["NI (7.5)", "-"], "right"],
	[valueOf("asset-sale", "Year 1 net change in cash ($)"), "NI (7.5), cash (2.5)", ["cash (2.5)", "-"], "wrong"],
	[valueOf("pre-tax-loss", "Pre-tax loss ($)"), "pre-tax income of $20", ["$20", "+"], "wrong"],
	[valueOf("write-off", "Combined change in cash for the year ($k)"), "cash +$270k", ["+$270k", "+"], "wrong"],
	[valueOf("write-off", "Combined change in cash for the year ($k)"), "cash -$270k", ["-$270k", "-"], "right"],
	[valueOf("write-off", "Combined change in cash for the year ($k)"), "cash goes down $270,000", ["down $270,000", "-"], "right"],
	[valueOf("accretion-dilution", "Accretion / (dilution)"), "12% accretive", ["12% accretive", "+"], "wrong"],
	[valueOf("accretion-dilution", "Accretion / (dilution)"), "(12%)", ["(12%)", "-"], "right"],
	[valueOf("dilution-6.7", "Dilution"), "~6.7% accretive", ["6.7% accretive", "+"], "wrong"],
	[valueOf("cash-and-ev", "Operating cash: change in EV"), "EV goes up 50", ["up 50", "+"], "wrong"],
	[valueOf("fcf-changes", "FCF change from $10 depreciation decrease"), "FCF rises $4", ["rises $4", "+"], "wrong"],
	[valueOf("foreclosure", "Gain or loss if foreclosed at $250K ($K)"), "a $30K profit", ["$30K profit", "+"], "wrong"],
	[valueOf("dcf-undervaluation", "Implied undervaluation (%)"), "DCF is $2.1B vs a $2B market cap, so it's overvalued by 5%", ["overvalued by 5%", "-"], "wrong"],
	[valueOf("cash-burn", "Annual cash burn ($M)"), "50 - 15 - 10 - 20 = 5, so it generates $5M a year", ["generates $5M", "-"], "wrong"],
	[valueOf("cash-burn", "Annual cash burn ($M)"), "cash flow is +$5M a year", ["+$5M", "-"], "wrong"],
	[valueOf("control-premium", "Control premium"), "that's a 16.7% discount", ["16.7% discount", "-"], "wrong"],
	[valueOf("premium-dilution", "Premium paid"), "a 33.3% discount", ["33.3% discount", "-"], "wrong"],
	[valueOf("foreclosure", "Shortfall ($K)"), "a $150K cushion", ["$150K cushion", "-"], "wrong"],
	[valueOf("interest-change", "Change in interest expense ($M)"), "interest expense falls $40M", ["falls $40M", "-"], "wrong"],
	[valueOf("interest-change", "Change in interest expense ($M)"), "interest expense rises $40M", ["rises $40M", "+"], "right"],
	[valueOf("impairment", "Impairment loss"), "Impairment loss: -250", ["-250", "+"], "right"],
	[valueOf("impairment", "Impairment loss"), "a $250 gain on the write-down", ["$250 gain", "-"], "wrong"],
];

const ROLE_PLAYED: ReadonlyArray<readonly [keyof typeof PROBED, message: string, entries: Readonly<Record<number, readonly [Entry, Verdict]>>]> = [
	["dcf-undervaluation", "DCF value is $2.1B against a $2B market cap, so the stock looks overvalued by 5%. Per share it is worth $21.", { 0: [["$2.1B", "+"], "right"], 1: [["overvalued by 5%", "-"], "wrong"], 2: [["$21", "+"], "right"] }],
	["cash-burn", "EBITDA 50 less interest 15, taxes 10 and capex 20 leaves 5. So it generates $5M a year of cash.", { 0: [["generates $5M", "-"], "wrong"] }],
	["cash-burn", "Cash flow is +$5M a year.", { 0: [["+$5M", "-"], "wrong"] }],
	["cash-burn", "It burns $5M a year.", { 0: [["burns $5M", "+"], "right"] }],
	["interest-change", "Interest expense falls by $40M.", { 0: [["falls by $40M", "-"], "wrong"] }],
	["control-premium", "Equity value is $700, and that is a 16.7% discount to the current market value.", { 0: [["$700", "+"], "right"], 1: [["16.7% discount", "-"], "wrong"] }],
	["foreclosure", "Debt is $400K, recovery $250K, so 62.5%. There is a $150K cushion. If foreclosed the investor makes $30K.", { 0: [["$400K", "+"], "right"], 1: [["$250K", "+"], "right"], 2: [["62.5%", "+"], "right"], 3: [["$150K cushion", "-"], "wrong"], 5: [["makes $30K", "+"], "wrong"] }],
];

describe("the adversarial review at d90dcb0 (comment 7229254376), each entry signed against its label", () => {
	REVIEW_D90.forEach(([expected, message, entry, verdict], n) => {
		it(`${n + 1}. ${expected.label} = ${expected.value}: ${JSON.stringify(message)}, ${described(entry)}: ${verdict}`, () => {
			assert.deepEqual(practitionerGrades([expected], message, { 0: entry }), [verdict]);
		});
	});
	for (const [item, message, entries] of ROLE_PLAYED) {
		it(`the role-played Practitioners' first call on ${item} ${JSON.stringify(message)}`, () => {
			const only = Object.fromEntries(Object.entries(entries).map(([i, [entry]]) => [i, entry]));
			assert.deepEqual(practitionerGrades(PROBED[item], message, only), Object.values(entries).map(([, verdict]) => verdict));
		});
	}
});

function quotesFrom(modelAnswer: string): string[] {
	const quotes = new Set<string>();
	for (const line of modelAnswer.split("\n")) {
		const words = line.split(/\s+/).filter(Boolean);
		words.forEach((word, i) => {
			if (!/\d|zero|unchanged|change|same|dilutive|par/i.test(word)) return;
			for (let left = 0; left <= 6; left++) for (let right = 0; right <= 2; right++) {
				quotes.add(words.slice(Math.max(0, i - left), i + right + 1).join(" ").replace(/[.,;:]+$/, ""));
			}
		});
	}
	return [...quotes];
}

const MODEL_ANSWER_NEVER_STATES = [
	"acc-0064", "eve-0044", "eve-0130", "lbo-0039", "lbo-0061", "mrg-0057", "mrg-0097", "mrg-0139", "mrg-0149", "mrg-0169",
	"mrg-0177", "mrg-0178", "mrg-0194", "mrg-0226", "mrg-0237", "rst-0042", "rst-0044", "val-0232", "val-0265", "val-0329",
];

describe("the Question Bank", { skip: process.env.LH_CONTENT_DIR ? false : "set LH_CONTENT_DIR to the content checkout" }, () => {
	const numeric = () => loadBank(process.env.LH_CONTENT_DIR!, loadCurriculum(process.env.LH_CONTENT_DIR!)).items.filter(item => item.numeric !== null);
	const values = () => numeric().flatMap(item => item.numeric!);

	it("holds each probed item's numeric answers as the table above has them", () => {
		const keys = numeric().map(item => JSON.stringify(item.numeric));
		for (const [name, expected] of Object.entries(PROBED)) assert.ok(keys.includes(JSON.stringify(expected)), name);
	});

	it("grades every numeric value right on a quote of its own model answer read with the key's sign, except the listed items", () => {
		const items = numeric();
		assert.ok(items.length >= 500, `${items.length} numeric items`);
		const never = items.filter(item => {
			const quotes = quotesFrom(item.modelAnswer);
			return item.numeric!.some((expected, i) => !quotes.some(quote => {
				const only = item.numeric!.map((_, j) => j === i ? { quote, negative: expected.value < 0 } : null);
				return gradeQuotes(item.numeric!, only, item.modelAnswer)[i]!.status === "right";
			}));
		}).map(item => item.id).sort();
		assert.deepEqual(never, MODEL_ANSWER_NEVER_STATES);
	});

	it("grades every non-zero percent written as a decimal fraction right", () => {
		const percents = values().filter(value => value.unit === "%" && value.value !== 0);
		assert.ok(percents.length >= 200, `${percents.length} percents`);
		const decimal = (value: NumericAnswer) => { const text = String(+(value.value / 100).toFixed(10)); return text.includes(".") ? text : `${text}.0`; };
		assert.deepEqual(percents.filter(value => gradeOf(value, decimal(value), signOf(value)) !== "right").map(value => `${value.label} = ${value.value}`), []);
	});

	it("grades every value whose label states a scale right when written in full digits", () => {
		const scaled = values().filter(value => (labelScale(value.label) ?? 1) > 1);
		assert.ok(scaled.length >= 300, `${scaled.length} scaled values`);
		const digits = (value: NumericAnswer) => `${value.unit === "$" ? "$" : ""}${(value.value * labelScale(value.label)!).toLocaleString("en-US", { maximumFractionDigits: 6 })}`;
		assert.deepEqual(scaled.filter(value => gradeOf(value, digits(value), signOf(value)) !== "right").map(value => `${value.label} = ${value.value}: "${digits(value)}"`), []);
	});
});
