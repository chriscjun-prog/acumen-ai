import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import test from "node:test";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { Chat } from "../components/chat.tsx";
import { needsContinuation, type LhMessage } from "../src/core/native-messages.ts";
import { mountPluginChrome } from "./helpers/plugin-chrome.tsx";

const reply = "The reaction the continuation owed.";
const owed: LhMessage[] = [
	{ id: "ask", role: "user", content: "Teach me deferred tax", timestamp: 1 },
	{ ...fauxAssistantMessage([fauxToolCall("list_sessions", {}, { id: "call" })], { stopReason: "toolUse" }), id: "lookup" } as LhMessage,
	{ id: "found", role: "toolResult", toolCallId: "call", toolName: "list_sessions", content: [{ type: "text", text: "No earlier sessions." }], isError: false, timestamp: 2 },
];
const answered: LhMessage[] = [...owed, { ...fauxAssistantMessage([fauxText(reply)]), id: "reaction" } as LhMessage];

async function openOwedSession(strictMode: boolean, ackLost = false) {
	const requests: string[] = [];
	let continued = false;
	let ack!: () => void;
	const acknowledged = new Promise<void>(resolve => { ack = resolve; });
	const savedObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
	Object.assign(globalThis, { ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } });
	const fixture = await mountPluginChrome({ activate() {} }, <Chat chatId="one" title="Deferred tax" initialMessages={owed} />, {
		strictMode,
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
			const method = init?.method ?? "GET";
			requests.push(`${method} ${url}`);
			if (url === "/api/models") return Response.json({ providers: [], models: [], slots: {} });
			if (url === "/api/settings") return Response.json({});
			if (url === "/api/chats/one") return Response.json({ id: "one", messages: continued ? answered : owed, turnInFlight: false });
			if (url === "/api/chats/one/side-chats") return Response.json({ threads: [] });
			if (url.startsWith("/api/jobs")) return Response.json({ jobs: [], turnInFlight: false });
			if (url === "/api/chat" && method === "POST") {
				await acknowledged;
				continued = true;
				if (ackLost) throw new TypeError("Failed to fetch");
				return new Response("accepted");
			}
			if (url === "/api/chats/one/stream") return new Response(`data: ${JSON.stringify({ type: "turn-settled" })}\n\n`);
			return new Promise<Response>(() => {});
		},
	});
	const settle = async (done: () => boolean) => {
		for (let i = 0; i < 50 && !done(); i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
	};
	const close = async () => {
		await fixture.close();
		if (savedObserver) Object.defineProperty(globalThis, "ResizeObserver", savedObserver); else Reflect.deleteProperty(globalThis, "ResizeObserver");
	};
	return { document: fixture.document, requests, settle, ack, close };
}

for (const strictMode of [false, true]) test(`a session owing a continuation shows the continuation's result without a reload${strictMode ? " (StrictMode)" : ""}`, async () => {
	assert.equal(needsContinuation(owed), true, "the seed owes a continuation");
	const mounted = await openOwedSession(strictMode);
	try {
		await mounted.settle(() => mounted.requests.includes("POST /api/chat"));
		mounted.ack();
		const shows = () => mounted.document.body.textContent?.includes(reply) === true;
		await mounted.settle(shows);
		assert.equal(mounted.requests.filter(r => r === "POST /api/chat").length, 1, "one continuation runs");
		assert.ok(mounted.requests.includes("GET /api/chats/one/stream"), "the view attaches to the continuation it started");
		assert.ok(shows(), "the view shows the saved reaction with no reload");
	} finally {
		await mounted.close();
	}
});

for (const strictMode of [false, true]) test(`a continuation saved behind a lost acknowledgement still shows on the open page${strictMode ? " (StrictMode)" : ""}`, async () => {
	const mounted = await openOwedSession(strictMode, true);
	try {
		await mounted.settle(() => mounted.requests.includes("POST /api/chat"));
		mounted.ack();
		const shows = () => mounted.document.body.textContent?.includes(reply) === true;
		await mounted.settle(shows);
		assert.equal(mounted.requests.filter(r => r === "POST /api/chat").length, 1, "the continuation is not sent again");
		assert.ok(shows(), "the view reads the saved reply with no reload");
	} finally {
		await mounted.close();
	}
});
