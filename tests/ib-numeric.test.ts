import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadBank, type NumericAnswer, type NumericAnswers } from "../plugins/ib/src/bank.ts";
import { checkNumeric, readNumbers, type NumericMark } from "../plugins/ib/src/numeric.ts";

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
	it("marks a value outside the tolerance wrong, naming the nearest number given", () => {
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
		assert.equal(statusOf(irr, "a 30x return"), "missing");
		assert.equal(statusOf(irr, "$30 of profit"), "missing");
		const moic = answer("MoM", 3.7, "x", 0.1);
		assert.equal(statusOf(moic, "3.7x"), "correct");
		assert.equal(statusOf(moic, "3.65 times"), "correct");
		assert.equal(statusOf(moic, "3.7%"), "missing");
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
	it("reads a value in any common scale when the label names none", () => {
		const ev = answer("Enterprise value", 1100);
		assert.equal(statusOf(ev, "$1,100M"), "correct");
		assert.equal(statusOf(ev, "$1.1bn"), "correct");
		assert.equal(statusOf(ev, "$1.2bn"), "wrong");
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
	it("checks every answer of a multi-value item", () => {
		const answers: NumericAnswers = [answer("Equity value ($M)", 1000), answer("Enterprise value ($M)", 1100), answer("Net debt ($M)", 100)];
		const results = checkNumeric(answers, "Equity value is $1,000M, so EV = 1,000 - 100 + 50 + 100 + 50 = $1,100M.");
		assert.deepEqual(results.map(r => [r.answer.label, r.mark.status]), [["Equity value ($M)", "correct"], ["Enterprise value ($M)", "correct"], ["Net debt ($M)", "correct"]]);
	});
});

/**
 * Numeric items whose own model answer does not state a value within its
 * tolerance: the value is derived but never written, the answer rounds more
 * than the tolerance allows, or a CHECK note says the guide's answer is wrong.
 * These are for the banker review; fixing an item drops it from this list.
 */
const MODEL_ANSWER_DISAGREES = [
	"acc-0064", "eve-0044", "eve-0130", "lbo-0039", "mrg-0057", "mrg-0097", "mrg-0139", "mrg-0149", "mrg-0169",
	"mrg-0177", "mrg-0178", "mrg-0226", "mrg-0237", "rst-0042", "rst-0044", "val-0232", "val-0265", "val-0329",
];

describe("the Question Bank", { skip: process.env.LH_CONTENT_DIR ? false : "set LH_CONTENT_DIR to the content checkout" }, () => {
	it("grades every numeric item's own model answer correct, except the listed disagreements", () => {
		const bank = loadBank(process.env.LH_CONTENT_DIR!);
		const numeric = bank.items.filter(item => item.numeric !== null);
		assert.ok(numeric.length >= 500, `${numeric.length} numeric items`);
		const failing = numeric.filter(item => checkNumeric(item.numeric!, item.modelAnswer).some(r => r.mark.status !== "correct")).map(item => item.id).sort();
		assert.deepEqual(failing, MODEL_ANSWER_DISAGREES);
	});
});
