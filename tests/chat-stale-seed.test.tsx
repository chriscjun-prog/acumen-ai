import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import test from "node:test";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import { Chat } from "../components/chat.tsx";
import type { LhMessage } from "../src/core/native-messages.ts";
import { mountPluginChrome } from "./helpers/plugin-chrome.tsx";

const statement = "Depreciation rises by 10 at a 25% tax rate. How does net income change?";
const ask: LhMessage = { id: "ask", role: "user", content: "Accounting", timestamp: 1 };
const posed: LhMessage[] = [
	ask,
	{ ...fauxAssistantMessage([fauxToolCall("problem", { statement }, { id: "call" })], { stopReason: "toolUse" }), id: "pose" } as LhMessage,
	{ id: "ack", role: "toolResult", toolCallId: "call", toolName: "problem", content: [{ type: "text", text: "Problem posed" }], isError: false, timestamp: 2 },
];

type SavedRecord = { messages: readonly LhMessage[]; turnInFlight: boolean; title?: string; compacting?: boolean };

async function mountOnStaleSeed(record: SavedRecord, seed: { initiallyCompacting?: boolean } = {}) {
	const requests: string[] = [];
	const fixture = await mountPluginChrome({ activate() {} }, <Chat chatId="one" title="Accounting" kind="practice" initialMessages={[]} {...seed} />, {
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
			requests.push(`${init?.method ?? "GET"} ${url}`);
			if (url === "/api/models") return Response.json({ providers: [], models: [], slots: {} });
			if (url === "/api/settings") return Response.json({});
			if (url === "/api/chats/one") return Response.json({ id: "one", kind: "practice", ...record });
			if (url === "/api/chats/one/side-chats") return Response.json({ threads: [] });
			if (url.startsWith("/api/jobs")) return Response.json({ jobs: [], turnInFlight: record.turnInFlight });
			return new Promise<Response>(() => {});
		},
	});
	const settle = async (done: () => boolean) => {
		for (let i = 0; i < 50 && !done(); i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
	};
	return { fixture, requests, settle };
}

async function withStaleSeed(record: SavedRecord, seed: { initiallyCompacting?: boolean }, check: (mounted: Awaited<ReturnType<typeof mountOnStaleSeed>>) => Promise<void>) {
	const savedObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
	Object.assign(globalThis, { ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } });
	let mounted: Awaited<ReturnType<typeof mountOnStaleSeed>> | undefined;
	try {
		mounted = await mountOnStaleSeed(record, seed);
		await check(mounted);
	} finally {
		await mounted?.fixture.close();
		if (savedObserver) Object.defineProperty(globalThis, "ResizeObserver", savedObserver); else Reflect.deleteProperty(globalThis, "ResizeObserver");
	}
}

for (const [what, record, shows] of [
	["the problem the tutor posed", { messages: posed, turnInFlight: false }, (document: Document) => document.querySelector('[data-testid="practice-dock"]')?.textContent?.includes(statement) === true],
	["the tutor still replying", { messages: [ask], turnInFlight: true }, (document: Document) => document.body.textContent?.includes("THINKING…") === true],
] as const) test(`a session restored on an empty seed shows ${what}, not an empty New session`, () => withStaleSeed(record, {}, async (mounted) => {
	const { document } = mounted.fixture;
	await mounted.settle(() => shows(document));
	assert.ok(shows(document), `the view shows ${what} from the saved record`);
	assert.doesNotMatch(document.body.textContent ?? "", /The teacher will open by probing/, "no empty New session state");
	if (record.turnInFlight) assert.ok(mounted.requests.includes("GET /api/chats/one/stream"), "the view attaches to the running turn");
}));

test("a session renamed while away shows its saved title, not the seed's", () => withStaleSeed({ messages: posed, turnInFlight: false, title: "Renamed while away" }, {}, async (mounted) => {
	const header = () => mounted.fixture.document.querySelector("[data-plugin-chrome-title]")?.textContent;
	await mounted.settle(() => header() === "Renamed while away");
	assert.equal(header(), "Renamed while away");
}));

test("a session whose compaction finished while away is not stuck compacting", () => withStaleSeed({ messages: posed, turnInFlight: false, compacting: false }, { initiallyCompacting: true }, async (mounted) => {
	const { document } = mounted.fixture;
	const compacting = () => document.body.textContent?.includes("COMPACTING CONTEXT…") === true;
	await mounted.settle(() => !compacting() && document.querySelector('[data-testid="practice-dock"]') !== null);
	assert.equal(compacting(), false, "no compaction spinner once the record says it ended");
	assert.equal(document.querySelector<HTMLButtonElement>('[data-testid="end-session"]')?.disabled, false, "End session is usable");
}));
