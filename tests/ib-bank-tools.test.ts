import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ToolCallCard } from "../components/artifacts/tool-call-card.tsx";
import { toolFallbackPart } from "../components/plugin-renderers.tsx";
import { projectView, type LhMessage } from "../src/core/index.ts";
import type { ChatRecord, PluginBackendContext, PluginToolContext } from "../src/core/plugins.ts";
import { loadBank, type Bank, type BankItem, type NumericAnswers } from "../plugins/ib/src/bank.ts";
import { BANK_QUESTIONS, BANK_INSTRUCTIONS, CHECK_NUMERIC, bankTools, type BankHost } from "../plugins/ib/src/bank-tools.ts";
import { activate } from "../plugins/ib/src/backend.ts";
import { DRAW_SIZE, drawFromBank, type DrawRequest } from "../plugins/ib/src/draw.ts";
import { loadCurriculum } from "../plugins/ib/src/curriculum.ts";
import { renderCheck } from "../plugins/ib/src/main.ts";
import { parseHTML } from "linkedom";
import { readRecaps, writeRecap, type IsoDate, type MissClass, type Recap, type RecapIdeaRef } from "../plugins/ib/src/practice-record.ts";
import type { LevelId, TopicId } from "../plugins/ib/src/topics.ts";

(globalThis as Record<string, unknown>).React = React;
const TODAY = "2026-11-26" as IsoDate;
const scratchDirs: string[] = [];
const scratch = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ib-draw-")); scratchDirs.push(dir); return dir; };
after(() => { for (const dir of scratchDirs) fs.rmSync(dir, { recursive: true, force: true }); });

function item(id: string, topic: string, level: string, ideas: string[] = [], extra: Partial<BankItem> = {}): BankItem {
	return {
		id, topic: topic as TopicId, level: level as LevelId, kind: "conceptual", numeric: null, ideas,
		question: `Question ${id}?`, modelAnswer: `Model answer ${id}.`,
		rubric: [{ point: `Point ${id}`, required: true }], commonWrongAnswers: [{ answer: `Wrong ${id}`, why: `Why ${id}` }],
		source: { card: 1, fundamentals: true, reported: [], round: null },
		review: { status: "draft", drafted: [], reviewer: null, notes: "" },
		...extra,
	} as BankItem;
}
const numeric = (id: string, answers: NumericAnswers, ideas: string[] = []): BankItem =>
	({ ...item(id, "accounting", "easy", ideas), kind: "numeric", numeric: answers }) as BankItem;

const proposition = (id: string): RecapIdeaRef => ({ kind: "proposition", id });
type Session = [at: string, ideas: Array<[RecapIdeaRef, string, MissClass[]]>, topic?: string];
function record(...sessions: Session[]): readonly Recap[] {
	const dir = scratch();
	for (const [at, ideas, topic = "accounting"] of sessions) writeRecap(dir, `chat_${at}`, ideas.map(([idea, name, misses]) => ({ idea, name, topic: topic as TopicId, misses })), at as IsoDate);
	return readRecaps(dir);
}
const firstRandom = () => 0;
const request = (over: Partial<DrawRequest> = {}): DrawRequest => ({ topic: "accounting" as TopicId, level: null, today: TODAY, drawn: new Set(), offered: new Set(), random: firstRandom, ...over });
const ids = (list: readonly { id: string }[]) => list.map(i => i.id).sort();

