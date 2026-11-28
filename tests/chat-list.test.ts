import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-chat-list-"));
process.env.LH_DATA_DIR = TMP_DATA;
after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

const { chatStore } = await import("../src/store/chats.ts");
const titles = () => chatStore.listChats().map(chat => chat.title).toSorted();

it("lists each session as its file now reads: after a write, a delete, an edit outside the store, and a bad file", () => {
	const a = chatStore.createChat("First", "practice"), b = chatStore.createChat("Second");
	assert.deepEqual(titles(), ["First", "Second"]);
	chatStore.renameChat(a.id, "First, renamed");
	assert.deepEqual(titles(), ["First, renamed", "Second"]);
	const file = path.join(TMP_DATA, "chats", `${b.id}.json`);
	fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), title: "Second, edited by hand" }));
	assert.deepEqual(titles(), ["First, renamed", "Second, edited by hand"]);
	fs.writeFileSync(file, "{ not json");
	assert.deepEqual(titles(), ["First, renamed"]);
	chatStore.deleteChat(a.id);
	assert.deepEqual(titles(), []);
});

it("one chat file that can't be read hides no other session", () => {
	const kept = chatStore.createChat("Still listed");
	const loop = path.join(TMP_DATA, "chats", "chat_loop.json");
	fs.symlinkSync(loop, loop);
	try { assert.ok(chatStore.listChats().some(c => c.id === kept.id)); }
	finally { fs.unlinkSync(loop); }
});

it("a chat file that could not be read lists again once it can, with nothing else about the file changed", () => {
	const chat = chatStore.createChat("Readable again");
	const file = path.join(TMP_DATA, "chats", `${chat.id}.json`);
	fs.chmodSync(file, 0o000);
	try { chatStore.listChats(); }
	finally { fs.chmodSync(file, 0o644); }
	assert.ok(chatStore.listChats().some(c => c.id === chat.id));
});

it("hands out copies, so a caller's change never reaches the next list", () => {
	const chat = chatStore.createChat("Kept");
	const listed = chatStore.listChats().find(c => c.id === chat.id)!;
	listed.title = "Changed by a caller";
	assert.equal(chatStore.listChats().find(c => c.id === chat.id)?.title, "Kept");
});
