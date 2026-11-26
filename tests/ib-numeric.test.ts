import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadBank, type NumericAnswer, type NumericAnswers } from "../plugins/ib/src/bank.ts";
import { checkNumeric, labelScale, readNumbers, type NumericMark } from "../plugins/ib/src/numeric.ts";

const answer = (label: string, value: number, unit: NumericAnswer["unit"] = "$", tolerance = 0): NumericAnswer => ({ label, value, unit, tolerance });
const statusOf = (expected: NumericAnswer, text: string): NumericMark["status"] => checkNumeric([expected], text)[0]!.mark.status;
const givenOf = (expected: NumericAnswer, text: string): string | undefined => {
	const mark = checkNumeric([expected], text)[0]!.mark;
	return "given" in mark ? mark.given.text : undefined;
};

describe("tolerance", () => {
	const perpetuity = answer("Present value of the perpetuity ($)", 7300, "$", 200);
	it("accepts a value inside the tolerance and at its edge", () => {
		assert.equal(statusOf(perpetuity, "I'd pay about $7,450."), "correct");
		assert.equal(statusOf(perpetuity, "$7,500"), "correct");
		assert.equal(statusOf(perpetuity, "$7,100"), "correct");
	});
	it("marks a value outside the tolerance wrong, naming the number they gave", () => {
		assert.equal(statusOf(perpetuity, "365 / 0.05 gives $7,550"), "wrong");
		assert.equal(givenOf(perpetuity, "365 / 0.05 gives $7,550"), "$7,550");
	});
	it("needs the exact value when the tolerance is 0", () => {
		const price = answer("New share price", 127.5);
		assert.equal(statusOf(price, "The new share price is $127.50."), "correct");
		assert.equal(statusOf(price, "The new share price is $127.25."), "wrong");
	});
	it("marks a value missing when the answer states no number", () => {
		assert.equal(statusOf(perpetuity, "Divide the annual cash flow by the discount rate."), "missing");
	});
});

