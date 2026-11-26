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
import type { Bank, BankItem, NumericAnswers } from "../plugins/ib/src/bank.ts";
import { BANK_QUESTIONS, CHECK_NUMERIC, bankTools, type BankHost } from "../plugins/ib/src/bank-tools.ts";
import { activate } from "../plugins/ib/src/backend.ts";
import { DRAW_SIZE, drawFromBank, type DrawRequest } from "../plugins/ib/src/draw.ts";
import { readRecaps, writeRecap, type IdeaId, type IsoDate, type MissClass, type Recap } from "../plugins/ib/src/practice-record.ts";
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
	({ ...item(id, "accounting", "basic", ideas), kind: "numeric", numeric: answers }) as BankItem;

const proposition = (id: string): IdeaId => ({ kind: "proposition", id });
type Session = [at: string, ideas: Array<[IdeaId, string, MissClass[]]>, topic?: string];
function record(...sessions: Session[]): readonly Recap[] {
	const dir = scratch();
	for (const [at, ideas, topic = "accounting"] of sessions) writeRecap(dir, `chat_${at}`, ideas.map(([idea, name, misses]) => ({ idea, name, topic: topic as TopicId, misses })), at as IsoDate);
	return readRecaps(dir);
}
const firstRandom = () => 0;
const request = (over: Partial<DrawRequest> = {}): DrawRequest => ({ topic: "accounting" as TopicId, level: null, today: TODAY, drawn: new Set(), random: firstRandom, ...over });
const ids = (list: readonly { id: string }[]) => list.map(i => i.id).sort();

