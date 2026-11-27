import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { RECORD_FILE, addDays, nextReturn, readRecaps, routeMisses, writeLeftOpenRecap, writeRecap, type IsoDate, type PracticeOutcome, type RecapIdea } from "../plugins/ib/src/practice-record.ts";
import { recapParameters, recapTool, type RecapHost } from "../plugins/ib/src/recap.ts";
import type { TopicId } from "../plugins/ib/src/topics.ts";
import { renderRecap } from "../plugins/ib/src/main.ts";
import { validatePluginSchema } from "../src/core/plugin-validation.ts";
import { parseHTML } from "linkedom";

const DAY = "2026-11-26" as IsoDate;
const accounting = "accounting" as TopicId;
const scratchDirs: string[] = [];
const scratch = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ib-recap-")); scratchDirs.push(dir); return dir; };
after(() => { for (const dir of scratchDirs) fs.rmSync(dir, { recursive: true, force: true }); });
const label = (text: string, misses: RecapIdea["misses"] = []): RecapIdea => ({ idea: { kind: "label", text }, name: text, topic: accounting, misses });

describe("the return schedule", () => {
	const cases: Array<[PracticeOutcome[], PracticeOutcome, number | null]> = [
		[[], "missed", 1],
		[[], "solid", 3],
		[[], "careless", 3],
		[["missed"], "solid", 3],
		[["missed"], "careless", 3],
		[["missed", "careless"], "careless", 7],
		[["missed", "careless", "careless"], "careless", 21],
		[["missed", "careless", "careless", "careless"], "careless", 21],
		[["missed", "careless", "solid"], "careless", 21],
		[["solid", "careless", "solid"], "missed", 1],
		[["missed", "solid"], "missed", 1],
		[["missed", "solid"], "solid", null],
		[["solid"], "solid", null],
		[["solid", "solid"], "solid", null],
		[["solid", "careless"], "solid", 21],
	];
	for (const [history, outcome, days] of cases) {
		it(`${history.join(", ") || "first time"}, then ${outcome}: ${days === null ? "retired" : `back in ${days} days`}`, () => {
			assert.equal(nextReturn(history, outcome, DAY), days === null ? null : addDays(DAY, days));
		});
	}

	it("counts calendar days across month ends", () => {
		assert.equal(addDays("2026-11-30" as IsoDate, 1), "2026-12-01");
		assert.equal(addDays("2026-12-25" as IsoDate, 21), "2027-01-15");
	});
});

describe("miss routing", () => {
	const cases: Array<[RecapIdea["misses"], PracticeOutcome, boolean]> = [
		[[], "solid", false],
		[["structural"], "missed", true],
		[["discrimination"], "missed", true],
		[["cue", "cue"], "missed", true],
		[["cue"], "missed", false],
		[["execution"], "missed", false],
		[["execution", "execution"], "missed", false],
		[["careless"], "careless", false],
		[["careless", "careless"], "missed", false],
		[["careless", "execution"], "missed", false],
		[["careless", "structural"], "missed", true],
	];
	for (const [misses, outcome, learnNext] of cases) {
		it(`${misses.join(" + ") || "no miss"} is ${outcome}${learnNext ? ", Learn next" : ""}`, () => {
			assert.deepEqual(routeMisses(misses), { outcome, learnNext });
		});
	}
});