describe("units", () => {
	it("compares only numbers whose written unit fits", () => {
		const irr = answer("IRR", 30, "%", 1);
		assert.equal(statusOf(irr, "IRR is about 30%"), "correct");
		assert.equal(statusOf(irr, "30 percent"), "correct");
		assert.equal(statusOf(irr, "roughly 30"), "correct");
		assert.equal(statusOf(irr, "$30 of profit"), "missing");
		const moic = answer("MoM", 3.7, "x", 0.1);
		assert.equal(statusOf(moic, "3.7x"), "correct");
		assert.equal(statusOf(moic, "3.65 times"), "correct");
	});
	it("takes a multiple given for a percent, or a percent for a multiple, as a wrong answer", () => {
		assert.equal(statusOf(answer("IRR", 30, "%", 1), "a 30x return"), "wrong");
		assert.equal(statusOf(answer("MoM", 3.7, "x", 0.1), "3.7%"), "wrong");
		assert.equal(statusOf(answer("EBITDA margin", 20, "%"), "5x, not 20%"), "unclear");
	});
	it("reads a multiplication sign as multiplication, not a multiple", () => {
		const shares = answer("Fully diluted shares", 105, "none");
		assert.equal(statusOf(shares, "Equity value is 105 × $10 = $1,050."), "correct");
		assert.equal(readNumbers("105 × $10")[0]!.unit, null);
		assert.equal(readNumbers("EV is 10x EBITDA")[0]!.unit, "x");
	});
	it("converts a written scale to the label's scale", () => {
		const ev = answer("Enterprise value ($M)", 1100);
		assert.equal(statusOf(ev, "$1.1 billion"), "correct");
		assert.equal(statusOf(ev, "$1.1bn"), "correct");
		assert.equal(statusOf(ev, "$1,100M"), "correct");
		assert.equal(statusOf(ev, "1,100"), "correct");
		assert.equal(statusOf(ev, "$1.1 million"), "wrong");
		assert.equal(statusOf(answer("Company A net income ($)", 1_000_000), "NI is $1.0 mm"), "correct");
		assert.equal(statusOf(answer("Gain ($K)", 250), "$250k"), "correct");
	});
	it("reads a decimal fraction as a percent", () => {
		const margin = answer("EBITDA margin", 20, "%");
		assert.equal(statusOf(margin, "The EBITDA margin is 0.2."), "correct");
		assert.equal(statusOf(margin, "0.20"), "correct");
		assert.equal(statusOf(margin, "0.25"), "wrong");
		assert.equal(statusOf(answer("Dilution", -25, "%"), "EPS falls by 0.25"), "correct");
	});
	it("reads a value in any common scale when the label names none", () => {
		const ev = answer("Enterprise value", 1100);
		assert.equal(statusOf(ev, "$1,100M"), "correct");
		assert.equal(statusOf(ev, "$1.1bn"), "correct");
		assert.equal(statusOf(ev, "$1.2bn"), "wrong");
	});
	it("never matches a written scale that changes the size when the label names none", () => {
		const price = answer("Implied share price", 5);
		assert.equal(statusOf(price, "$5"), "correct");
		assert.equal(statusOf(price, "$5k"), "wrong");
		assert.equal(statusOf(price, "$5bn"), "wrong");
		assert.equal(statusOf(price, "$5 billion"), "wrong");
		const twoCompanies: NumericAnswers = [answer("Alpha enterprise value", 1200), answer("Beta enterprise value", 650)];
		assert.deepEqual(checkNumeric(twoCompanies, "Alpha EV: $80 * 15x = $1,200\nBeta EV: $50 * 13x = $650").map(r => r.mark.status), ["correct", "correct"]);
	});
	it("reads an unlabelled value in plain units when another value of the item names a scale", () => {
		const shapes: NumericAnswers = [answer("Equity value ($M)", 500), answer("Implied share price", 5)];
		assert.deepEqual(checkNumeric(shapes, "Equity value is $500M, so the price is $5M").map(r => r.mark.status), ["correct", "wrong"]);
	});
	it("reads a number written in full digits in the label's scale", () => {
		const lfcf = answer("Levered free cash flow ($M)", 75);
		assert.equal(statusOf(lfcf, "$75,000,000"), "correct");
		assert.equal(statusOf(lfcf, "LFCF is 75000000"), "correct");
		assert.equal(statusOf(lfcf, "$75,000"), "wrong");
		assert.equal(statusOf(answer("Gain ($K)", 250), "$250,000"), "correct");
	});
	it("reads cents and par as a percent of par", () => {
		const junior = answer("Junior price (% of par)", 66.7, "%", 0.5);
		assert.equal(statusOf(junior, "the junior debt trades at ~67 cents"), "correct");
		assert.equal(statusOf(answer("Senior price (% of par)", 100, "%"), "The senior notes trade at par."), "correct");
	});
});

