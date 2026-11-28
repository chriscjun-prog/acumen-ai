import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import test from "node:test";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import { Chat } from "../components/chat.tsx";
import { cardPosePair, newCardSessionMessage, type LhMessage } from "../src/core/native-messages.ts";
import { newPluginProblemSnapshot, preparePluginProblemType, validatePluginProblemInput } from "../src/core/plugin-problems.ts";
import type { PluginProblemInput } from "../src/core/plugin-problems.ts";
import { mountPluginChrome } from "./helpers/plugin-chrome.tsx";

const ask: LhMessage = { id: "ask", role: "user", content: "Accounting", timestamp: 1 };
const problem: LhMessage[] = [
	ask,
	{ ...fauxAssistantMessage([fauxToolCall("problem", { statement: "Depreciation rises by 10 at a 25% tax rate. How does net income change?" }, { id: "call" })], { stopReason: "toolUse" }), id: "pose" } as LhMessage,
	{ id: "ack", role: "toolResult", toolCallId: "call", toolName: "problem", content: [{ type: "text", text: "Problem posed" }], isError: false, timestamp: 2 },
];
const question: LhMessage[] = [
	ask,
	{ ...fauxAssistantMessage([fauxToolCall("explain", { question: "Why does depreciation lower taxes?", correctAnswer: "It is deductible." }, { id: "call" })], { stopReason: "toolUse" }), id: "pose" } as LhMessage,
];
const check: LhMessage[] = [
	ask,
	{ ...fauxAssistantMessage([fauxToolCall("probe_done", { assessment: { strands: [{ strand: "Taxes", assessment: "Knows the basics" }] } }, { id: "done" })], { stopReason: "toolUse" }), id: "probe" } as LhMessage,
	{ id: "done-ack", role: "toolResult", toolCallId: "done", toolName: "probe_done", content: [{ type: "text", text: "Probe complete" }], isError: false, timestamp: 2 },
	{ ...fauxAssistantMessage([fauxToolCall("explain", { question: "Why does depreciation lower taxes?", correctAnswer: "It is deductible.", nodeId: "n1", type: "check" }, { id: "call" })], { stopReason: "toolUse" }), id: "pose" } as LhMessage,
];

const cardType = preparePluginProblemType({
	id: "card", label: "Card", contractVersion: 1, tool: { toolName: "pose_card", description: "Posed only by code." },
	problemSchema: { type: "object", additionalProperties: false, required: ["card"], properties: { card: { type: "string" } } },
	submissionSchema: { type: "object", additionalProperties: false, required: ["answer", "hints"], properties: { answer: { type: "string" }, hints: { type: "integer", minimum: 0, maximum: 3 } } },
});
const accepted = validatePluginProblemInput(cardType, { chatId: "one", input: { statement: "Depreciation rises by $10 at a 25% tax rate. How does net income change?", mode: "recall", modelSolution: "It falls by $7.50.", payload: { card: "acc-1" } } });
const cardSnapshot = newPluginProblemSnapshot("ib", cardType, (accepted as { value: PluginProblemInput }).value, "p1");
const cardFront: LhMessage[] = [newCardSessionMessage(), ...cardPosePair(cardSnapshot, "pose_card", { tags: ["Easy", "From the bank · Accounting"], progress: { done: 0, total: 3 } })];
const cardRetry: LhMessage[] = [
	...cardFront,
	{ id: "sub", role: "custom", customType: "plugin-problem-submission", display: true, content: "", timestamp: 3,
		details: { kind: "plugin-problem-submission", problemId: "p1", pluginId: "ib", typeId: "card", contractVersion: 1, submission: { answer: "It falls by $10", hints: 0 }, thinking: "", submittedAt: "" } },
	{ ...fauxAssistantMessage([fauxToolCall("grade_card", {}, { id: "grade" })], { stopReason: "toolUse" }), id: "grading" } as LhMessage,
	{ id: "graded", role: "toolResult", toolCallId: "grade", toolName: "grade_card", content: [{ type: "text", text: "graded" }], isError: false, timestamp: 4,
		details: { cardFlip: { state: "retry", line: "The tax saving is missing.", hints: ["Look at tax.", "Tax falls by a quarter of it.", "With $8 more, tax falls by $2."] } } } as LhMessage,
];
const cardAvailable = { problemId: "p1", status: "available" as const };

