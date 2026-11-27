import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import test from "node:test";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import { Chat } from "../components/chat.tsx";
import type { LhMessage } from "../src/core/native-messages.ts";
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

for (const [dock, kind, messages, field, send] of [
	["Submit thinking", "practice", problem, "practice-thinking-field", "practice-send"],
	["Submit answer", "teach", question, "answer-field", undefined],
] as const) test(`${dock} is disabled and says the tutor is replying while a turn still runs, then comes back`, async () => {
	const savedObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
	Object.assign(globalThis, { ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } });
	const posts: string[] = [];
	let turnInFlight = true;
	let settle!: () => void;
	const settled = new Promise<void>(resolve => { settle = resolve; });
	let fixture: Awaited<ReturnType<typeof mountPluginChrome>> | undefined;
	try {
		fixture = await mountPluginChrome({ activate() {} }, <Chat chatId="one" title="Accounting" kind={kind} initialMessages={messages} initiallyInFlight />, {
			pathname: "/chat/one",
			prepareDom(dom) {
				const prototype = dom.window.HTMLElement.prototype;
				const saved = [[dom.window, "location"], [dom.window, "localStorage"], [prototype, "getAnimations"], [prototype, "offsetWidth"]].map(([object, key]) => ({ object: object as object, key: key as string, descriptor: Object.getOwnPropertyDescriptor(object, key as string) }));
				const values = new Map<string, string>();
				Object.defineProperty(dom.window, "location", { configurable: true, value: new URL("http://fixture/chat/one") });
				Object.defineProperty(dom.window, "localStorage", { configurable: true, value: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } });
				Object.defineProperty(prototype, "getAnimations", { configurable: true, value: () => [] });
				Object.defineProperty(prototype, "offsetWidth", { configurable: true, get() { return this.clientWidth; } });
				return () => { for (const { object, key, descriptor } of saved) { if (descriptor) Object.defineProperty(object, key, descriptor); else Reflect.deleteProperty(object, key); } };
			},
			fetch: async (input, init) => {
				const url = String(input);
				if (init?.method === "POST") posts.push(url);
				if (url === "/api/models") return Response.json({ providers: [], models: [], slots: {} });
				if (url === "/api/settings") return Response.json({});
				if (url === "/api/chats/one") return Response.json({ id: "one", kind, messages, turnInFlight });
				if (url === "/api/chats/one/side-chats") return Response.json({ threads: [] });
				if (url.startsWith("/api/jobs")) return Response.json({ jobs: [], turnInFlight });
				if (url === "/api/chats/one/stream") return settled.then(() => new Response("data: [DONE]\n\n"));
				return new Promise<Response>(() => {});
			},
		});
		const mounted = fixture;
		const editor = mounted.document.querySelector<HTMLElement>(`[data-testid="${field}"] [data-file-path-input]`);
		assert.ok(editor, `the dock shows its ${field}`);
		await act(async () => { editor.textContent = "Net income falls by 7.50."; editor.dispatchEvent(new window.Event("input", { bubbles: true })); });
		const button = send ? mounted.document.querySelector<HTMLButtonElement>(`[data-testid="${send}"]`) : [...mounted.document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === dock);
		assert.ok(button, `the dock shows ${dock}`);
		assert.equal(button.disabled, true, `${dock} must not look clickable while the tutor's turn runs`);
		assert.match(button.closest("form, [data-testid=practice-thinking-field]")?.textContent ?? "", /tutor is replying…/);
		await mounted.click(button);
		assert.deepEqual(posts.filter(url => url === "/api/chat"), [], "nothing is sent mid-turn");
		assert.equal(editor.textContent, "Net income falls by 7.50.", "the typed work stays in the field");
		turnInFlight = false;
		settle();
		for (let i = 0; i < 50 && button.disabled; i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 100)); });
		assert.equal(button.disabled, false, `${dock} comes back once the turn settles`);
		assert.doesNotMatch(button.closest("form, [data-testid=practice-thinking-field]")?.textContent ?? "", /tutor is replying…/);
	} finally {
		await fixture?.close();
		if (savedObserver) Object.defineProperty(globalThis, "ResizeObserver", savedObserver); else Reflect.deleteProperty(globalThis, "ResizeObserver");
	}
});