describe("the Practice Record", () => {
	it("holds one entry per Idea with its outcome and next return", () => {
		const dir = scratch();
		const { recap, written } = writeRecap(dir, "chat_a", [label("Tax shield", ["structural"]), label("D&A on the cash flow statement"), label("Sign of the change", ["careless"]), label("Arithmetic", ["execution"])], DAY);
		assert.equal(written, true);
		assert.deepEqual(recap.entries.map(e => [e.name, e.outcome, e.nextReturn, e.learnNext ?? false]), [
			["Tax shield", "missed", "2026-11-27", true],
			["D&A on the cash flow statement", "solid", "2026-11-29", false],
			["Sign of the change", "careless", "2026-11-29", false],
			["Arithmetic", "missed", "2026-11-27", false],
		]);
		assert.deepEqual(readRecaps(dir), [recap]);
	});

	it("writes a session's Recap once: a second end keeps the first and writes nothing", () => {
		const dir = scratch();
		const first = writeRecap(dir, "chat_a", [label("Tax shield", ["cue"])], DAY);
		const bytes = fs.readFileSync(path.join(dir, RECORD_FILE), "utf8");
		const again = writeRecap(dir, "chat_a", [label("Tax shield"), label("Something else")], addDays(DAY, 2));
		assert.equal(again.written, false);
		assert.deepEqual(again.recap, first.recap);
		assert.equal(fs.readFileSync(path.join(dir, RECORD_FILE), "utf8"), bytes);
		assert.equal(readRecaps(dir).length, 1);
	});

	it("writes a left-open summary once per reply it covers, and never over End session's Recap", () => {
		const dir = scratch();
		const file = path.join(dir, RECORD_FILE);
		assert.equal(writeLeftOpenRecap(dir, "chat_a", [label("Tax shield", ["cue"])], DAY, "m1").written, true);
		const once = fs.readFileSync(file, "utf8");
		assert.equal(writeLeftOpenRecap(dir, "chat_a", [label("Goodwill")], DAY, "m1").written, false);
		assert.equal(fs.readFileSync(file, "utf8"), once);
		assert.equal(writeLeftOpenRecap(dir, "chat_a", [label("Goodwill")], DAY, "m2").written, true);
		assert.equal(writeRecap(dir, "chat_a", [label("Working capital")], DAY).written, true);
		assert.equal(writeLeftOpenRecap(dir, "chat_a", [label("Arithmetic")], DAY, "m3").written, false);
		assert.deepEqual(readRecaps(dir).map(r => [r.session, r.entries.map(e => e.name)]), [["chat_a", ["Working capital"]]]);
	});

	it("schedules from the Idea's earlier sessions, so solid twice in a row retires it", () => {
		const dir = scratch();
		writeRecap(dir, "chat_1", [label("Tax shield", ["execution"])], DAY);
		const second = writeRecap(dir, "chat_2", [label("tax  SHIELD")], addDays(DAY, 1)).recap.entries[0]!;
		assert.equal(second.nextReturn, addDays(DAY, 4));
		const third = writeRecap(dir, "chat_3", [label("Tax shield")], addDays(DAY, 4)).recap.entries[0]!;
		assert.equal(third.nextReturn, null);
	});
});

