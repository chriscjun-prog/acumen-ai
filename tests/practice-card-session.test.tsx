import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-card-session-"));
process.env.LH_DATA_DIR = TMP_DATA;
after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

const { Chat } = await import("../components/chat.tsx");
const { mountPluginChrome } = await import("./helpers/plugin-chrome.tsx");
const { chatStore } = await import("../src/store/chats.ts");
const { moveCard, startCardSession } = await import("../src/server/practice-cards.ts");
const { newGraphContextMessage, newMessageId, practiceCardOf } = await import("../src/core/native-messages.ts");
const { preparePluginProblemType } = await import("../src/core/plugin-problems.ts");
const { SessionModel } = await import("../components/session-core.ts");
type LhMessage = import("../src/core/native-messages.ts").LhMessage;
type CardHost = import("../src/server/practice-cards.ts").CardHost;
type PracticeCardFlip = import("../src/core/practice-cards.ts").PracticeCardFlip;

const definition = preparePluginProblemType({
	id: "card", label: "Card", contractVersion: 1, tool: { toolName: "pose_card", description: "Posed only by code." },
	problemSchema: { type: "object", additionalProperties: false, required: ["card"], properties: { card: { type: "string" } } },
	submissionSchema: { type: "object", additionalProperties: false, required: ["answer", "hints"], properties: { answer: { type: "string" }, hints: { type: "integer", minimum: 0, maximum: 3 } } },
});

function cardSession() {
	let served = 0;
	const host: CardHost = {
		chatStore,
		isTurnRunning: () => false,
		resolveDeck: () => ({
			status: "available", pluginId: "ib", definition, requireActive() {},
			deck: {
				typeId: "card",
				next: () => {
					const id = `acc-${++served}`;
					return { input: { statement: `Question ${id}?`, mode: "recall", modelSolution: `Model answer ${id}.`, payload: { card: id } }, face: { tags: ["Easy", "From the bank · Accounting"], progress: { done: 0, total: 3 }, learn: { topic: "accounting", propositions: ["n_tax"], label: "Accounting · Taxes" } } };
				},
				skip() {},
				questionTopic: () => null,
				addQuestion: () => null,
				end() {},
				summary: () => null,
			},
		}),
	};
	const chat = chatStore.createChat("Accounting", "practice", "accounting" as never);
	startCardSession(host, chat.id);
	return { host, chatId: chat.id };
}

const record = (id: string) => chatStore.getChat(id)?.messages ?? [];

function answer(chatId: string, text: string, hints: number, flip: PracticeCardFlip | null) {
	const messages = record(chatId), active = practiceCardOf(messages)!;
	const added: LhMessage[] = [{
		id: newMessageId(), role: "custom", customType: "plugin-problem-submission", display: true, content: "", timestamp: Date.now(),
		details: { kind: "plugin-problem-submission", problemId: active.snapshot.problemId, pluginId: "ib", typeId: "card", contractVersion: 1, submission: { answer: text, hints }, thinking: "", submittedAt: new Date().toISOString() },
	}];
	if (flip) {
		const call = `call_${newMessageId()}`;
		added.push(
			{ id: newMessageId(), role: "assistant", content: [{ type: "toolCall", id: call, name: "grade_card", arguments: {} }], api: "faux", provider: "test", model: "m",
				usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "toolUse", timestamp: Date.now() } as LhMessage,
			{ id: newMessageId(), role: "toolResult", toolCallId: call, toolName: "grade_card", content: [{ type: "text", text: "graded" }], details: { cardFlip: flip }, isError: false, timestamp: Date.now() } as LhMessage,
		);
	}
	chatStore.saveMessages(chatId, [...messages, ...added]);
}