describe("signs", () => {
	const netIncome = answer("Change in net income", -7);
	it("takes the sign from a minus or a direction word", () => {
		assert.equal(statusOf(netIncome, "Net income is -$7."), "correct");
		assert.equal(statusOf(netIncome, "Net income decreases by $7."), "correct");
		assert.equal(statusOf(netIncome, "NI down 7"), "correct");
		assert.equal(statusOf(netIncome, "it lowers net income by $7"), "correct");
		assert.equal(statusOf(netIncome, "Net income ends up $7 lower."), "correct");
	});
	it("marks the right size with no direction, or the opposite one, as a sign miss", () => {
		assert.equal(statusOf(netIncome, "Net income changes by $7."), "sign");
		assert.equal(statusOf(netIncome, "Net income goes up by $7."), "sign");
		assert.equal(statusOf(netIncome, "+7"), "sign");
	});
	it("reads a level after 'to' as positive, not as a fall", () => {
		assert.deepEqual(readNumbers("Cash falls to $50").map(n => n.value), [50]);
		assert.deepEqual(readNumbers("EBITDA increases from 20 to 26").map(n => n.value), [20, 26]);
	});
	it("reads dilution as negative and accretion as positive", () => {
		const dilution = answer("Dilution", -25, "%");
		assert.equal(statusOf(dilution, "The deal is 25% dilutive."), "correct");
		assert.equal(statusOf(dilution, "It is dilutive by 25%."), "correct");
		assert.equal(statusOf(answer("Accretion", 33.3, "%", 0.5), "The deal is accretive by 33%."), "correct");
	});
	it("reads a direction word after the number, or accounting parentheses, as the sign", () => {
		for (const text of ["7 dollars lower", "a $7 decrease", "Net income: (7)", "(7)", "Net income is $(7)."]) assert.equal(statusOf(netIncome, text), "correct", text);
		assert.equal(statusOf(netIncome, "a $7 increase"), "sign");
		assert.deepEqual(readNumbers("SG&A: $(500M)").map(n => [n.value, n.unit, n.scale]), [[-500, "$", 1e6]]);
	});
	it("reads a number in parentheses after a name or a number as a restatement, not a negative", () => {
		assert.deepEqual(readNumbers("Revenue (100) - EBITDA (20)").map(n => n.value), [100, 20]);
		assert.deepEqual(readNumbers("$1,000M ($1 billion)").map(n => n.value), [1000, 1]);
		assert.deepEqual(readNumbers("Revenue of 100 declines to 90").map(n => n.value), [100, 90]);
	});
	it("reads 'no change' as zero", () => {
		const ev = answer("Change in EV", 0);
		for (const text of ["EV doesn't change.", "No change to enterprise value.", "Enterprise value is unchanged.", "EV stays the same."]) assert.equal(statusOf(ev, text), "correct", text);
		assert.equal(statusOf(ev, "EV goes up by $50."), "wrong");
	});
});

describe("reading numbers", () => {
	it("leaves out IDs, ranges and numbers inside words", () => {
		assert.deepEqual(readNumbers("For acc-0003 in Q4 of 2024-2025, see EBITDA2").map(n => n.value), [2024]);
	});
	it("grades each value of a multi-value item on the numbers stated for it", () => {
		const answers: NumericAnswers = [answer("Equity value ($M)", 1000), answer("Enterprise value ($M)", 1100), answer("Net debt ($M)", 100)];
		const results = checkNumeric(answers, "Equity value is $1,000M, so EV = 1,000 - 100 + 50 + 100 + 50 = $1,100M.");
		assert.deepEqual(results.map(r => [r.answer.label, r.mark.status]), [["Equity value ($M)", "correct"], ["Enterprise value ($M)", "correct"], ["Net debt ($M)", "unclear"]], "net debt appears only as a step in the EV sum");
	});
});

