import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import type { GraphNode, NotesSource } from "../src/core/contracts.ts";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lh-curriculum-"));
process.env.LH_DATA_DIR = path.join(scratch, "data");

const { chatStore } = await import("../src/store/chats.ts");
const { graphStore } = await import("../src/store/graph.ts");
const { mergeFindings } = await import("../src/core/graph.ts");
const { CURRICULUM_SOURCE_ID } = await import("../src/core/session-clusters.ts");
const { proberGraphTools } = await import("../src/agent/tools/graph.ts");
const { deliverCurriculum } = await import("../src/server/curriculum.ts");
const { loadCurriculum } = await import("../plugins/ib/src/curriculum.ts");

after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const fixture = path.join(import.meta.dirname, "fixtures", "ib-content");
const graphFiles = () => ["nodes.jsonl", "sources.json"].map(file => fs.readFileSync(path.join(process.env.LH_DATA_DIR!, "graph", file), "utf8"));
function quietly<T>(run: () => T): T {
	const info = console.info;
	console.info = () => {};
	try { return run(); } finally { console.info = info; }
}
const deliver = (directory = fixture) => quietly(() => deliverCurriculum(directory, graphStore));
const read = async (tool: "list_sessions" | "list_propositions", input: object = {}) =>
	(await proberGraphTools({ chatStore, graphStore })[tool]!.execute!("tc", input)).details as string;
const provenanceOf = (id: string) => graphStore.readNodes().filter(n => n.id === id).flatMap(n => n.provenance.map(p => p.chatId));

describe("the development curriculum loader", () => {
	const ideas = loadCurriculum(fixture).ideas;

	it("puts every Idea in a fresh graph as a proposition whose only source is the curriculum, and none counts as taught", async () => {
		assert.deepEqual(deliver(), { ideas: ideas.length, added: ideas.length });
		const nodes = graphStore.readNodes();
		assert.deepEqual(nodes.map(n => [n.id, n.name, n.statement]), ideas.map(i => [i.id, i.name, i.statement]), "Idea IDs are the proposition IDs");
		assert.ok(nodes.every(n => JSON.stringify(n.provenance) === JSON.stringify([{ chatId: CURRICULUM_SOURCE_ID, messageId: "" }]) && n.aliases.length === 0));
		assert.deepEqual(graphStore.readSources().map(s => [s.id, s.filePath]), [[CURRICULUM_SOURCE_ID, "IB curriculum"]]);
		assert.equal(await read("list_sessions"), "The knowledge graph is empty — no session has contributed propositions yet.");
		assert.match(await read("list_propositions", { session: CURRICULUM_SOURCE_ID }), /^No propositions born in session "src_curriculum"/);
	});

	it("writes nothing when it runs again", () => {
		const before = graphFiles();
		assert.deepEqual(deliver(), { ideas: ideas.length, added: 0 });
		assert.deepEqual(graphFiles(), before);
	});

	it("after one teach session on an Idea, the agents' reads count it as taught, and a rerun keeps the mark", async () => {
		const lesson = chatStore.createChat("Working capital lesson");
		mergeFindings(
			lesson.id,
			{ propositions: [{ id: "p1", name: "Cash and working capital", statement: "A rise in receivables uses cash.", aliases: [] }], chains: [] },
			{ links: [{ id: "p1", linkTo: "fx-cash-direction" }] },
			{ chatStore, graphStore },
			{ foldedAt: new Date().toISOString() },
		);
		const taught = "1 proposition(s) covered in this session:\n- Fixture cash direction";
		assert.equal(await read("list_propositions", { session: lesson.id }), taught);
		const sessions = await read("list_sessions");
		assert.match(sessions, /^1 session\(s\)/);
		assert.match(sessions, new RegExp(`Working capital lesson \\(chat, 1 propositions?, .*\\) — id: ${lesson.id}`));
		assert.ok(!ideas.some(i => i.id !== "fx-cash-direction" && sessions.includes(i.name)), "the untaught Ideas stay out of the reads");

		const before = graphFiles();
		assert.deepEqual(deliver(), { ideas: ideas.length, added: 0 });
		assert.deepEqual(graphFiles(), before);
		assert.deepEqual(provenanceOf("fx-cash-direction"), [CURRICULUM_SOURCE_ID, lesson.id]);
		assert.equal(await read("list_propositions", { session: lesson.id }), taught);
	});

	it("refuses an invalid file, naming the Idea, and writes nothing", t => {
		const content = fs.mkdtempSync(path.join(scratch, "content-")); t.after(() => fs.rmSync(content, { recursive: true, force: true }));
		const curriculum = JSON.parse(fs.readFileSync(path.join(fixture, "curriculum", "curriculum.json"), "utf8"));
		curriculum.ideas.push({ ...curriculum.ideas[0], name: "Again" }, { ...curriculum.ideas[0], id: "arg_0123456789ab" }, { ...curriculum.ideas[0], id: "fx-new-idea", statement: "" });
		fs.mkdirSync(path.join(content, "curriculum"));
		fs.writeFileSync(path.join(content, "curriculum", "curriculum.json"), JSON.stringify(curriculum));
		const before = graphFiles();
		assert.throws(() => deliver(content), (error: Error) =>
			/idea fx-three-statements: duplicate id/.test(error.message)
			&& /idea #5: id must be kebab-case/.test(error.message)
			&& /idea fx-new-idea: needs a name and a statement/.test(error.message));
		assert.deepEqual(graphFiles(), before);
	});
});

describe("the content checkout", { skip: !process.env.LH_CONTENT_DIR && "set LH_CONTENT_DIR to a content checkout" }, () => {
	it("delivers exactly the Ideas the IB plugin parses, once", () => {
		const directory = process.env.LH_CONTENT_DIR!;
		const nodes: GraphNode[] = [], sources: NotesSource[] = [];
		const graph = { readNodes: () => nodes, appendNode: (n: GraphNode) => void nodes.push(n), readSources: () => sources, upsertSource: (s: NotesSource) => void sources.push(s) };
		const ids = loadCurriculum(directory).ideas.map(i => i.id);
		assert.deepEqual(quietly(() => deliverCurriculum(directory, graph)), { ideas: ids.length, added: ids.length });
		assert.deepEqual(nodes.map(n => n.id), ids);
		assert.deepEqual(quietly(() => deliverCurriculum(directory, graph)), { ideas: ids.length, added: 0 });
		assert.equal(nodes.length, ids.length);
		assert.equal(sources.length, 1);
	});
});
