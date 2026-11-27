import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";
import { loadBank } from "../plugins/ib/src/bank.ts";
import { loadCurriculum, parseCurriculum, CURRICULUM_FILE } from "../plugins/ib/src/curriculum.ts";
import { TOPICS } from "../plugins/ib/src/topics.ts";

const fixture = path.join(import.meta.dirname, "fixtures", "ib-content");
const raw = () => JSON.parse(fs.readFileSync(path.join(fixture, CURRICULUM_FILE), "utf8"));

test("the curriculum parses into Subtopics in teaching order and Ideas with their Subtopic and prerequisites", () => {
	const curriculum = loadCurriculum(fixture);
	assert.equal(curriculum.version, 1);
	assert.deepEqual(curriculum.subtopics.map(s => [s.id, s.topic, s.label]), [
		["accounting.fixture-statements", "accounting", "Fixture statements"],
		["accounting.fixture-working-capital", "accounting", "Fixture working capital"],
		["dcf.fixture-free-cash-flow", "dcf", "Fixture free cash flow"],
	]);
	assert.deepEqual(curriculum.ideas.map(i => [i.id, i.subtopic, i.prereqs]), [
		["fx-three-statements", "accounting.fixture-statements", []],
		["fx-cash-direction", "accounting.fixture-working-capital", ["fx-three-statements"]],
		["fx-unlevered-fcf", "dcf.fixture-free-cash-flow", ["fx-cash-direction"]],
	]);
	assert.equal(curriculum.ideas[1]!.name, "Fixture cash direction");
	assert.equal(curriculum.isIdeaId("fx-cash-direction"), true);
	for (const value of ["fx-no-such-idea", "accounting.fixture-statements", "", 1, null]) assert.equal(curriculum.isIdeaId(value), false);
});

test("an unknown Topic, Subtopic or prerequisite Idea is refused, naming its ID", () => {
	const bad = raw();
	bad.subtopics[0].topic = "brain-teasers";
	bad.ideas[1].subtopic = "accounting.no-such-subtopic";
	bad.ideas[2].prereqs.push("fx-no-such-idea");
	assert.throws(() => parseCurriculum(bad), (error: Error) => {
		assert.match(error.message, /subtopic accounting\.fixture-statements: unknown Topic brain-teasers/);
		assert.match(error.message, /idea fx-cash-direction: unknown Subtopic accounting\.no-such-subtopic/);
		assert.match(error.message, /idea fx-unlevered-fcf: unknown prerequisite Idea fx-no-such-idea/);
		return true;
	});
});

test("a duplicate ID, a malformed ID or an unknown field is refused", () => {
	const duplicate = raw();
	duplicate.ideas.push({ ...duplicate.ideas[0] });
	duplicate.subtopics.push({ ...duplicate.subtopics[0] });
	assert.throws(() => parseCurriculum(duplicate), (error: Error) =>
		/idea fx-three-statements: duplicate id/.test(error.message) && /subtopic accounting\.fixture-statements: duplicate id/.test(error.message));
	for (const [edit, message] of [
		[(c: ReturnType<typeof raw>) => { c.ideas[0].id = "fx_three_statements"; }, /ideas\.0\.id: must be kebab-case/],
		[(c: ReturnType<typeof raw>) => { c.ideas[0].id = "x".repeat(41); }, /ideas\.0\.id/],
		[(c: ReturnType<typeof raw>) => { c.subtopics[0].id = "fixture-statements"; }, /subtopics\.0\.id: must be <topic>\.<slug>/],
		[(c: ReturnType<typeof raw>) => { c.ideas[0].level = "easy"; }, /ideas\.0: Unrecognized key/],
		[(c: ReturnType<typeof raw>) => { c.ideas[0].statement = " "; }, /ideas\.0\.statement: must not be blank/],
		[(c: ReturnType<typeof raw>) => { c.version = 0; }, /version/],
	] as const) {
		const bad = raw();
		edit(bad);
		assert.throws(() => parseCurriculum(bad), message);
	}
});

test("the content checkout: every Subtopic, Idea and bank item parses, and every bank tag names a curriculum Idea", { skip: !process.env.LH_CONTENT_DIR && "set LH_CONTENT_DIR to a content checkout" }, () => {
	const directory = process.env.LH_CONTENT_DIR!;
	const curriculum = loadCurriculum(directory);
	const bank = loadBank(directory, curriculum);
	assert.deepEqual(bank.rejects, []);
	for (const topic of TOPICS.topics) {
		assert.ok(curriculum.subtopics.some(s => s.topic === topic.id), `${topic.id} has Subtopics`);
		assert.ok(bank.items.some(item => item.topic === topic.id), `${topic.id} has bank items`);
	}
	for (const subtopic of curriculum.subtopics) assert.ok(curriculum.ideas.some(i => i.subtopic === subtopic.id), `${subtopic.id} has Ideas`);
	assert.ok(bank.items.every(item => item.ideas.length > 0 && item.ideas.every(curriculum.isIdeaId)));
});
