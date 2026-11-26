import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, it } from "node:test";
import { addDays, readRecaps, writeRecap, type IsoDate, type RecapIdea } from "../plugins/ib/src/practice-record.ts";
import { progressLines } from "../plugins/ib/src/progress-line.ts";
import { TOPICS, type TopicId } from "../plugins/ib/src/topics.ts";

const DAY = "2026-11-26" as IsoDate;
const CARDS = TOPICS.topics.map(t => t.id);
const scratchDirs: string[] = [];
after(() => { for (const dir of scratchDirs) fs.rmSync(dir, { recursive: true, force: true }); });
const idea = (text: string, misses: RecapIdea["misses"] = [], topic = "accounting"): RecapIdea =>
	({ idea: { kind: "label", text }, name: text, topic: topic as TopicId, misses });

/** A record written by the Recap tool's own writer, one session per item. */
function record(...sessions: Array<[days: number, ideas: RecapIdea[]]>) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ib-progress-line-"));
	scratchDirs.push(dir);
	sessions.forEach(([days, ideas], i) => writeRecap(dir, `chat-${i}`, ideas, addDays(DAY, days)));
	return readRecaps(dir);
}
const linesOn = (recaps: ReturnType<typeof record>, days: number) => progressLines(recaps, CARDS, addDays(DAY, days));

// The recap feature's session: solid and careless come back in 3 days, the two misses in 1.
const ONE_SESSION: Array<[number, RecapIdea[]]> = [[0, [idea("D&A flows to cash"), idea("Tax shield on D&A", ["structural"]), idea("Sign of the change in cash", ["careless"]), idea("Arithmetic on the tax rate", ["execution"])]]];

it("a Topic never practiced shows Not practiced yet, and an ID that is not a Topic gets no line", () => {
	assert.deepEqual(progressLines([], [...CARDS, "free-for-all"], DAY), Object.fromEntries(CARDS.map(id => [id, "Not practiced yet"])));
});

it("after one Recap, its Topic shows nothing to revisit until a return date arrives", () => {
	const lines = linesOn(record(...ONE_SESSION), 0);
	assert.equal(lines.accounting, "Nothing to revisit · last practiced today");
	assert.equal(lines.dcf, "Not practiced yet");
});

it("counts every Idea whose return date has arrived, singular for one", () => {
	const recaps = record(...ONE_SESSION);
	assert.equal(linesOn(recaps, 1).accounting, "2 Ideas to revisit · last practiced yesterday");
	assert.equal(linesOn(recaps, 3).accounting, "4 Ideas to revisit · last practiced 3 days ago");
	assert.equal(linesOn(record([0, [idea("Only miss", ["execution"])]]), 5).accounting, "1 Idea to revisit · last practiced 5 days ago");
});

it("a retired Idea never counts, and a miss counts only once its return date arrives", () => {
	const recaps = record(
		[0, [idea("Retired", []), idea("Missed later", [])]],
		[3, [idea("Retired", []), idea("Missed later", ["execution"])]],
	);
	assert.equal(linesOn(recaps, 3).accounting, "Nothing to revisit · last practiced today");
	assert.equal(linesOn(recaps, 4).accounting, "1 Idea to revisit · last practiced yesterday");
	assert.equal(linesOn(recaps, 60).accounting, "1 Idea to revisit · last practiced 57 days ago");
});

it("an Idea practiced again counts by its latest entry, under that entry's Topic", () => {
	const recaps = record(
		[0, [idea("Moves Topic", ["execution"], "accounting"), idea("DCF idea", [], "dcf")]],
		[1, [idea("Moves Topic", [], "lbo")]],
	);
	const lines = linesOn(recaps, 2);
	assert.equal(lines.accounting, "Nothing to revisit · last practiced 2 days ago");
	assert.equal(lines.lbo, "Nothing to revisit · last practiced yesterday");
	assert.equal(linesOn(recaps, 4).lbo, "1 Idea to revisit · last practiced 3 days ago");
	assert.equal(linesOn(recaps, 4).dcf, "1 Idea to revisit · last practiced 4 days ago");
});