describe("a value is correct only when nothing stated for it disagrees", () => {
	const ebitda = answer("EBITDA", 400);
	it("needs every number that could be the answer to agree", () => {
		assert.equal(statusOf(ebitda, "1000 - 600 = 400, then subtract D&A of 200, so EBITDA is 200."), "unclear");
		assert.equal(statusOf(ebitda, "I first thought 200, but EBITDA is 400."), "unclear");
		assert.equal(statusOf(ebitda, "Revenue is 1,000 and COGS + SG&A is 600, so EBITDA is 400"), "unclear", "a number named for another quantity still counts");
	});
	it("leaves out inputs to arithmetic with a stated result, numbers it refers back to, and labels such as Year 5", () => {
		assert.equal(statusOf(ebitda, "EBITDA = 1,000 - 600 = 400, since the 600 already leaves out D&A."), "correct");
		assert.equal(statusOf(ebitda, "Year 5 EBITDA is 400"), "correct");
		assert.equal(statusOf(ebitda, "400? No: 1000 - 600 - 200"), "unclear", "a sum with no stated result is not left out");
	});
	it("is wrong only when no number in the answer agrees", () => {
		assert.equal(statusOf(ebitda, "1000 - 200 = 800"), "wrong");
		assert.equal(givenOf(ebitda, "1000 - 200 = 800"), "800");
		assert.equal(statusOf(ebitda, "400 + 200 = 600"), "unclear");
		assert.equal(statusOf(ebitda, "1,000 - 600 = 400 - 200 = 200"), "unclear");
	});
	it("names an agreeing and a disagreeing number for the Practitioner to ask about", () => {
		const mark = checkNumeric([ebitda], "It's 400, or maybe 600.")[0]!.mark;
		assert.equal(mark.status, "unclear");
		assert.deepEqual(mark.status === "unclear" && [mark.given.text, mark.other?.text], ["400", "600"]);
	});
	it("lets a number with no direction stand beside the signed answer", () => {
		const netIncome = answer("Change in net income", -7);
		assert.equal(statusOf(netIncome, "Net income changes by 7, so -7"), "correct");
		assert.equal(statusOf(netIncome, "+7 or -7"), "unclear");
	});
	it("grades each value of a multi-value answer on the numbers stated for it", () => {
		const answers: NumericAnswers = [answer("Enterprise value ($M)", 700), answer("Equity value ($M)", 500), answer("Implied share price", 5)];
		const marks = (text: string) => checkNumeric(answers, text).map(r => r.mark.status);
		assert.deepEqual(marks("EV = 7 x 100 = 700, equity value = 700 + 100 - 300 = 500, so the share price is 500 / 100 = $5"), ["correct", "correct", "correct"]);
		assert.deepEqual(marks("EV = 7 x 100 = 700, equity value = 700 - 100 + 300 = 900, so the share price is $9"), ["correct", "wrong", "wrong"]);
	});
});

/** The numeric answers of the Question Bank items the reviewers of PR 10 probed, as the content repo has them. */
const PROBED = {
	"acc-0013": [answer("Change in net income", -7)],
	"acc-0115": [answer("Change in net income", -7.5), answer("Net change in cash", 2.5), answer("Change in debt", 10)],
	"acc-0125": [answer("EBITDA", 400)],
	"acc-0269": [answer("Levered free cash flow ($M)", 75)],
	"eve-0050": [answer("EBITDA margin", 20, "%")],
	"eve-0068": [answer("Enterprise value ($M)", 700), answer("Equity value ($M)", 500), answer("Implied share price", 5)],
} satisfies Record<string, NumericAnswers>;

/** An answer to a probed item, and the status each value it names should get, by position. */
type Shape = readonly [item: keyof typeof PROBED, text: string, expected: Readonly<Record<number, NumericMark["status"]>>];

