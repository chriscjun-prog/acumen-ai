import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-left-open-"));
process.env.LH_DATA_DIR = TMP_DATA;

const { POST } = await import("../app/api/chats/route.ts");
const { POST: homeOpened } = await import("../app/api/home/opened/route.ts");
const { default: HomePage } = await import("../app/page.tsx");
const { subscribe } = await import("../src/core/events.ts");
type ServerEvent = Parameters<Parameters<typeof subscribe>[0]>[0];

after(() => {
	fs.rmSync(TMP_DATA, { recursive: true, force: true });
});

function heard(run: () => unknown): Promise<ServerEvent[]> {
	const events: ServerEvent[] = [];
	const off = subscribe(event => { events.push(event); });
	return Promise.resolve(run()).then(() => events, () => events).finally(off);
}

describe("what tells a plugin a session was left open", () => {
	it("Home's signal emits home-opened", async () => {
		const events = await heard(() => homeOpened());
		assert.deepEqual(events.filter(e => e.type === "home-opened"), [{ type: "home-opened" }]);
	});

	it("rendering Home on the server emits nothing, so a plain GET of / writes no round summary", async () => {
		const events = await heard(() => HomePage());
		assert.deepEqual(events.filter(e => e.type === "home-opened"), []);
	});

	it("starting a session emits chat-created with the new session's id", async () => {
		let id = "";
		const events = await heard(async () => {
			const res = await POST(new Request("http://test/api/chats", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Accounting", kind: "practice", topic: "accounting" }) }));
			id = ((await res.json()) as { id: string }).id;
		});
		assert.deepEqual(events.filter(e => e.type === "chat-created"), [{ type: "chat-created", chatId: id }]);
	});

	it("a refused start emits nothing", async () => {
		const events = await heard(() => POST(new Request("http://test/api/chats", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "x", topic: "brain-teasers" }) })));
		assert.deepEqual(events.filter(e => e.type === "chat-created"), []);
	});
});