async function mountSession(kind: "practice" | "teach", messages: LhMessage[], { holdPosts = false, cards = false } = {}) {
	const posts: string[] = [], sent: Array<{ input?: { submission?: { answer?: string; hints?: number } } }> = [];
	let releasePosts = () => {};
	const postsReleased = holdPosts ? new Promise<void>(resolve => { releasePosts = resolve; }) : Promise.resolve();
	const session = (chatId: string) => <Chat key={chatId} chatId={chatId} title="Accounting" kind={kind} initialMessages={messages} initialPluginProblemAvailability={cards ? cardAvailable : undefined} />;
	const fixture = await mountPluginChrome({ activate() {} }, session("one"), {
		pathname: "/chat/one",
		prepareDom(dom) {
			const prototype = dom.window.HTMLElement.prototype;
			const saved = [[dom.window, "location"], [dom.window, "localStorage"], [dom.window, "getSelection"], [prototype, "getAnimations"], [prototype, "offsetWidth"]].map(([object, key]) => ({ object: object as object, key: key as string, descriptor: Object.getOwnPropertyDescriptor(object, key as string) }));
			const values = new Map<string, string>();
			Object.defineProperty(dom.window, "location", { configurable: true, value: new URL("http://fixture/chat/one") });
			Object.defineProperty(dom.window, "localStorage", { configurable: true, value: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } });
			Object.defineProperty(dom.window, "getSelection", { configurable: true, value: () => ({ rangeCount: 0, anchorNode: null, focusNode: null }) });
			Object.defineProperty(prototype, "getAnimations", { configurable: true, value: () => [] });
			Object.defineProperty(prototype, "offsetWidth", { configurable: true, get() { return this.clientWidth; } });
			return () => { for (const { object, key, descriptor } of saved) { if (descriptor) Object.defineProperty(object, key, descriptor); else Reflect.deleteProperty(object, key); } };
		},
		fetch: async (input, init) => {
			const url = String(input);
			if (init?.method === "POST") posts.push(url);
			if (url === "/api/chat") sent.push(JSON.parse(String(init!.body)));
			if (url === "/api/models") return Response.json({ providers: [], models: [], slots: {} });
			if (url === "/api/settings") return Response.json({});
			if (url === "/api/chat") return postsReleased.then(() => Response.json({ accepted: true }));
			if (/^\/api\/chats\/(one|two)$/.test(url)) return Response.json({ id: url.split("/").pop(), kind, messages, turnInFlight: false, ...(cards ? { pluginProblemAvailability: cardAvailable } : {}) });
			if (url.endsWith("/stream")) return new Response("data: [DONE]\n\n");
			if (url.endsWith("/side-chats")) return Response.json({ threads: [] });
			if (url.startsWith("/api/jobs")) return Response.json({ jobs: [], turnInFlight: false });
			return new Promise<Response>(() => {});
		},
	});
	const field = (testid: string) => fixture.document.querySelector<HTMLElement>(`[data-testid="${testid}"] [data-file-path-input]`);
	const type = async (testid: string, value: string) => { await act(async () => { const editor = field(testid)!; editor.textContent = value; editor.dispatchEvent(new window.Event("input", { bubbles: true })); }); };
	const leaveAndOpen = async (chatId: string) => { await fixture.render(null); await fixture.render(session(chatId)); };
	const wait = async (done: () => boolean) => { for (let i = 0; i < 50 && !done(); i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); };
	const typeCard = async (value: string) => {
		const answer = fixture.document.querySelector<HTMLTextAreaElement>('[data-testid="card-answer"]')!;
		await act(async () => {
			Object.getOwnPropertyDescriptor(Object.getPrototypeOf(answer), "value")!.set!.call(answer, value);
			answer.dispatchEvent(new window.Event("input", { bubbles: true }));
			answer.dispatchEvent(new window.Event("keyup", { bubbles: true }));
		});
	};
	const release = async () => { releasePosts(); await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); }); };
	return { fixture, posts, sent, field, type, typeCard, leaveAndOpen, wait, release };
}

async function withResizeObserver(run: () => Promise<void>) {
	const savedObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
	Object.assign(globalThis, { ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } });
	try { await run(); }
	finally { if (savedObserver) Object.defineProperty(globalThis, "ResizeObserver", savedObserver); else Reflect.deleteProperty(globalThis, "ResizeObserver"); }
}

test("half-typed thinking on a Practice problem survives leaving the session and coming back, and clears once submitted", () => withResizeObserver(async () => {
	const session = await mountSession("practice", problem);
	try {
		const { field, type, leaveAndOpen, wait, posts, fixture } = session;
		await type("practice-thinking-field", "Net income falls by 7.50");
		await leaveAndOpen("one");
		assert.equal(field("practice-thinking-field")?.textContent, "Net income falls by 7.50", "coming back shows the half-typed thinking");
		await leaveAndOpen("two");
		assert.equal(field("practice-thinking-field")?.textContent, "", "another session does not show it");
		await leaveAndOpen("one");
		assert.equal(field("practice-thinking-field")?.textContent, "Net income falls by 7.50", "the draft is still there after visiting another session");
		await fixture.click(fixture.document.querySelector<HTMLButtonElement>('[data-testid="practice-send"]')!);
		await wait(() => field("practice-thinking-field")?.textContent === "");
		assert.deepEqual(posts.filter(url => url === "/api/chat"), ["/api/chat"], "the thinking was submitted");
		assert.equal(field("practice-thinking-field")?.textContent, "", "the field clears once the submission is accepted");
		await leaveAndOpen("one");
		assert.equal(field("practice-thinking-field")?.textContent, "", "coming back after submitting shows no draft");
	} finally {
		await session.fixture.close();
	}
}));