async function mountCards({ build, holdReads = false, pageRead = false }: { build?: (chatId: string) => void; holdReads?: boolean; pageRead?: boolean } = {}) {
	const { host, chatId } = cardSession();
	build?.(chatId);
	const reads: string[] = [], pushed: string[] = [], chatPosts: Array<{ input?: { type?: string; text?: string; submission?: { hints?: number } } }> = [];
	let hold = holdReads;
	let reply: () => Response | Promise<Response> = () => Response.json({ accepted: true });
	const availability = () => {
		const card = practiceCardOf(record(chatId));
		return card ? { problemId: card.snapshot.problemId, status: "available" as const } : undefined;
	};
	const fixture = await mountPluginChrome({ activate() {} }, <Chat key={chatId} chatId={chatId} title="Accounting" kind="practice" initialMessages={record(chatId)} initialPluginProblemAvailability={pageRead ? availability() : undefined} />, {
		pathname: `/chat/${chatId}`,
		push: href => { pushed.push(href); },
		prepareDom(dom) {
			const prototype = dom.window.HTMLElement.prototype;
			const saved = [[dom.window, "location"], [dom.window, "localStorage"], [dom.window, "getSelection"], [prototype, "getAnimations"], [prototype, "offsetWidth"]].map(([object, key]) => ({ object: object as object, key: key as string, descriptor: Object.getOwnPropertyDescriptor(object, key as string) }));
			const values = new Map<string, string>();
			Object.defineProperty(dom.window, "location", { configurable: true, value: new URL(`http://fixture/chat/${chatId}`) });
			Object.defineProperty(dom.window, "localStorage", { configurable: true, value: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } });
			Object.defineProperty(dom.window, "getSelection", { configurable: true, value: () => ({ rangeCount: 0, anchorNode: null, focusNode: null }) });
			Object.defineProperty(prototype, "getAnimations", { configurable: true, value: () => [] });
			Object.defineProperty(prototype, "offsetWidth", { configurable: true, get() { return this.clientWidth; } });
			return () => { for (const { object, key, descriptor } of saved) { if (descriptor) Object.defineProperty(object, key, descriptor); else Reflect.deleteProperty(object, key); } };
		},
		fetch: async (input, init) => {
			const url = String(input), method = init?.method ?? "GET";
			if (url === "/api/models") return Response.json({ providers: [], models: [], slots: {} });
			if (url === "/api/settings") return Response.json({});
			if (url === `/api/chats/${chatId}` && method === "GET") {
				reads.push(url);
				if (hold) return new Promise<Response>(() => {});
				return Response.json({ id: chatId, kind: "practice", messages: record(chatId), turnInFlight: false, pluginProblemAvailability: availability() });
			}
			if (url === `/api/chats/${chatId}/card`) {
				const { move, problemId } = JSON.parse(String(init!.body)) as { move: "next" | "skip"; problemId: string };
				return Response.json({ messages: moveCard(host, chatId, move, problemId).messages, pluginProblemAvailability: availability() });
			}
			if (url === "/api/chat") { chatPosts.push(JSON.parse(String(init!.body))); return reply(); }
			if (url.endsWith("/stream")) return new Response("data: [DONE]\n\n");
			if (url.endsWith("/side-chats")) return Response.json({ threads: [] });
			if (url.startsWith("/api/jobs")) return Response.json({ jobs: [], turnInFlight: false });
			return new Promise<Response>(() => {});
		},
	});
	const q = <T extends HTMLElement = HTMLElement>(testid: string) => fixture.document.querySelector<T>(`[data-testid="${testid}"]`);
	const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
	const wait = async (done: () => boolean) => { for (let i = 0; i < 50 && !done(); i++) await settle(); };
	const shown = () => q("practice-card")?.dataset.card;
	const enabled = (testid: string) => !!q<HTMLButtonElement>(testid) && !q<HTMLButtonElement>(testid)!.disabled;
	const type = async (text: string, testid = "card-answer") => {
		const field = q<HTMLTextAreaElement>(testid)!;
		await act(async () => {
			field.dispatchEvent(new window.Event("focusin", { bubbles: true }));
			Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, text);
			field.dispatchEvent(new window.Event("input", { bubbles: true }));
			field.dispatchEvent(new window.Event("keyup", { bubbles: true }));
		});
	};
	const key = (name: string) => act(async () => { window.dispatchEvent(Object.assign(new window.Event("keydown", { bubbles: true, cancelable: true }), { key: name })); });
	return {
		fixture, q, settle, wait, shown, enabled, type, key, reads, chatPosts, pushed, chatId,
		holdReads(value: boolean) { hold = value; },
		replyWith(next: () => Response | Promise<Response>) { reply = next; },
	};
}

const retry: PracticeCardFlip = { state: "retry", line: "The tax saving is missing.", hints: ["Look at tax.", "Tax is 25%.", "Example: $8 saves $2."] };