describe("drawing from the bank", () => {
	const bank = [
		item("acc-0001", "accounting", "easy"), item("acc-0002", "accounting", "hard"), item("acc-0003", "accounting", "easy"),
		item("dcf-0001", "dcf", "easy"), item("lbo-0001", "lbo", "hard"),
	];

	it("draws a Topic session's questions from its Topic, at the asked level", () => {
		assert.deepEqual(ids(drawFromBank(bank, [], request()).items), ["acc-0001", "acc-0002", "acc-0003"]);
		assert.deepEqual(ids(drawFromBank(bank, [], request({ level: "easy" as LevelId })).items), ["acc-0001", "acc-0003"]);
	});

	it("draws from every Topic in Free for all", () => {
		const topics = new Set<string>();
		for (let seed = 0; seed < 20; seed++) {
			let state = seed + 1;
			const random = () => ((state = (state * 16807) % 2147483647) - 1) / 2147483646;
			for (const drawn of drawFromBank(bank, [], request({ topic: null, random })).items) topics.add(drawn.topic);
		}
		assert.deepEqual([...topics].sort(), ["accounting", "dcf", "lbo"]);
	});

	it("never draws more than a few, and never what this session already drew", () => {
		const big = Array.from({ length: 40 }, (_, i) => item(`acc-${1000 + i}`, "accounting", "easy"));
		const first = drawFromBank(big, [], request());
		assert.equal(first.items.length, DRAW_SIZE);
		const drawn = new Set(first.items.map(i => i.id));
		const second = drawFromBank(big, [], request({ drawn }));
		assert.equal(second.items.length, DRAW_SIZE);
		assert.ok(second.items.every(i => !drawn.has(i.id)));
		assert.deepEqual(drawFromBank(bank, [], request({ drawn: new Set(["acc-0001", "acc-0002", "acc-0003"]) })), { returns: [], items: [] });
	});

	it("puts due returns first, least recently practiced first, each with a question tagged with its Idea", () => {
		const tagged = [
			...bank,
			item("acc-0010", "accounting", "hard", ["n_older"]), item("acc-0011", "accounting", "easy", ["n_older"]),
			item("acc-0012", "accounting", "easy", ["n_newer"]),
		];
		const recaps = record(
			["2026-11-20", [[proposition("n_older"), "Older miss", ["structural"]]]],
			["2026-11-24", [[proposition("n_newer"), "Newer miss", ["execution"]], [{ kind: "label", text: "Sign of the cash change" }, "Sign of the cash change", ["cue"]]]],
		);
		const draw = drawFromBank(tagged, recaps, request({ level: "easy" as LevelId }));
		assert.deepEqual(draw.returns.map(r => [r.entry.name, r.item?.id ?? null]), [
			["Older miss", "acc-0011"],
			["Newer miss", "acc-0012"],
			["Sign of the cash change", null],
		]);
		assert.deepEqual(draw.items, [], "three due returns fill the draw");
		assert.equal(drawFromBank(tagged, recaps, request({ level: "hard" as LevelId })).returns[0]!.item?.id, "acc-0010");
		assert.equal(drawFromBank(tagged, recaps, request({ drawn: new Set(["acc-0010", "acc-0011"]) })).returns[0]!.item, null);
	});

	it("skips questions whose Ideas are all in the record and not due yet", () => {
		const tagged = [
			item("acc-0020", "accounting", "easy", ["n_solid"]),
			item("acc-0021", "accounting", "easy", ["n_solid", "n_new"]),
			item("acc-0022", "accounting", "easy", ["n_missed_today"]),
			item("acc-0023", "accounting", "easy", ["n_retired"]),
			item("acc-0024", "accounting", "easy"),
		];
		const recaps = record(
			["2026-11-01", [[proposition("n_retired"), "Retired", []]]],
			["2026-11-05", [[proposition("n_retired"), "Retired", []]]],
			["2026-11-25", [[proposition("n_solid"), "Solid", []]]],
			[TODAY, [[proposition("n_missed_today"), "Missed today", ["structural"]]]],
		);
		const draw = drawFromBank(tagged, recaps, request());
		assert.deepEqual(draw.returns, []);
		assert.deepEqual(ids(draw.items), ["acc-0021", "acc-0024"]);
	});

	it("brings an Idea back on the day it is due, and leaves out other Topics' returns in a Topic session", () => {
		const recaps = record(
			["2026-11-23", [[proposition("n_solid"), "Solid on Monday", []]]],
			["2026-11-25", [[proposition("n_dcf"), "DCF miss", ["cue"]]], "dcf"],
		);
		assert.deepEqual(drawFromBank(bank, recaps, request()).returns.map(r => r.entry.name), ["Solid on Monday"]);
		assert.deepEqual(drawFromBank(bank, recaps, request({ today: "2026-11-25" as IsoDate })).returns, []);
		assert.deepEqual(drawFromBank(bank, recaps, request({ topic: null })).returns.map(r => r.entry.name), ["Solid on Monday", "DCF miss"]);
	});
});

const toolResult = (toolName: string, details: unknown, isError = false) => ({ id: "m_tool", role: "toolResult", toolCallId: "call_0", toolName, content: [{ type: "text", text: "" }], details, isError, timestamp: 1 });