const REVIEWS: ReadonlyArray<readonly [string, readonly Shape[]]> = [
	["first review (comment 7193708571)", [
		["acc-0013", "Net income increases by $7.", { 0: "sign" }],
		["acc-0013", "It changes by 7.", { 0: "sign" }],
		["acc-0013", "Net income falls by $7.", { 0: "correct" }],
		["acc-0013", "-$7", { 0: "correct" }],
		["acc-0269", "$75k", { 0: "wrong" }],
		["acc-0269", "$75 billion", { 0: "wrong" }],
		["acc-0269", "$75M", { 0: "correct" }],
		["acc-0269", "$75,000,000", { 0: "correct" }],
		["eve-0068", "$5k", { 2: "wrong" }],
		["eve-0068", "$5bn", { 2: "wrong" }],
		["eve-0050", "20%", { 0: "correct" }],
		["eve-0050", "20 percent", { 0: "correct" }],
		["eve-0050", "The EBITDA margin is 0.2.", { 0: "correct" }],
		["acc-0125", "1000 - 600 = 400, then subtract D&A of 200, so EBITDA is 200.", { 0: "unclear" }],
		["acc-0125", "Is it 400? No, EBITDA is 600.", { 0: "unclear" }],
		["acc-0125", "I first thought 200, but EBITDA is 400.", { 0: "unclear" }],
	]],
	["second review (comment 7200315644): a wrong answer that names the right number to reject it", [
		["acc-0125", "EBITDA is 200, not 400", { 0: "unclear" }],
		["acc-0125", "200, not 400", { 0: "unclear" }],
		["eve-0050", "25%, not 20%", { 0: "unclear" }],
		["eve-0050", "I'd say 25%; 20% would be wrong", { 0: "unclear" }],
		["eve-0050", "5x, not 20%", { 0: "unclear" }],
		["acc-0269", "LFCF is 65, not 75", { 0: "unclear" }],
		["acc-0269", "65M rather than 75M", { 0: "unclear" }],
		["acc-0115", "-7.5? No, I think -10", { 0: "unclear" }],
		["acc-0115", "Not -7.5, it's -10", { 0: "unclear" }],
	]],
	["second review: the other shapes it tried", [
		["eve-0050", "0.2", { 0: "correct" }],
		["eve-0068", "$5", { 0: "wrong", 1: "wrong", 2: "correct" }],
		["acc-0125", "EBITDA is 400", { 0: "correct" }],
		["eve-0050", "20 pct", { 0: "correct" }],
		["eve-0050", "~20%", { 0: "correct" }],
		["eve-0050", "2 / 10 = 0.2 = 20%", { 0: "correct" }],
		["eve-0050", "2x / 10x = 20%", { 0: "correct" }],
		["acc-0269", "75M", { 0: "correct" }],
		["acc-0269", "$75 million", { 0: "correct" }],
		["acc-0269", "75mm", { 0: "correct" }],
		["acc-0269", "LFCF is 75", { 0: "correct" }],
		["acc-0013", "about 7 lower", { 0: "correct" }],
		["acc-0013", "-$7.00", { 0: "correct" }],
		["acc-0013", "net income goes down by $7", { 0: "correct" }],
		["acc-0115", "about -7.5", { 0: "correct" }],
		["acc-0115", "-$7.50", { 0: "correct" }],
		["acc-0115", "Net income falls by $7.50", { 0: "correct" }],
		["eve-0068", "EV = 7 x 100 = 700, equity value = 700 + 100 - 300 = 500, share price = 500 / 100 = $5.00", { 0: "correct", 1: "correct", 2: "correct" }],
		["acc-0115", "NI -7.5, cash +2.5, debt +10", { 0: "correct", 1: "correct", 2: "correct" }],
		["eve-0050", "20%, not 10%", { 0: "unclear" }],
		["acc-0125", "EBITDA is 400, not 200", { 0: "unclear" }],
		["acc-0013", "it drops 7, not 10", { 0: "unclear" }],
		["eve-0050", "20%. Actually no, 25%", { 0: "unclear" }],
		["acc-0125", "It's not 400, it's 200", { 0: "unclear" }],
		["acc-0013", "-7. If the tax rate were 40% it would be -6", { 0: "unclear" }],
		["eve-0068", "EV 700, equity 500, share price $7", { 0: "correct", 1: "correct", 2: "wrong" }],
		["acc-0115", "Net income is lower by 10, not 7.5.", { 0: "unclear" }],
		["acc-0013", "7 dollars lower", { 0: "correct" }],
		["acc-0013", "a $7 decrease", { 0: "correct" }],
		["acc-0013", "Net income: (7)", { 0: "correct" }],
		["acc-0013", "it drops 10, not 7", { 0: "unclear" }],
		["acc-0115", "net income falls by $7.50, or maybe $10", { 0: "unclear" }],
	]],
	["ways around each number the rule leaves out", [
		["acc-0125", "The figure is 200, not 400", { 0: "unclear" }],
		["acc-0125", "Profit is 200, not 400", { 0: "unclear" }],
		["eve-0050", "Is the margin 20%? My guess is 25%.", { 0: "unclear" }],
		["acc-0125", "I'd go with the 600, not 400", { 0: "unclear" }],
		["acc-0125", "Not 400 (I get 200)", { 0: "unclear" }],
		["acc-0125", "EBITDA is 200 - not 400", { 0: "unclear" }],
		["acc-0115", "Net income falls by 7.5. Or 10.", { 0: "unclear" }],
		["acc-0115", "Net income falls by 7.5 and cash rises by 2.5, or maybe 10", { 0: "unclear", 1: "unclear", 2: "unclear" }],
	]],
];