describe("a card session on screen", () => {
	it("shows the next card ready to answer at once after Skip, with no second read of the record", async () => {
		const s = await mountCards();
		try {
			await s.wait(() => s.enabled("card-skip"));
			const first = s.shown();
			s.holdReads(true);
			const readsBefore = s.reads.length;
			await s.fixture.click(s.q("card-skip")!);
			await s.wait(() => s.shown() !== first);
			await s.settle();
			assert.notEqual(s.shown(), first, "Skip shows the next card");
			assert.equal(s.reads.length, readsBefore, "the move's response is the saved record, so nothing reads it again");
			assert.ok(s.enabled("card-skip") && s.enabled("done-for-now"), "Skip and Done for now work on the new card at once");
		} finally {
			await s.fixture.close();
		}
	});

	it("opens on a card ready to answer when the page read its availability, while a record read hangs", async () => {
		const s = await mountCards({ holdReads: true, pageRead: true });
		try {
			await s.settle();
			assert.ok(s.enabled("card-skip") && s.enabled("done-for-now"), "Skip and Done for now work at once");
			assert.ok(!s.q("practice-card")!.textContent!.includes("unavailable"), "the card never claims the plugin is off");
		} finally {
			await s.fixture.close();
		}
	});

	it("opens no abort dialog when Escape is pressed while the record is read", async () => {
		const s = await mountCards({ holdReads: true });
		try {
			await s.settle();
			await act(async () => { window.dispatchEvent(new window.CustomEvent("lh:kbd-abort-turn")); });
			await s.settle();
			assert.ok(!s.fixture.document.body.textContent!.includes("Abort this turn?"), "no turn is running, so there is nothing to abort");
			assert.equal(s.q("practice-card")?.dataset.phase, "front", "the card stays on its front");
		} finally {
			await s.fixture.close();
		}
	});

	it("moves keyboard focus through Type, Speak, Skip and Done for now, and Enter opens the answer box", async () => {
		const s = await mountCards();
		try {
			await s.wait(() => s.enabled("card-skip"));
			const order: (string | undefined)[] = [];
			for (let i = 0; i < 5; i++) {
				await act(async () => { window.dispatchEvent(new window.CustomEvent("lh:kbd-cycle-fields")); });
				order.push((s.fixture.document.activeElement as HTMLElement | null)?.dataset?.testid);
			}
			assert.deepEqual(order, ["card-type", "card-speak", "card-skip", "done-for-now", "card-type"]);
			await act(async () => { (s.fixture.document.activeElement as HTMLElement).blur?.(); });
			await s.key("Enter");
			assert.ok(s.q("card-answer"), "Enter on the card's front opens the answer box");
			assert.equal((s.fixture.document.activeElement as HTMLElement | null)?.dataset?.testid, "card-answer", "with focus in it");
		} finally {
			await s.fixture.close();
		}
	});

	it("keeps the hints the learner opened when the tutor did not grade the retry, and sends their count", async () => {
		const s = await mountCards({ build: chatId => { answer(chatId, "-10", 0, retry); answer(chatId, "-12", 1, null); } });
		try {
			await s.wait(() => s.enabled("card-skip"));
			assert.equal(s.q("practice-card")?.dataset.phase, "grading");
			assert.equal(s.fixture.document.querySelectorAll('[data-testid="card-hint"]').length, 1, "the first hint is still on the card");
			await s.fixture.click(s.q("card-another-hint")!);
			await s.fixture.click(s.q("card-another-hint")!);
			assert.equal(s.fixture.document.querySelectorAll('[data-testid="card-hint"]').length, 3);
			await s.fixture.click(s.q("card-type")!);
			await s.type("-7.5");
			await s.fixture.click(s.q("card-submit")!);
			await s.wait(() => s.chatPosts.length > 0);
			assert.equal(s.chatPosts[0]?.input?.submission?.hints, 3, "the answer carries the three hints opened");
		} finally {
			await s.fixture.close();
		}
	});

	it("sends a chat message on a flipped card as an ordinary message, shows the reply, and keeps the card where it was", async () => {
		const s = await mountCards({ build: chatId => answer(chatId, "-10", 0, retry) });
		try {
			await s.wait(() => s.enabled("card-skip"));
			const card = s.shown();
			s.replyWith(() => {
				chatStore.saveMessages(s.chatId, [...record(s.chatId),
					{ id: newMessageId(), role: "user", content: "Why does tax fall?", timestamp: Date.now() },
					{ id: newMessageId(), role: "assistant", content: [{ type: "text", text: "Depreciation is deductible." }], api: "faux", provider: "test", model: "m",
						usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: Date.now() } as LhMessage]);
				return Response.json({ accepted: true });
			});
			await s.type("Why does tax fall?", "card-chat-input");
			await s.wait(() => s.enabled("card-chat-send"));
			await s.fixture.click(s.q("card-chat-send")!);
			await s.wait(() => s.fixture.document.querySelectorAll('[data-testid="card-chat-line"]').length === 2);
			assert.deepEqual(s.chatPosts.map(post => post.input), [{ type: "text", text: "Why does tax fall?" }], "the message is a text input, not an answer");
			const lines = [...s.fixture.document.querySelectorAll<HTMLElement>('[data-testid="card-chat-line"]')].map(line => [line.dataset.from, line.textContent]);
			assert.deepEqual(lines, [["learner", "Why does tax fall?"], ["tutor", "Depreciation is deductible."]]);
			assert.equal(s.shown(), card, "the same card");
			assert.equal(s.q("practice-card")?.dataset.phase, "retry", "still on its retry");
			assert.equal(s.q<HTMLTextAreaElement>("card-chat-input")?.value, "", "the box clears once the message is accepted");
		} finally {
			await s.fixture.close();
		}
	});

	it("keeps a follow-up typed while the chat message waits for its acknowledgment", async () => {
		const s = await mountCards({ build: chatId => answer(chatId, "-10", 0, retry) });
		try {
			await s.wait(() => s.enabled("card-skip"));
			let acknowledge = () => {};
			s.replyWith(() => new Promise<Response>(resolve => { acknowledge = () => resolve(Response.json({ accepted: true })); }));
			await s.type("Why does tax fall?", "card-chat-input");
			await s.wait(() => s.enabled("card-chat-send"));
			await s.fixture.click(s.q("card-chat-send")!);
			await s.wait(() => s.chatPosts.length === 1);
			await s.type("And what about the deferred tax?", "card-chat-input");
			await act(async () => { acknowledge(); });
			await s.settle();
			assert.equal(s.q<HTMLTextAreaElement>("card-chat-input")?.value, "And what about the deferred tax?", "the acknowledgment clears only what was sent");
		} finally {
			await s.fixture.close();
		}
	});

	it("shows a reply that failed on the card, and Try again retries without sending the message twice", async () => {
		const failed = { id: newMessageId(), role: "assistant", content: [], api: "faux", provider: "test", model: "m", errorMessage: "The provider is overloaded.",
			usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "error", timestamp: Date.now() } as LhMessage;
		const s = await mountCards({ build: chatId => {
			answer(chatId, "-10", 0, retry);
			chatStore.saveMessages(chatId, [...record(chatId), { id: newMessageId(), role: "user", content: "Why does tax fall?", timestamp: Date.now() }, failed]);
		} });
		try {
			await s.wait(() => s.enabled("card-chat-retry"));
			assert.ok(s.q("card-chat")!.textContent!.includes("The tutor did not reply. The provider is overloaded."));
			await s.fixture.click(s.q("card-chat-retry")!);
			await s.wait(() => s.chatPosts.length > 0);
			assert.deepEqual(s.chatPosts.map(post => post.input), [{ type: "retry" }]);
		} finally {
			await s.fixture.close();
		}
	});

	it("Learn this on a flipped card opens the Learn draft for this session's card", async () => {
		const s = await mountCards({ build: chatId => answer(chatId, "-10", 0, retry) });
		try {
			await s.wait(() => !!s.q("card-learn-this"));
			await s.fixture.click(s.q("card-learn-this")!);
			assert.deepEqual(s.pushed, [`/chat/new?cardSession=${s.chatId}`]);
		} finally {
			await s.fixture.close();
		}
	});

	it("shows why the server refused an answer", async () => {
		const s = await mountCards();
		try {
			await s.wait(() => s.enabled("card-skip"));
			s.replyWith(() => Response.json({ error: "This card is already graded. Press Next for the next card." }, { status: 400 }));
			await s.fixture.click(s.q("card-type")!);
			await s.type("-7.5");
			await s.fixture.click(s.q("card-submit")!);
			await s.wait(() => s.q("practice-card")!.textContent!.includes("already graded"));
			assert.ok(s.q("practice-card")!.textContent!.includes("This card is already graded. Press Next for the next card."));
			assert.ok(!s.q("practice-card")!.textContent!.includes('{"error"'), "the reason reads as a sentence");
		} finally {
			await s.fixture.close();
		}
	});
});