describe("drawing from the bank", () => {
	const bank = [
		item("acc-0001", "accounting", "basic"), item("acc-0002", "accounting", "advanced"), item("acc-0003", "accounting", "basic"),
		item("dcf-0001", "dcf", "basic"), item("lbo-0001", "lbo", "advanced"),
	];

	it("draws a Topic session's questions from its Topic, at the asked level", () => {
		assert.deepEqual(ids(drawFromBank(bank, [], request()).items), ["acc-0001", "acc-0002", "acc-0003"]);
		assert.deepEqual(ids(drawFromBank(bank, [], request({ level: "basic" as LevelId })).items), ["acc-0001", "acc-0003"]);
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
		const big = Array.from({ length: 40 }, (_, i) => item(`acc-${1000 + i}`, "accounting", "basic"));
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
			item("acc-0010", "accounting", "advanced", ["n_older"]), item("acc-0011", "accounting", "basic", ["n_older"]),
			item("acc-0012", "accounting", "basic", ["n_newer"]),
		];
		const recaps = record(
			["2026-11-20", [[proposition("n_older"), "Older miss", ["structural"]]]],
			["2026-11-24", [[proposition("n_newer"), "Newer miss", ["execution"]], [{ kind: "label", text: "Sign of the cash change" }, "Sign of the cash change", ["cue"]]]],
		);
		const draw = drawFromBank(tagged, recaps, request({ level: "basic" as LevelId }));
		assert.deepEqual(draw.returns.map(r => [r.entry.name, r.item?.id ?? null]), [
			["Older miss", "acc-0011"],
			["Newer miss", "acc-0012"],
			["Sign of the cash change", null],
		]);
		assert.deepEqual(draw.items, [], "three due returns fill the draw");
		assert.equal(drawFromBank(tagged, recaps, request({ level: "advanced" as LevelId })).returns[0]!.item?.id, "acc-0010");
		assert.equal(drawFromBank(tagged, recaps, request({ drawn: new Set(["acc-0010", "acc-0011"]) })).returns[0]!.item, null);
	});

	it("skips questions whose Ideas are all in the record and not due yet", () => {
		const tagged = [
			item("acc-0020", "accounting", "basic", ["n_solid"]),
			item("acc-0021", "accounting", "basic", ["n_solid", "n_new"]),
			item("acc-0022", "accounting", "basic", ["n_missed_today"]),
			item("acc-0023", "accounting", "basic", ["n_retired"]),
			item("acc-0024", "accounting", "basic"),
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

const thinking = (text: string) => ({ id: `m_${text.length}`, role: "custom", customType: "practice-thinking", content: `Your thinking:\n${text}`, display: true, details: { problemCallId: "call_1", text }, timestamp: 1 });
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
		item("acc-0003", "accounting", "basic"),
		item("mkt-0001", "market", "basic", [], { review: { status: "draft", drafted: [], reviewer: null, notes: "STALE RISK: depends on current rates." } }),
		item("acc-0004", "accounting", "advanced", [], { review: { status: "draft", drafted: [], reviewer: null, notes: "STALE RISK: a personal answer." } }),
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
		const result = await run(bankTools(host({ topic: "accounting" as TopicId }, dir), testBank, context), BANK_QUESTIONS, { level: "basic" });
		const text = result.content[0].text;
		assert.ok(text.indexOf("## Due returns") < text.indexOf("## New questions"));
		assert.match(text, /### Due: Depreciation lowers net income \(proposition n_due\), missed on 2026-11-24\nA bank question on this Idea\. Ask a new question on the same Idea/);
		assert.match(text, /acc-0002 · Accounting · basic · numeric\nQuestion: Question acc-0002\?\nModel answer: Model answer acc-0002\.\nRubric:\n- Required: Point acc-0002\nCommon wrong answers:\n- "Wrong acc-0002": Why acc-0002/);
		assert.match(text, /Numeric answers, checked by `check_numeric` when you pose it with these numbers: Change in net income \(\$\) = -7\.5 \(\$, within 0\); Net change in cash \(\$\) = 2\.5 \(\$, within 0\)\./);
		assert.match(text, /Ideas: n_due \(Depreciation lowers net income\)\./);
		assert.deepEqual(result.details, { drawn: ["acc-0002", "acc-0003"], due: ["Depreciation lowers net income"] });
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

	it("refuses an unknown level", async () => {
		const result = await run(bankTools(host({ topic: "accounting" as TopicId }), testBank, context), BANK_QUESTIONS, { level: "expert" });
		assert.equal(result.isError, true);
	});
});

describe("the check_numeric tool", () => {
	const session = (...texts: string[]) => ({ topic: "accounting" as TopicId, messages: texts.map(thinking) } as unknown as Partial<ChatRecord>);

	it("grades the learner's latest answer in code", async () => {
		const result = await run(bankTools(host(session("Cash is up 9", "NI down 7.50 and cash up 2.5")), testBank, context), CHECK_NUMERIC, { item: "acc-0002" });
		assert.match(result.content[0].text, /^Code checked the learner's latest answer against acc-0002: 2 of 2 correct\.\n- Change in net income \(\$\): correct \(they gave "7\.50"\)\.\n- Net change in cash \(\$\): correct \(they gave "2\.5"\)\./);
		assert.deepEqual(result.details.results, [{ label: "Change in net income ($)", status: "correct" }, { label: "Net change in cash ($)", status: "correct" }]);
	});

	it("names a wrong number, a sign miss and a missing value", async () => {
		const sign = await run(bankTools(host(session("NI goes up by 7.5")), testBank, context), CHECK_NUMERIC, { item: "acc-0002" });
		assert.match(sign.content[0].text, /0 of 2 correct/);
		assert.match(sign.content[0].text, /- Change in net income \(\$\): right size, but the direction is opposite or not stated \(they gave "7\.5"\)/);
		assert.match(sign.content[0].text, /- Net change in cash \(\$\): missing \(they gave no number for it in \$\)/);
		const wrong = await run(bankTools(host(session("NI down 7.50 and cash up 9")), testBank, context), CHECK_NUMERIC, { item: "acc-0002" });
		assert.match(wrong.content[0].text, /- Net change in cash \(\$\): wrong \(they gave "9"\)/);
		const missing = await run(bankTools(host(session("I think net income falls.")), testBank, context), CHECK_NUMERIC, { item: "acc-0002" });
		assert.match(missing.content[0].text, /- Change in net income \(\$\): missing/);
	});

	it("asks the Practitioner which number is the answer when one disagrees, without naming the right one", async () => {
		const answer = session("NI down 7.50, or maybe down 10. Cash up 2.5");
		const result = await run(bankTools(host(answer), testBank, context), CHECK_NUMERIC, { item: "acc-0002" });
		assert.match(result.content[0].text, /- Change in net income \(\$\): unclear\. They gave both "7\.50" and "10" for it\. Ask which number is their answer, without saying which one is right/);
		assert.deepEqual(result.details.results, [{ label: "Change in net income ($)", status: "unclear" }, { label: "Net change in cash ($)", status: "unclear" }], "the 10 names no value, so it may be for either");
	});

	it("reads a plain message when it is the latest answer", async () => {
		const messages = [thinking("NI up 1"), { id: "m_u", role: "user", content: [{ type: "text", text: "Final: NI -7.5, cash +2.5" }], timestamp: 2 }];
		const result = await run(bankTools(host({ messages } as unknown as Partial<ChatRecord>), testBank, context), CHECK_NUMERIC, { item: "acc-0002" });
		assert.match(result.content[0].text, /2 of 2 correct/);
	});

	it("refuses an unknown item, an item with no numbers, and a session with no answer yet", async () => {
		const tools = bankTools(host(session()), testBank, context);
		for (const [args, problem] of [[{ item: "acc-9999" }, /is not a bank question id/], [{ item: "acc-0003" }, /has no numeric answers/], [{ item: "acc-0002" }, /has not answered yet/]] as const) {
			const result = await run(tools, CHECK_NUMERIC, args);
			assert.equal(result.isError, true);
			assert.match(result.content[0].text, problem);
		}
	});
});

describe("a tool row the learner opens", () => {
	/** The text of the transcript row for this call once the learner expands it. */
	function openedRow(name: string, args: unknown, result: ToolResult): string {
		const call = { id: "m_a", role: "assistant", content: [{ type: "toolCall", id: "call_1", name, arguments: args }], stopReason: "toolUse", timestamp: 1 } as unknown as LhMessage;
		const done = { id: "m_r", role: "toolResult", toolCallId: "call_1", toolName: name, content: result.content, details: result.details, isError: result.isError ?? false, timestamp: 2 } as unknown as LhMessage;
		const part = projectView([call, done]).flatMap(message => message.parts).find(p => p.toolCallId === "call_1")!;
		return renderToStaticMarkup(createElement(ToolCallCard, { part: toolFallbackPart(part) })).replace(/<[^>]+>/g, " ");
	}
	const answers = /-?7\.5|2\.5|tolerance|Model answer/i;

	it("shows no expected value, tolerance or model answer while the problem is open", async () => {
		const answer = { topic: "accounting" as TopicId, messages: [thinking("net income falls by $10 and cash rises by $4")] } as unknown as Partial<ChatRecord>;
		const tools = bankTools(host(answer), testBank, context);
		const draw = await run(tools, BANK_QUESTIONS, { level: "basic" });
		const check = await run(tools, CHECK_NUMERIC, { item: "acc-0002" });
		assert.match(draw.content[0].text, /Change in net income \(\$\) = -7\.5/, "the Practitioner still gets the answers");
		assert.doesNotMatch(openedRow(BANK_QUESTIONS, { level: "basic" }, draw), answers);
		const row = openedRow(CHECK_NUMERIC, { item: "acc-0002" }, check);
		assert.match(row, /wrong/);
		assert.doesNotMatch(row, answers);
		assert.doesNotMatch(check.content[0].text, /7\.5|2\.5/);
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
				events: { on: () => () => {} },
				beforeStop() {},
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
		const without = activateWith(undefined);
		assert.deepEqual(without.tools, ["write_recap"]);
		assert.ok(!without.instructions.some(text => text.includes(BANK_QUESTIONS)));
	});
});

describe("draw time", () => {
	it("draws from 1,877 questions with a 1,000-entry Practice Record in under 50 ms a call", async () => {
		const prefixes: Record<string, string> = { accounting: "acc", "ev-equity": "eve", valuation: "val", dcf: "dcf", "merger-model": "mrg", lbo: "lbo", restructuring: "rst", market: "mkt", "tech-banking": "tec" };
		const topics = Object.keys(prefixes);
		const items = Array.from({ length: 1877 }, (_, i) => item(`${prefixes[topics[i % 9]!]}-${i}`, topics[i % 9]!, i % 2 ? "advanced" : "basic", i % 3 ? [`n_${i % 500}`] : []));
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