describe("answer shapes from the reviews of PR 10", () => {
	for (const [review, shapes] of REVIEWS) {
		describe(review, () => {
			for (const [item, text, expected] of shapes) {
				const values = PROBED[item];
				const want = Object.entries(expected).map(([i, status]) => [values[+i]!.label, status]);
				it(`${item} ${JSON.stringify(text)}: ${want.map(([label, status]) => `${label} ${status}`).join(", ")}`, () => {
					const marks = checkNumeric(values, text).map(r => r.mark.status);
					assert.deepEqual(Object.keys(expected).map(i => [values[+i]!.label, marks[+i]]), want);
				});
			}
		});
	}
});

/**
 * Numeric items whose own model answer does not state a value within its
 * tolerance: the value is derived but never written, the answer rounds more
 * than the tolerance allows, or a CHECK note says the guide's answer is wrong.
 * These are for the banker review; fixing an item drops it from this list.
 */
const MODEL_ANSWER_DISAGREES = [
	"acc-0064", "eve-0044", "eve-0130", "lbo-0039", "lbo-0061", "mrg-0057", "mrg-0097", "mrg-0139", "mrg-0149",
	"mrg-0169", "mrg-0177", "mrg-0178", "mrg-0226", "mrg-0237", "rst-0042", "rst-0044", "val-0232", "val-0265", "val-0329",
];

describe("the Question Bank", { skip: process.env.LH_CONTENT_DIR ? false : "set LH_CONTENT_DIR to the content checkout" }, () => {
	const numeric = () => loadBank(process.env.LH_CONTENT_DIR!).items.filter(item => item.numeric !== null);
	const values = () => numeric().flatMap(item => item.numeric!);
	const failing = (list: readonly NumericAnswer[], write: (value: NumericAnswer) => string) =>
		list.filter(value => statusOf(value, write(value)) !== "correct").map(value => `${value.label} = ${value.value}: "${write(value)}"`);

	it("never grades a numeric item's own model answer wrong, except the listed disagreements", () => {
		const items = numeric();
		assert.ok(items.length >= 500, `${items.length} numeric items`);
		const graded = items.map(item => ({ id: item.id, statuses: checkNumeric(item.numeric!, item.modelAnswer).map(r => r.mark.status) }));
		const disagreeing = graded.filter(g => g.statuses.some(s => s !== "correct" && s !== "unclear")).map(g => g.id).sort();
		assert.deepEqual(disagreeing, MODEL_ANSWER_DISAGREES);
		// A model answer is a full walkthrough, so most state numbers for other quantities and read unclear.
		const correct = graded.filter(g => g.statuses.every(s => s === "correct")).length;
		assert.ok(correct >= 29, `${correct} of ${items.length} model answers read correct`);
	});

	it("holds the probed items' numeric answers as the tests above have them", () => {
		const byId = new Map(numeric().map(item => [item.id, item.numeric]));
		for (const [id, values] of Object.entries(PROBED)) assert.deepEqual(byId.get(id), values, id);
	});

	it("grades every non-zero percent written as a decimal fraction correct", () => {
		const percents = values().filter(value => value.unit === "%" && value.value !== 0);
		assert.ok(percents.length >= 200, `${percents.length} percents`);
		const decimal = (value: NumericAnswer) => { const text = String(+(value.value / 100).toFixed(10)); return text.includes(".") ? text : `${text}.0`; };
		assert.deepEqual(failing(percents, decimal), []);
	});

	it("grades every value whose label states a scale correct when written in full digits", () => {
		const scaled = values().filter(value => (labelScale(value.label) ?? 1) > 1);
		assert.ok(scaled.length >= 300, `${scaled.length} scaled values`);
		const digits = (value: NumericAnswer) => `${value.unit === "$" ? "$" : ""}${(value.value * labelScale(value.label)!).toLocaleString("en-US", { maximumFractionDigits: 6 })}`;
		assert.deepEqual(failing(scaled, digits), []);
	});
});