describe("the Recap tool", () => {
	const graph = { propositions: [{ id: "n_tax", name: "D&A tax shield" }] };
	const host = (session: { topic?: string } | null = { topic: "accounting" }) => {
		const ended: string[] = [];
		const value = {
			dataDirectory: scratch(),
			endSession: (id: string) => { ended.push(id); },
			learning: { getSession: () => session, graph: () => graph },
			now: () => new Date(2026, 10, 26, 21, 30),
		} as unknown as RecapHost;
		return { host: value, ended };
	};
	const run = (h: RecapHost, input: unknown) => recapTool(h, { chatId: "chat_a", agent: "practice" }).execute("call_1", input);

	it("has a schema the plugin host accepts", () => {
		validatePluginSchema(recapParameters);
	});

	it("writes the record, names propositions from the graph, and ends the session", async () => {
		const { host: h, ended } = host();
		const result = await run(h, { ideas: [{ proposition: "n_tax", misses: [] }, { label: "Working capital", misses: ["discrimination"] }] });
		assert.equal(result.isError, undefined);
		assert.ok("recap" in result.details);
		const recap = result.details.recap;
		assert.deepEqual(recap.entries.map(e => [e.name, e.topic, e.at]), [["D&A tax shield", "accounting", "2026-11-26"], ["Working capital", "accounting", "2026-11-26"]]);
		assert.deepEqual(ended, ["chat_a"]);
		assert.equal(readRecaps(h.dataDirectory).length, 1);
	});

	it("ending twice writes the record once", async () => {
		const { host: h, ended } = host();
		await run(h, { ideas: [{ label: "Working capital", misses: ["cue"] }] });
		const again = await run(h, { ideas: [{ label: "Goodwill", misses: [] }] });
		assert.match(again.content[0].text, /already written/);
		assert.deepEqual(readRecaps(h.dataDirectory).map(r => r.entries.map(e => e.name)), [["Working capital"]]);
		assert.deepEqual(ended, ["chat_a", "chat_a"]);
	});

	it("refuses a list it cannot record, and writes nothing", async () => {
		const bad: Array<[unknown, RegExp, { topic?: string }?]> = [
			[{ ideas: [{ proposition: "n_unknown", misses: [] }] }, /not a known proposition/],
			[{ ideas: [{ proposition: "n_tax", label: "Tax", misses: [] }] }, /not both/],
			[{ ideas: [{ misses: [] }] }, /not both/],
			[{ ideas: [{ label: "Tax", misses: [] }, { label: "tax", misses: ["cue"] }] }, /listed twice/],
			[{ ideas: [{ label: "Tax", misses: ["sloppy"] }] }, /ideas\.0\.misses\.0/],
			[{ ideas: [{ label: "Tax", topic: "brain-teasers", misses: [] }] }, /Topic/],
			[{ ideas: [{ label: "Tax", misses: [] }] }, /Topic/, {}],
		];
		for (const [input, message, session] of bad) {
			const { host: h, ended } = host(session);
			const result = await run(h, input);
			assert.equal(result.isError, true, JSON.stringify(input));
			assert.match(result.content[0].text, message);
			assert.equal(fs.existsSync(path.join(h.dataDirectory, RECORD_FILE)), false);
			assert.deepEqual(ended, []);
		}
	});

	it("takes each Idea's Topic in Free for all", async () => {
		const { host: h } = host({});
		const result = await run(h, { ideas: [{ label: "LBO returns", topic: "lbo", misses: [] }] });
		assert.ok("recap" in result.details);
		assert.equal(result.details.recap.entries[0]!.topic, "lbo");
	});
});

describe("the Recap on screen", () => {
	const show = (recap: unknown, state: "output-available" | "input-available" = "output-available", isError = false) => {
		const { document } = parseHTML("<body><div></div></body>");
		const container = document.querySelector("div") as unknown as HTMLElement;
		renderRecap({ ui: { mountButton: () => ({}) }, app: {} } as never, container, { toolName: "write_recap", toolCallId: "c", input: {}, state, result: { content: [], details: { recap }, isError }, signal: new AbortController().signal } as never);
		const sections = [...container.querySelectorAll(".ib-recap-section")].map(s => [s.querySelector("h4")!.textContent, [...s.querySelectorAll("li")].map(li => li.textContent)]);
		return { sections, text: container.textContent ?? "" };
	};

	it("shows Solid, Learn next and Careless in that order, hiding empty ones", () => {
		const dir = scratch();
		const { recap } = writeRecap(dir, "chat_a", [label("Careless one", ["careless"]), label("Held", []), label("Gap", ["structural"]), label("Slip", ["execution"])], DAY);
		const { sections, text } = show(recap);
		assert.deepEqual(sections, [["Solid", ["Held"]], ["Learn next", ["Gap"]], ["Careless", ["Careless one"]]]);
		assert.match(text, /1 other idea will come back in Practice\./);
		assert.doesNotMatch(text, /Slip/, "an execution slip is not listed for Learn");
		assert.deepEqual(show(writeRecap(scratch(), "chat_b", [label("Gap", ["discrimination"])], DAY).recap).sections, [["Learn next", ["Gap"]]]);
	});

	it("says so when nothing was practiced, while writing, and on a refusal", () => {
		assert.match(show({ session: "chat_a", at: DAY, entries: [] }).text, /Nothing was practiced in this session\./);
		assert.equal(show(undefined, "input-available").text, "Writing the Recap…");
		assert.equal(show(undefined, "output-available", true).text, "The Recap could not be written.");
	});
});