function host(session: Partial<ChatRecord> | null, dataDirectory = scratch()): BankHost {
	return {
		dataDirectory,
		learning: {
			getSession: () => session && ({ id: "chat_p", title: "Accounting", createdAt: "", updatedAt: "", messages: [], kind: "practice", ...session }) as ChatRecord,
			graph: () => ({ propositions: [{ id: "n_due", name: "Depreciation lowers net income" }] }) as unknown as ReturnType<PluginBackendContext["learning"]["graph"]>,
		},
		now: () => new Date(2026, 10, 26, 9),
		random: firstRandom,
	};
}
const context: PluginToolContext = { chatId: "chat_p", agent: "practice" };
const cash: NumericAnswers = [{ label: "Change in net income ($)", value: -7.5, unit: "$", tolerance: 0 }, { label: "Net change in cash ($)", value: 2.5, unit: "$", tolerance: 0 }];
const testBank: Bank = {
	items: [
		numeric("acc-0002", cash, ["n_due"]),
		item("acc-0003", "accounting", "easy"),
		item("mkt-0001", "market", "easy", [], { review: { status: "draft", drafted: [], reviewer: null, notes: "STALE RISK: depends on current rates." } }),
		item("acc-0004", "accounting", "hard", [], { review: { status: "draft", drafted: [], reviewer: null, notes: "STALE RISK: a personal answer." } }),
	],
	rejects: [],
};
type ToolResult = { content: [{ text: string }]; details: Record<string, unknown>; isError?: true };
const run = async (tools: ReturnType<typeof bankTools>, name: string, args: unknown) =>
	await tools.find(t => t.name === name)!.execute("call_x", args) as ToolResult;