describe("a card move in the session model", () => {
	const statement = (model: InstanceType<typeof SessionModel>) => practiceCardOf(model.getState().nativeMessages)?.snapshot.input.statement;
	const onScreen = (chatId: string) => practiceCardOf(record(chatId))!.snapshot.problemId;
	const saved = (chatId: string) => Response.json({ id: chatId, kind: "practice", messages: record(chatId), turnInFlight: false });

	it("keeps a newer record read while its move was in flight", async () => {
		const { host, chatId } = cardSession();
		const first = onScreen(chatId);
		let answerMove: (response: Response) => void = () => {};
		const model = new SessionModel({ chatId, initialMessages: record(chatId), fetch: async input => String(input).endsWith("/card")
			? new Promise<Response>(resolve => { answerMove = resolve; })
			: saved(chatId) });
		const moved = moveCard(host, chatId, "skip", first).messages;
		const pending = model.moveCard("skip", first);
		moveCard(host, chatId, "skip", onScreen(chatId));
		await model.readRecord();
		assert.equal(statement(model), "Question acc-3?", "another tab's later skip is read");
		answerMove(Response.json({ messages: moved }));
		assert.equal(await pending, null);
		assert.equal(statement(model), "Question acc-3?", "the late answer to this move does not bring back the card it left");
	});

	it("reads the saved record after the server refuses a move", async () => {
		const { host, chatId } = cardSession();
		const stale = onScreen(chatId);
		const model = new SessionModel({ chatId, initialMessages: record(chatId), fetch: async input => String(input).endsWith("/card")
			? Response.json({ error: "This card has already moved on. Sync the saved session." }, { status: 409 })
			: saved(chatId) });
		moveCard(host, chatId, "skip", stale);
		assert.equal(await model.moveCard("skip", stale), null, "nothing is left to report once the saved card shows");
		assert.equal(statement(model), "Question acc-2?", "the card the other tab moved to shows");
	});
});