test("a half-typed answer to a Learn question survives leaving the session and coming back", () => withResizeObserver(async () => {
	const session = await mountSession("teach", question);
	try {
		const { field, type, leaveAndOpen } = session;
		await type("answer-field", "Depreciation is a deductible expense");
		await leaveAndOpen("one");
		assert.equal(field("answer-field")?.textContent, "Depreciation is a deductible expense", "coming back shows the half-typed answer");
		await leaveAndOpen("two");
		assert.equal(field("answer-field")?.textContent, "", "another session does not show it");
	} finally {
		await session.fixture.close();
	}
}));

test("half-typed reading thinking on a Learn check survives leaving the session and coming back", () => withResizeObserver(async () => {
	const session = await mountSession("teach", check);
	try {
		const { field, type, leaveAndOpen } = session;
		assert.ok(field("reading-thinking-field"), "the check shows the reading-thinking field");
		await type("reading-thinking-field", "Taxes fall because the expense is deductible");
		await leaveAndOpen("one");
		assert.equal(field("reading-thinking-field")?.textContent, "Taxes fall because the expense is deductible", "coming back shows the half-typed reading thinking");
	} finally {
		await session.fixture.close();
	}
}));

for (const newerWork of [false, true]) test(`an acknowledgment that lands after leaving and coming back ${newerWork ? "keeps the newer thinking" : "clears the field on screen"}`, () => withResizeObserver(async () => {
	const session = await mountSession("practice", problem, { holdPosts: true });
	try {
		const { field, type, leaveAndOpen, release, posts, fixture } = session;
		await type("practice-thinking-field", "Net income falls by 7.50");
		await fixture.click(fixture.document.querySelector<HTMLButtonElement>('[data-testid="practice-send"]')!);
		assert.deepEqual(posts.filter(url => url === "/api/chat"), ["/api/chat"], "the thinking was sent and waits for its acknowledgment");
		await leaveAndOpen("one");
		if (newerWork) await type("practice-thinking-field", "Newer work: the tax saving is 2.50");
		await release();
		const expected = newerWork ? "Newer work: the tax saving is 2.50" : "";
		assert.equal(field("practice-thinking-field")?.textContent, expected, "the open dock shows what is left to submit");
		await leaveAndOpen("one");
		assert.equal(field("practice-thinking-field")?.textContent, expected, "the next visit shows the same");
	} finally {
		await session.fixture.close();
	}
}));

test("a half-typed card answer survives leaving the session and coming back", () => withResizeObserver(async () => {
	const session = await mountSession("practice", cardFront, { cards: true });
	try {
		const { fixture, typeCard, leaveAndOpen } = session;
		const answer = () => fixture.document.querySelector<HTMLTextAreaElement>('[data-testid="card-answer"]')?.value ?? null;
		await fixture.click(fixture.document.querySelector<HTMLButtonElement>('[data-testid="card-type"]')!);
		await typeCard("Net income falls by");
		assert.equal(answer(), "Net income falls by", "the answer box holds what was typed");
		await leaveAndOpen("one");
		assert.equal(answer(), "Net income falls by", "coming back shows the answer box with the half-typed answer");
		await leaveAndOpen("two");
		assert.equal(answer(), null, "another session does not show it");
		await leaveAndOpen("one");
		assert.equal(answer(), "Net income falls by", "the answer is still there after visiting another session");
	} finally {
		await session.fixture.close();
	}
}));

test("the hints opened on a retry and the half-typed retry survive leaving the session, and the retry sends their count", () => withResizeObserver(async () => {
	const session = await mountSession("practice", cardRetry, { cards: true });
	try {
		const { fixture, typeCard, leaveAndOpen, wait, sent } = session;
		const q = (testid: string) => fixture.document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
		const hints = () => fixture.document.querySelectorAll('[data-testid="card-hint"]').length;
		await wait(() => !!q("card-another-hint"));
		await fixture.click(q("card-another-hint")!);
		await fixture.click(q("card-type")!);
		await typeCard("It falls by $7.50");
		await leaveAndOpen("one");
		assert.equal(hints(), 2, "coming back shows the two hints that were open");
		assert.equal((q("card-answer") as HTMLTextAreaElement | null)?.value, "It falls by $7.50", "and the half-typed retry");
		await wait(() => !(q("card-submit") as HTMLButtonElement | null)?.disabled);
		await fixture.click(q("card-submit")!);
		await wait(() => sent.length > 0);
		assert.deepEqual(sent.map(body => body.input?.submission), [{ answer: "It falls by $7.50", hints: 2 }], "the retry carries the two hints opened");
	} finally {
		await session.fixture.close();
	}
}));