describe("the bank_questions tool", () => {
	it("tells the Practitioner that bank questions are starting points, in its description and its result", async () => {
		const tools = bankTools(host({ topic: "accounting" as TopicId }), testBank, context);
		const drawTool = tools.find(t => t.name === BANK_QUESTIONS)!;
		assert.match(drawTool.description, /Bank questions are starting points, not scripts\./);
		const result = await run(tools, BANK_QUESTIONS, {});
		assert.match(result.content[0].text, /^Bank questions are starting points, not scripts\. Use a bank question's wording at most once; retests and returning Ideas always get a fresh surface\. Never announce a problem's target\./);
	});

	it("returns a due item first, with its model answer, rubric, wrong answers and numeric answers", async () => {
		const dir = scratch();
		writeRecap(dir, "chat_earlier", [{ idea: proposition("n_due"), name: "Depreciation lowers net income", topic: "accounting" as TopicId, misses: ["execution"] }], "2026-11-24" as IsoDate);
		const result = await run(bankTools(host({ topic: "accounting" as TopicId }, dir), testBank, context), BANK_QUESTIONS, { level: "easy" });
		const text = result.content[0].text;
		assert.ok(text.indexOf("## Due returns") < text.indexOf("## New questions"));
		assert.match(text, /### Due: Depreciation lowers net income \(proposition n_due\), missed on 2026-11-24\nA bank question on this Idea\. Ask a new question on the same Idea/);
		assert.match(text, /acc-0002 · Accounting · easy · numeric\nQuestion: Question acc-0002\?\nModel answer: Model answer acc-0002\.\nRubric:\n- Required: Point acc-0002\nCommon wrong answers:\n- "Wrong acc-0002": Why acc-0002/);
		assert.match(text, /Numeric answers for the question as written: Change in net income \(\$\) = -7\.5 \(\$, within 0\); Net change in cash \(\$\) = 2\.5 \(\$, within 0\)\./);
		assert.match(text, /Ideas: n_due \(Depreciation lowers net income\)\./);
		assert.deepEqual(result.details, { drawn: ["acc-0002", "acc-0003"], due: ["p:n_due"] });
	});

	it("marks a stale-risk question for grading on reasoning only, and draws every Topic in Free for all", async () => {
		const result = await run(bankTools(host({}), testBank, context), BANK_QUESTIONS, {});
		assert.equal((result.details.drawn as string[]).length, 3);
		assert.match(result.content[0].text, /mkt-0001 · Market knowledge[\s\S]*Stale risk: this answer depends on current market data or is personal\. Grade the reasoning only, never the facts or figures\./);
	});

	it("never repeats a question drawn earlier in the turn or in the saved session", async () => {
		const tools = bankTools(host({ topic: "accounting" as TopicId }), testBank, context);
		const first = await run(tools, BANK_QUESTIONS, {});
		const second = await run(tools, BANK_QUESTIONS, {});
		assert.deepEqual([...first.details.drawn as string[], ...second.details.drawn as string[]].sort(), ["acc-0002", "acc-0003", "acc-0004"]);
		const saved = { topic: "accounting" as TopicId, messages: [toolResult(BANK_QUESTIONS, { drawn: ["acc-0002", "acc-0004"] }), toolResult(BANK_QUESTIONS, { drawn: ["acc-0003"] }, true)] } as unknown as Partial<ChatRecord>;
		const later = await run(bankTools(host(saved), testBank, context), BANK_QUESTIONS, {});
		assert.deepEqual(later.details.drawn, ["acc-0003"]);
	});

	it("offers each due Idea once a session, so later draws reach the other due Ideas and new questions", async () => {
		const dir = scratch();
		["First", "Second", "Third", "Fourth"].forEach((name, i) =>
			writeRecap(dir, `chat_${i}`, [{ idea: { kind: "label", text: name }, name, topic: "accounting" as TopicId, misses: ["execution"] }], `2026-11-2${i}` as IsoDate));
		const tools = bankTools(host({ topic: "accounting" as TopicId }, dir), testBank, context);
		const first = await run(tools, BANK_QUESTIONS, {});
		assert.match(first.content[0].text, /### Due: First[\s\S]*### Due: Second[\s\S]*### Due: Third/);
		const second = await run(tools, BANK_QUESTIONS, {});
		assert.doesNotMatch(second.content[0].text, /### Due: (First|Second|Third)/);
		assert.match(second.content[0].text, /### Due: Fourth[\s\S]*## New questions/);
		const saved = { topic: "accounting" as TopicId, messages: [toolResult(BANK_QUESTIONS, first.details), toolResult(BANK_QUESTIONS, second.details)] } as unknown as Partial<ChatRecord>;
		const later = await run(bankTools(host(saved, dir), testBank, context), BANK_QUESTIONS, {});
		assert.doesNotMatch(later.content[0].text, /### Due:/);
	});

	it("refuses an unknown level", async () => {
		const result = await run(bankTools(host({ topic: "accounting" as TopicId }), testBank, context), BANK_QUESTIONS, { level: "expert" });
		assert.equal(result.isError, true);
	});
});

const thinking = (text: string, at = 2) => ({ id: `m_think_${at}`, role: "custom", customType: "practice-thinking", content: `Your thinking:\n${text}`, display: true, details: { problemCallId: "call_p", text }, timestamp: at });
const typed = (text: string, at = 3) => ({ id: `m_user_${at}`, role: "user", content: [{ type: "text", text }], timestamp: at });
const answered = (...messages: unknown[]) => host({ topic: "accounting" as TopicId, messages } as unknown as Partial<ChatRecord>);
const perGuide = numeric("acc-0130", [{ label: "New enterprise value per guide ($M)", value: 600, unit: "$", tolerance: 0 }]);
const burn = "Annual cash burn ($M)";
const timing = numeric("val-0265", [{ label: "DCF enterprise value ($M)", value: 2100, unit: "$", tolerance: 0 }, { label: "Implied undervaluation (%)", value: 5, unit: "%", tolerance: 0 }]);
const checkBank: Bank = { items: [numeric("acc-0125", [{ label: "EBITDA", value: 400, unit: "$", tolerance: 0 }]), numeric("acc-0002", cash), numeric("lbo-0110", [{ label: burn, value: 5, unit: "$", tolerance: 0 }]), item("acc-0003", "accounting", "basic"), perGuide, timing], rejects: [] };
const ALREADY = (label: string) => `${JSON.stringify(label)} already graded; ask the learner instead.`;
const check = async (session: BankHost, args: unknown) => await run(bankTools(session, checkBank, context), CHECK_NUMERIC, args);

describe("the check_numeric tool", () => {
	it("grades a quoted 200 wrong for an answer of 400, and a quote that is not in the learner's message unclear", async () => {
		const wrong = await check(answered(thinking("EBITDA is 200, not 400")), { item: "acc-0125", answers: [{ label: "EBITDA", quote: "EBITDA is 200", sign: "positive" }] });
		assert.deepEqual(wrong.details, { item: "acc-0125", message: "m_think_2", results: [{ label: "EBITDA", status: "wrong", given: 200 }] });
		assert.equal(wrong.content[0].text, "Code graded your quotes of the learner's latest message against acc-0125: 0 of 1 right. Each graded value is final for this message: ask the learner about a wrong or unclear one, and check their next message.\n- EBITDA: wrong. \"EBITDA is 200\" reads as 200.");
		const unclear = await check(answered(thinking("EBITDA is 200, not 400")), { item: "acc-0125", answers: [{ label: "EBITDA", quote: "EBITDA is 400", sign: "positive" }] });
		assert.deepEqual(unclear.details.results, [{ label: "EBITDA", status: "unclear", why: "not in message" }]);
		assert.match(unclear.content[0].text, /- EBITDA: unclear\. "EBITDA is 400" is not in their latest message word for word\.$/);
	});

	it("grades the sign the Practitioner reads against the label, whatever minus or plus the learner typed", async () => {
		const session = answered(thinking("NI -7.5, cash (2.5), debt +10"));
		const entries = [{ label: "Net change in cash ($)", quote: "cash (2.5)", sign: "negative" }, { label: "Change in net income ($)", quote: "NI -7.5", sign: "positive" }];
		const result = await check(session, { item: "acc-0002", answers: entries });
		assert.deepEqual(result.details.results, [
			{ label: "Change in net income ($)", status: "wrong", given: 7.5 },
			{ label: "Net change in cash ($)", status: "wrong", given: -2.5 },
		]);
	});

	it("grades a value once per learner message, so the lbo-0110 retry asks the learner and never flips a grade to right", async () => {
		const tools = bankTools(answered(thinking("Cash flow is +$5M a year.")), checkBank, context);
		const call = async (quote: string, sign: string) => await run(tools, CHECK_NUMERIC, { item: "lbo-0110", answers: [{ label: burn, quote, sign }] });
		assert.deepEqual((await call("+$5M", "negative")).details.results, [{ label: burn, status: "wrong", given: -5 }]);
		for (const [quote, sign] of [["+$5M", "positive"], ["$5M", "positive"], ["+$5M", "negative"]] as const) {
			const again = await call(quote, sign);
			assert.equal(again.isError, true, `${quote} ${sign}`);
			assert.equal(again.content[0].text, ALREADY(burn));
		}
		const misquoted = bankTools(answered(thinking("Cash flow is +$5M a year.")), checkBank, context);
		const first = await run(misquoted, CHECK_NUMERIC, { item: "lbo-0110", answers: [{ label: burn, quote: "+$5 M", sign: "negative" }] });
		assert.deepEqual(first.details.results, [{ label: burn, status: "unclear", why: "not in message" }]);
		const retry = await run(misquoted, CHECK_NUMERIC, { item: "lbo-0110", answers: [{ label: burn, quote: "+$5M", sign: "positive" }] });
		assert.equal(retry.content[0].text, ALREADY(burn));
	});

	it("keeps a value graded on a message across a server restart, and grades the learner's next message", async () => {
		const said = thinking("Cash flow is +$5M a year.", 2);
		const graded = await check(answered(said), { item: "lbo-0110", answers: [{ label: burn, quote: "+$5M", sign: "negative" }] });
		const restarted = await check(answered(said, toolResult(CHECK_NUMERIC, graded.details)), { item: "lbo-0110", answers: [{ label: burn, quote: "+$5M", sign: "positive" }] });
		assert.equal(restarted.isError, true);
		assert.equal(restarted.content[0].text, ALREADY(burn));
		const next = await check(answered(said, toolResult(CHECK_NUMERIC, graded.details), thinking("Sorry, it burns $5M a year.", 4)), { item: "lbo-0110", answers: [{ label: burn, quote: "burns $5M", sign: "positive" }] });
		assert.deepEqual(next.details, { item: "lbo-0110", message: "m_think_4", results: [{ label: burn, status: "right", given: 5 }] });
	});

	it("refuses a call that repeats a graded value, and grades a value the earlier call left out", async () => {
		const tools = bankTools(answered(thinking("Net income falls by $7.50 and cash goes up $3")), checkBank, context);
		const ni = { label: "Change in net income ($)", quote: "falls by $7.50", sign: "negative" };
		const netCash = { label: "Net change in cash ($)", quote: "goes up $3", sign: "positive" };
		assert.deepEqual(((await run(tools, CHECK_NUMERIC, { item: "acc-0002", answers: [ni] })).details.results as { status: string }[]).map(r => r.status), ["right", "unclear"]);
		assert.equal((await run(tools, CHECK_NUMERIC, { item: "acc-0002", answers: [netCash, ni] })).content[0].text, ALREADY("Change in net income ($)"));
		assert.deepEqual((await run(tools, CHECK_NUMERIC, { item: "acc-0002", answers: [netCash] })).details.results, [
			{ label: "Change in net income ($)", status: "unclear", why: "no quote" },
			{ label: "Net change in cash ($)", status: "wrong", given: 3 },
		]);
	});

	it("checks the quote against the learner's latest answer, from Your thinking or a typed message", async () => {
		const quote = { item: "acc-0125", answers: [{ label: "EBITDA", quote: "400", sign: "positive" }] };
		assert.deepEqual((await check(answered(thinking("I get 400", 2), thinking("No, I get 600", 4)), quote)).details.results, [{ label: "EBITDA", status: "unclear", why: "not in message" }]);
		assert.deepEqual((await check(answered(thinking("No, I get 600", 2), thinking("I get 400", 4)), quote)).details.results, [{ label: "EBITDA", status: "right", given: 400 }]);
		assert.deepEqual((await check(answered(thinking("I get 600", 2), typed("Sorry, 400")), quote)).details.results, [{ label: "EBITDA", status: "right", given: 400 }]);
	});

	it("grades each value on the quote for its label, and a value with no quote is unclear", async () => {
		const result = await check(answered(thinking("Net income falls by $7.50 and cash goes up $3")), { item: "acc-0002", answers: [{ label: "net change in cash ($)", quote: "cash goes up $3", sign: "positive" }] });
		assert.deepEqual(result.details.results, [
			{ label: "Change in net income ($)", status: "unclear", why: "no quote" },
			{ label: "Net change in cash ($)", status: "wrong", given: 3 },
		]);
		assert.match(result.content[0].text, /- Change in net income \(\$\): unclear\. You gave no quote/);
	});

	it("leaves a question whose numeric answer follows the guide against the bank's own check to the rubric", async () => {
		const result = await check(answered(thinking("EV ends at $700M")), { item: "acc-0130", answers: [{ label: "New enterprise value per guide ($M)", quote: "$700M", sign: "positive" }] });
		assert.equal(result.isError, true);
		assert.equal(result.content[0].text, "acc-0130's numeric answers follow the guide where the bank disputes it, so code does not grade it. Grade it against its rubric.");
	});

	it("leaves val-0265 to the rubric, since its keys hold for one timing of its cash flow and another fair timing changes them", async () => {
		const result = await check(answered(thinking("EV is $2,000M, so it is fairly valued")), { item: "val-0265", answers: [{ label: "DCF enterprise value ($M)", quote: "$2,000M", sign: "positive" }] });
		assert.equal(result.isError, true);
		assert.equal(result.content[0].text, "val-0265's numeric answers assume one timing of its cash flow where another fair reading gives other numbers, so code does not grade it. Grade it against its rubric.");
	});

	it("leaves eve-0130, for its rubric answer and its listed wrong answer, and val-0265 in the real bank to the rubric", { skip: process.env.LH_CONTENT_DIR ? false : "set LH_CONTENT_DIR to the content checkout" }, async () => {
		const bank = loadBank(process.env.LH_CONTENT_DIR!, loadCurriculum(process.env.LH_CONTENT_DIR!));
		const label = bank.items.find(i => i.id === "eve-0130")!.numeric![0].label;
		for (const quote of ["$700M", "$600m"]) {
			const result = await run(bankTools(answered(thinking(`New EV is ${quote}`)), bank, context), CHECK_NUMERIC, { item: "eve-0130", answers: [{ label, quote, sign: "positive" }] });
			assert.equal(result.isError, true, quote);
		}
		const valuation = await run(bankTools(answered(thinking("EV is $2,100M")), bank, context), CHECK_NUMERIC, { item: "val-0265", answers: [{ label: "DCF enterprise value ($M)", quote: "$2,100M", sign: "positive" }] });
		assert.equal(valuation.isError, true);
	});

	it("refuses an unknown or conceptual item, an unknown or repeated label, an entry with no sign, and a call before the learner answers", async () => {
		const session = answered(thinking("EBITDA is 400"));
		const refusal = async (args: unknown, at = session) => { const r = await check(at, args); assert.equal(r.isError, true); return r.content[0].text; };
		assert.match(await refusal({ item: "acc-9999", answers: [] }), /is not a bank question id/);
		assert.match(await refusal({ item: "acc-0003", answers: [] }), /acc-0003 has no numeric answers/);
		assert.equal(await refusal({ item: "acc-0125", answers: [{ label: "Revenue", quote: "400", sign: "positive" }] }), "\"Revenue\" is not a value of acc-0125. Its labels are \"EBITDA\".");
		assert.match(await refusal({ item: "acc-0125", answers: [{ label: "EBITDA", quote: "400", sign: "positive" }, { label: "ebitda", quote: "400", sign: "positive" }] }), /has more than one quote/);
		for (const sign of [undefined, "up", -1]) assert.match(await refusal({ item: "acc-0125", answers: [{ label: "EBITDA", quote: "400", sign }] }), /needs a label and a quote, both strings, and a sign, positive or negative/);
		assert.match(await refusal({ item: "acc-0125", answers: "400" }), /answers must be a list/);
		assert.match(await refusal({ item: "acc-0125", answers: [] }, answered()), /has not answered yet/);
	});
});

describe("a tool row the learner opens", () => {
	function openedRow(name: string, args: unknown, result: ToolResult): string {
		const call = { id: "m_a", role: "assistant", content: [{ type: "toolCall", id: "call_1", name, arguments: args }], stopReason: "toolUse", timestamp: 1 } as unknown as LhMessage;
		const done = { id: "m_r", role: "toolResult", toolCallId: "call_1", toolName: name, content: result.content, details: result.details, isError: result.isError ?? false, timestamp: 2 } as unknown as LhMessage;
		const part = projectView([call, done]).flatMap(message => message.parts).find(p => p.toolCallId === "call_1")!;
		return renderToStaticMarkup(createElement(ToolCallCard, { part: toolFallbackPart(part) })).replace(/<[^>]+>/g, " ");
	}
	const answers = /-?7\.5|2\.5|tolerance|Model answer/i;

	it("shows no expected value, tolerance or model answer while the problem is open", async () => {
		const draw = await run(bankTools(host({ topic: "accounting" as TopicId }), testBank, context), BANK_QUESTIONS, { level: "easy" });
		assert.match(draw.content[0].text, /Change in net income \(\$\) = -7\.5/, "the Practitioner still gets the answers");
		const row = openedRow(BANK_QUESTIONS, { level: "easy" }, draw);
		assert.match(row, /acc-0002/);
		assert.doesNotMatch(row, answers);
		const args = { item: "acc-0002", answers: [{ label: "Change in net income ($)", quote: "falls by $10", sign: "negative" }] };
		const graded = await check(answered(thinking("net income falls by $10")), args);
		const checkRow = openedRow(CHECK_NUMERIC, args, graded);
		assert.match(checkRow, /wrong/);
		assert.doesNotMatch(checkRow, answers);
	});

	it("shows a check's grades and never its input, so a quote of the answer the learner never wrote stays hidden", async () => {
		const args = { item: "acc-0002", answers: [{ label: "Change in net income ($)", quote: "falls by $7.50", sign: "negative" }] };
		const graded = await check(answered(thinking("net income falls by $10")), args);
		assert.match(openedRow(CHECK_NUMERIC, args, graded), /falls by \$7\.50/, "the host's own card would show it");
		const { document } = parseHTML("<body><div></div></body>");
		const container = document.querySelector("div") as unknown as HTMLElement;
		renderCheck(container, { toolName: CHECK_NUMERIC, toolCallId: "c", input: args, state: "output-available", result: { content: graded.content, details: graded.details, isError: false }, signal: new AbortController().signal } as never);
		const card = container.querySelector("details")!;
		assert.equal(card.getAttribute("data-tool"), CHECK_NUMERIC);
		assert.match(card.textContent ?? "", /"why": "not in message"/);
		assert.doesNotMatch(card.textContent ?? "", answers);
	});
});

describe("plugin activation", () => {
	function activateWith(contentDir: string | undefined) {
		const instructions: string[] = [];
		const tools: string[][] = [];
		const previous = process.env.LH_CONTENT_DIR;
		if (contentDir) process.env.LH_CONTENT_DIR = contentDir; else delete process.env.LH_CONTENT_DIR;
		const info = console.info, warn = console.warn;
		console.info = console.warn = () => {};
		try {
			activate({
				dataDirectory: scratch(),
				learning: host({}).learning,
				endSession() {},
				registerInstructions(c: { agents: string[]; text: string }) { if (c.agents.includes("practice")) instructions.push(c.text); return () => {}; },
				registerTools(c: { agents: string[]; create: (context: PluginToolContext) => { name: string }[] }) { if (c.agents.includes("practice")) tools.push(c.create(context).map(t => t.name)); return () => {}; },
				handle: () => () => {},
				events: { on: () => () => {} },
				cleanup() {},
			} as unknown as PluginBackendContext);
		} finally {
			console.info = info; console.warn = warn;
			if (previous === undefined) delete process.env.LH_CONTENT_DIR; else process.env.LH_CONTENT_DIR = previous;
		}
		return { instructions, tools: tools.flat() };
	}

	it("gives the Practitioner the bank tools and instructions only when the bank has questions", () => {
		const withBank = activateWith(path.join(import.meta.dirname, "fixtures", "ib-content"));
		assert.deepEqual(withBank.tools, ["write_recap", BANK_QUESTIONS, CHECK_NUMERIC]);
		assert.ok(withBank.instructions.some(text => text.startsWith("## The Question Bank")));
		const named = [...BANK_INSTRUCTIONS.matchAll(/`([a-z_]+)`/g)].map(m => m[1]!);
		assert.deepEqual(named.filter(name => !withBank.tools.includes(name)), [], "the bank instructions name only tools the Practitioner has");
		const without = activateWith(undefined);
		assert.deepEqual(without.tools, ["write_recap"]);
		assert.ok(!without.instructions.some(text => text.includes(BANK_QUESTIONS)));
	});
});

describe("draw time", () => {
	it("draws from 1,877 questions with a 1,000-entry Practice Record in under 50 ms a call", async () => {
		const prefixes: Record<string, string> = { accounting: "acc", "ev-equity": "eve", valuation: "val", dcf: "dcf", "merger-model": "mrg", lbo: "lbo", restructuring: "rst", market: "mkt", "tech-banking": "tec" };
		const topics = Object.keys(prefixes);
		const items = Array.from({ length: 1877 }, (_, i) => item(`${prefixes[topics[i % 9]!]}-${i}`, topics[i % 9]!, i % 2 ? "hard" : "easy", i % 3 ? [`n_${i % 500}`] : []));
		const dir = scratch();
		for (let s = 0; s < 200; s++) {
			const ideas = Array.from({ length: 5 }, (_, i) => ({ idea: proposition(`n_${(s * 5 + i) % 500}`), name: `Idea ${i}`, topic: topics[s % 9] as TopicId, misses: i % 2 ? ["execution" as const] : [] }));
			writeRecap(dir, `chat_${s}`, ideas, `2026-${String(5 + Math.floor(s / 28)).padStart(2, "0")}-${String(1 + (s % 28)).padStart(2, "0")}` as IsoDate);
		}
		const times: number[] = [];
		for (let call = 0; call < 21; call++) {
			const tools = bankTools({ ...host({ topic: "accounting" as TopicId }, dir), random: Math.random }, { items, rejects: [] }, context);
			const started = performance.now();
			const result = await run(tools, BANK_QUESTIONS, {});
			times.push(performance.now() - started);
			assert.equal((result.details.due as string[]).length + (result.details.drawn as string[]).length, DRAW_SIZE);
		}
		const [first, ...warm] = times;
		assert.ok(Math.max(...warm) < 50, `calls took ${warm.map(t => t.toFixed(1)).join(", ")} ms (first ${first!.toFixed(1)} ms)`);
	});
});