describe("a Learn session's way back to its card", () => {
	const pick = { id: "n_tax", name: "Tax shield", statement: "Depreciation lowers taxes." };
	async function mountLearn(messages: LhMessage[]) {
		const pushed: string[] = [];
		const fixture = await mountPluginChrome({ activate() {} }, <Chat key="learn" chatId="learn" title="Accounting · Taxes" kind="teach" initialMessages={messages} />, {
			pathname: "/chat/learn",
			push: href => { pushed.push(href); },
			prepareDom(dom) {
				const prototype = dom.window.HTMLElement.prototype;
				const saved = [[dom.window, "location"], [dom.window, "localStorage"], [prototype, "getAnimations"], [prototype, "offsetWidth"], [globalThis, "ResizeObserver"]].map(([object, key]) => ({ object: object as object, key: key as string, descriptor: Object.getOwnPropertyDescriptor(object, key as string) }));
				const values = new Map<string, string>();
				Object.defineProperty(dom.window, "location", { configurable: true, value: new URL("http://fixture/chat/learn") });
				Object.defineProperty(dom.window, "localStorage", { configurable: true, value: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } });
				Object.defineProperty(prototype, "getAnimations", { configurable: true, value: () => [] });
				Object.defineProperty(prototype, "offsetWidth", { configurable: true, get() { return this.clientWidth; } });
				Object.defineProperty(globalThis, "ResizeObserver", { configurable: true, value: class { observe() {} unobserve() {} disconnect() {} } });
				return () => { for (const { object, key, descriptor } of saved) { if (descriptor) Object.defineProperty(object, key, descriptor); else Reflect.deleteProperty(object, key); } };
			},
			fetch: async input => {
				const url = String(input);
				if (url === "/api/models") return Response.json({ providers: [], models: [], slots: {} });
				if (url === "/api/settings") return Response.json({});
				if (url === "/api/chats/learn") return Response.json({ id: "learn", messages, turnInFlight: false });
				if (url.endsWith("/side-chats")) return Response.json({ threads: [] });
				if (url.startsWith("/api/jobs")) return Response.json({ jobs: [], turnInFlight: false });
				return new Promise<Response>(() => {});
			},
		});
		return { fixture, pushed, link: () => fixture.document.querySelector<HTMLElement>('[data-testid="back-to-card"]') };
	}

	it("shows Back to your card in a session Learn this opened, and it reopens that Practice session", async () => {
		const s = await mountLearn([newGraphContextMessage([pick], [], undefined, { session: "chat_practice", label: "Accounting · Taxes" })]);
		try {
			assert.equal(s.link()?.textContent, "Back to your card");
			assert.ok(s.fixture.document.querySelector('[data-testid="graph-context-card"]')?.textContent?.includes("Accounting · Taxes"));
			assert.ok(!s.fixture.document.body.textContent!.includes("Tax shield"), "the student never sees the attached Idea");
			await s.fixture.click(s.link()!);
			assert.deepEqual(s.pushed, ["/chat/chat_practice"]);
		} finally {
			await s.fixture.close();
		}
	});

	it("shows no Back to your card in a session that attached propositions some other way", async () => {
		const s = await mountLearn([newGraphContextMessage([pick], [])]);
		try {
			assert.ok(s.fixture.document.querySelector('[data-testid="graph-context-card"]'), "the session has its graph context");
			assert.equal(s.link(), null);
		} finally {
			await s.fixture.close();
		}
	});
});
