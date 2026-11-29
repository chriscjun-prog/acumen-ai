import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { deckNext } from "../plugins/ib/src/backend.ts";
import { taughtCache, type DeckReader } from "../plugins/ib/src/cards.ts";
import type { BankItem } from "../plugins/ib/src/bank.ts";
import {
	deckCards, ideaStates, nextCard, progress, roundSummary, stateOf, subtopicLabels, taughtIdeas,
	type DeckCard, type DeckCurriculum, type DeckInput, type DeckScope,
} from "../plugins/ib/src/deck.ts";
import { EMPTY_CURRICULUM, loadCurriculum, type SubtopicId } from "../plugins/ib/src/curriculum.ts";
import { appendRecord, openRecord, type AnswerRow, type CardId, type IdeaId, type IsoDate } from "../plugins/ib/src/practice-record.ts";
import type { LevelId, TopicId } from "../plugins/ib/src/topics.ts";

const accounting = "accounting" as TopicId, dcf = "dcf" as TopicId;
const LEVELS = ["easy", "medium", "hard"] as LevelId[];
const TODAY = "2026-11-27" as IsoDate;
const day = (offset: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10) as IsoDate;

type Result = AnswerRow["result"];
let rowCount = 0;
function answer(card: string | null, ideas: string[], on: IsoDate, result: Result, { session = "chat_old", missed = [] as string[], hints }: { session?: string; missed?: string[]; hints?: 0 | 1 | 2 | 3 } = {}): AnswerRow {
	const fields = { id: `row-${rowCount++}`, session, card: card as CardId | null, ideas: ideas as IdeaId[], topic: accounting, day: on };
	if (result === "right" || result === "skipped") return { ...fields, result, hints: 0 };
	if (result === "hinted") return { ...fields, result, hints: hints === 2 || hints === 3 ? hints : 1, missClass: null, missedIdeas: missed as IdeaId[] };
	return { ...fields, result, hints: hints ?? 1, missClass: "execution", missedIdeas: missed as IdeaId[] };
}
const card = (id: string, ideas: string[], level = "easy", topic = accounting): DeckCard =>
	({ id: id as CardId, topic, level: level as LevelId, ideas: ideas as IdeaId[], own: false });
const input = (cards: DeckCard[], answers: AnswerRow[], more: Partial<DeckInput> = {}): DeckInput => ({
	scope: { kind: "topic", topic: accounting }, cards, answers, curriculum: EMPTY_CURRICULUM, levels: LEVELS,
	taught: new Map(), session: "chat_now", today: TODAY, ...more,
});
const next = (deck: DeckInput) => {
	const chosen = nextCard(deck);
	return chosen && { card: chosen.card.id as string, group: chosen.reason.group };
};

describe("when an Idea comes back", () => {
	type Step = [offset: number, result: Result];
	const cases: Array<[rule: string, steps: Step[], kind: "unseen" | "returning" | "clear", dueFrom?: number]> = [
		["a miss brings it back from the next day", [[-1, "missed"]], "returning", 0],
		["one right answer on a later day keeps it coming back each day", [[-2, "missed"], [-1, "right"]], "returning", 0],
		["right with no hints on two later days clears it", [[-3, "missed"], [-2, "right"], [-1, "right"]], "clear"],
		["a day without Practice keeps the run", [[-9, "missed"], [-8, "right"], [-2, "right"]], "clear"],
		["a later miss starts it again", [[-4, "missed"], [-3, "right"], [-2, "right"], [-1, "missed"]], "returning", 0],
		["a hinted right answer brings it back", [[-1, "hinted"]], "returning", 0],
		["a hinted right answer breaks the run", [[-3, "missed"], [-2, "right"], [-1, "hinted"]], "returning", 0],
		["a right answer the day of the miss is not a return", [[-1, "missed"], [-1, "right"], [0, "right"]], "returning", 1],
		["two right answers on one day count as one day", [[-2, "missed"], [-1, "right"], [-1, "right"]], "returning", 0],
		["a right answer the first time starts no returns", [[-1, "right"]], "clear"],
		["a skip changes nothing", [[-1, "skipped"]], "unseen"],
		["a skip neither breaks nor extends the run", [[-4, "missed"], [-3, "right"], [-2, "skipped"], [-1, "right"]], "clear"],
	];
	for (const [rule, steps, kind, dueFrom] of cases) {
		it(rule, () => {
			const state = stateOf(ideaStates(steps.map(([offset, result]) => answer("acc-1", ["n_x"], day(offset), result))), "n_x" as IdeaId);
			assert.equal(state.kind, kind);
			if (dueFrom !== undefined) assert.equal(state.kind === "returning" && state.dueFrom, day(dueFrom));
		});
	}

	const multi: Array<[rule: string, row: AnswerRow, returning: string[]]> = [
		["a miss counts for the Ideas the tutor names", answer("acc-1", ["n_x", "n_y"], day(-1), "missed", { missed: ["n_x"] }), ["n_x"]],
		["a miss naming no Idea counts for all of the card's", answer("acc-1", ["n_x", "n_y"], day(-1), "missed"), ["n_x", "n_y"]],
		["a hinted answer brings back the Ideas the hint was on", answer("acc-1", ["n_x", "n_y"], day(-1), "hinted", { missed: ["n_y"] }), ["n_y"]],
	];
	for (const [rule, row, returning] of multi) {
		it(rule, () => {
			const states = ideaStates([row]);
			assert.deepEqual(["n_x", "n_y"].filter(i => stateOf(states, i as IdeaId).kind === "returning"), returning);
			assert.deepEqual(["n_x", "n_y"].filter(i => stateOf(states, i as IdeaId).kind === "clear"), ["n_x", "n_y"].filter(i => !returning.includes(i)));
		});
	}
});

describe("which card comes next", () => {
	const groups = {
		due: card("c-due", ["n_due"]),
		skipped: card("c-skip", ["n_skip"]),
		taught: card("c-taught", ["n_taught"]),
		weakest: card("c-weak", ["n_weak"]),
		unseen: card("c-unseen", ["n_unseen"]),
		review: card("c-review", ["n_review"]),
	};
	const history = [
		...[-10, -9, -8].map(d => answer("c-weak", ["n_weak"], day(d), "missed")),
		answer("c-weak", ["n_weak"], day(-7), "right"), answer("c-weak", ["n_weak"], day(-6), "right"),
		answer("c-review", ["n_review"], day(-5), "right"),
		answer("c-due", ["n_due"], day(-1), "missed"),
		answer("c-skip", ["n_skip"], day(-1), "skipped"),
	];
	const taught = new Map([["n_taught" as IdeaId, day(-1)]]);
	const order = Object.keys(groups) as Array<keyof typeof groups>;
	order.forEach((group, index) => {
		it(`${index + 1}. ${group}`, () => {
			const fromThisGroupOn = order.slice(index).map(g => groups[g]);
			assert.deepEqual(next(input(fromThisGroupOn, history, { taught })), { card: groups[group].id, group });
		});
	});

	it("an Idea taught again after it was practiced counts as just taught", () => {
		const rows = [answer("c-taught", ["n_taught"], day(-3), "right")];
		assert.equal(next(input([groups.taught], rows, { taught: new Map([["n_taught" as IdeaId, day(-1)]]) }))?.group, "taught");
		assert.equal(next(input([groups.taught], rows, { taught: new Map([["n_taught" as IdeaId, day(-3)]]) }))?.group, "review");
	});

	it("a skipped card waits until the next session", () => {
		const skip = answer("c-skip", ["n_skip"], TODAY, "skipped", { session: "chat_now" });
		assert.equal(next(input([groups.skipped, groups.unseen], [skip]))?.card, "c-unseen");
		assert.deepEqual(next(input([groups.skipped, groups.unseen], [skip], { session: "chat_next" })), { card: "c-skip", group: "skipped" });
	});

	it("an Idea answered today is not due again today", () => {
		const rows = [answer("c-due", ["n_due"], day(-2), "missed"), answer("c-due", ["n_due"], TODAY, "right", { session: "chat_earlier" })];
		assert.equal(next(input([groups.due, groups.unseen], rows))?.card, "c-unseen");
	});

	it("serves a different question on a due Idea when one exists, otherwise the same card", () => {
		const rows = [answer("c-1", ["n_a"], day(-1), "missed")];
		assert.deepEqual(next(input([card("c-1", ["n_a"]), card("c-2", ["n_a"])], rows)), { card: "c-2", group: "due" });
		assert.deepEqual(next(input([card("c-1", ["n_a"])], rows)), { card: "c-1", group: "due" });
	});

	it("serves a due Idea on another bank question before the student's own card, even one nearer the Level", () => {
		const own = { ...card("own-1", ["n_a"]), own: true };
		const missedOnBank = [answer("c-1", ["n_a"], day(-1), "missed")];
		assert.deepEqual(next(input([card("c-1", ["n_a"]), own, card("c-2", ["n_a"], "medium")], missedOnBank)), { card: "c-2", group: "due" });
		const missedOnOwn = [answer("own-1", ["n_a"], day(-1), "missed")];
		assert.deepEqual(next(input([own, card("c-2", ["n_a"], "medium")], missedOnOwn)), { card: "c-2", group: "due" });
		assert.deepEqual(next(input([card("c-1", ["n_a"], "medium"), own], missedOnBank)), { card: "c-1", group: "due" });
	});

	it("never serves two cards on the same Idea back to back", () => {
		const rows = [answer("c-1", ["n_a", "n_b"], TODAY, "right", { session: "chat_now" })];
		assert.equal(next(input([card("c-1", ["n_a", "n_b"]), card("c-2", ["n_b"]), card("c-3", ["n_c"])], rows))?.card, "c-3");
	});

	it("passes over a due card that shares an Idea with the card before it", () => {
		const rows = [answer("c-1", ["n_a"], day(-1), "missed"), answer("c-2", ["n_a", "n_b"], TODAY, "missed", { session: "chat_now", missed: ["n_b"] })];
		assert.deepEqual(next(input([card("c-1", ["n_a"]), card("c-2", ["n_a", "n_b"]), card("c-3", ["n_c"])], rows)), { card: "c-3", group: "unseen" });
	});

	it("never runs out: with every card served, it serves one again, but not the one just answered", () => {
		const cards = [card("c-1", ["n_a"]), card("c-2", ["n_a"])];
		const rows = [answer("c-1", ["n_a"], TODAY, "right", { session: "chat_now" }), answer("c-2", ["n_a"], TODAY, "right", { session: "chat_now" })];
		assert.deepEqual(next(input(cards, rows)), { card: "c-1", group: "review" });
		assert.deepEqual(next(input([card("c-1", ["n_a"])], rows.slice(0, 1))), { card: "c-1", group: "review" });
	});

	it("would rather break interleaving than serve again a card skipped this session", () => {
		const rows = [answer("c-1", ["n_a"], TODAY, "skipped", { session: "chat_now" }), answer("c-3", ["n_b"], TODAY, "right", { session: "chat_now" })];
		assert.deepEqual(next(input([card("c-1", ["n_a"]), card("c-2", ["n_b"]), card("c-3", ["n_b"])], rows)), { card: "c-2", group: "unseen" });
	});

	it("never serves again a card skipped this session, even when it is the only card: it waits for the next session", () => {
		const only = [card("c-1", ["n_a"])], skip = answer("c-1", ["n_a"], TODAY, "skipped", { session: "chat_now" });
		assert.equal(nextCard(input(only, [skip])), null);
		const both = [card("c-1", ["n_a"]), card("c-2", ["n_b"])], skips = [skip, answer("c-2", ["n_b"], TODAY, "skipped", { session: "chat_now" })];
		assert.equal(nextCard(input(both, skips)), null);
		assert.deepEqual(next(input(only, [skip], { session: "chat_next" })), { card: "c-1", group: "skipped" });
	});

	it("returns nothing when the scope holds no cards", () => {
		assert.equal(nextCard(input([card("c-1", ["n_a"], "easy", dcf)], [])), null);
	});
});

describe("the Level step", () => {
	const unseen = [card("c-hard", ["n_1"], "hard"), card("c-medium", ["n_2"], "medium"), card("c-easy", ["n_3"], "easy")];
	const played = (results: Result[]) => results.map((result, i) => answer(`p-${i}`, [`n_p${i}`], TODAY, result, { session: "chat_now" }));
	const cases: Array<[rule: string, results: Result[], expected: string]> = [
		["a session starts at Easy", [], "c-easy"],
		["two right answers with no hints in a row move it up", ["right", "right"], "c-medium"],
		["four move it up twice", ["right", "right", "right", "right"], "c-hard"],
		["a miss moves it down", ["right", "right", "missed"], "c-easy"],
		["a hinted answer breaks the streak", ["right", "hinted", "right"], "c-easy"],
		["a skip does not break the streak", ["right", "skipped", "right"], "c-medium"],
	];
	for (const [rule, results, expected] of cases) {
		it(rule, () => assert.equal(next(input(unseen, played(results)))?.card, expected));
	}

	it("at a Level with no card, the easier neighbour comes first", () => {
		const cards = [card("c-hard", ["n_1"], "hard"), card("c-easy", ["n_3"], "easy")];
		assert.equal(next(input(cards, played(["right", "right"])))?.card, "c-easy");
	});

	it("orders cards within a group, never across groups", () => {
		const rows = [answer("c-hard", ["n_1"], day(-1), "missed")];
		assert.deepEqual(next(input(unseen, rows)), { card: "c-hard", group: "due" });
	});
});

describe("the deck's scope", () => {
	const curriculum: DeckCurriculum = {
		subtopics: [{ id: "st_wc" as SubtopicId }, { id: "st_da" as SubtopicId }],
		ideas: [{ id: "n_wc" as IdeaId, subtopic: "st_wc" as SubtopicId }, { id: "n_da" as IdeaId, subtopic: "st_da" as SubtopicId }],
	};
	const cards = [card("acc-easy", ["n_wc"], "easy"), card("acc-hard", ["n_da"], "hard"), card("dcf-1", ["n_da"], "easy", dcf)];
	const cases: Array<[DeckScope, string[]]> = [
		[{ kind: "topic", topic: accounting }, ["acc-easy", "acc-hard"]],
		[{ kind: "level", topic: accounting, level: "hard" as LevelId }, ["acc-hard"]],
		[{ kind: "subtopics", subtopics: ["st_da" as SubtopicId] }, ["acc-hard", "dcf-1"]],
		[{ kind: "mixed" }, ["acc-easy", "acc-hard", "dcf-1"]],
	];
	for (const [scope, expected] of cases) {
		it(`${scope.kind} holds ${expected.join(", ")}`, () => {
			const served: string[] = [];
			const rows: AnswerRow[] = [];
			for (let i = 0; i < expected.length; i++) {
				const chosen = nextCard(input(cards, rows, { scope, curriculum }))!;
				served.push(chosen.card.id);
				rows.push(answer(chosen.card.id, [...chosen.card.ideas], TODAY, "skipped", { session: "chat_now" }));
			}
			assert.deepEqual(served.toSorted(), expected);
			assert.equal(progress({ scope, cards, answers: [], curriculum }).total, expected.length);
		});
	}
});

describe("Mixed review", () => {
	const lbo = "lbo" as TopicId;
	const mixed: Partial<DeckInput> = { scope: { kind: "mixed" } };
	const missedOnce = [answer("dcf-1", ["n_once"], day(-3), "missed")];
	const missedThrice = ["lbo-1", "lbo-1", "lbo-1"].map((id, i) => answer(id, ["n_weak"], day(i - 3), "missed"));

	it("serves the weakest due Idea first, though another has been due longer", () => {
		const cards = [card("dcf-1", ["n_once"], "easy", dcf), card("lbo-1", ["n_weak"], "easy", lbo)];
		assert.deepEqual(next(input(cards, [...missedOnce, ...missedThrice], mixed)), { card: "lbo-1", group: "due" });
	});

	it("serves the weakest due Idea first even when its card is harder than the session's Level", () => {
		const cards = [card("dcf-1", ["n_once"], "easy", dcf), card("lbo-1", ["n_weak"], "hard", lbo)];
		assert.deepEqual(next(input(cards, [...missedOnce, ...missedThrice], mixed)), { card: "lbo-1", group: "due" });
	});

	it("a Topic deck still serves the Idea due longest first", () => {
		const cards = [card("dcf-1", ["n_once"]), card("lbo-1", ["n_weak"])];
		assert.deepEqual(next(input(cards, [...missedOnce, ...missedThrice])), { card: "dcf-1", group: "due" });
	});

	it("takes the Topics in turn, not one Topic's cards first", () => {
		const cards = [card("acc-1", ["n_1"]), card("acc-2", ["n_2"]), card("acc-3", ["n_3"]), card("dcf-1", ["n_4"], "easy", dcf), card("dcf-2", ["n_5"], "easy", dcf), card("lbo-1", ["n_6"], "easy", lbo)];
		const rows: AnswerRow[] = [];
		for (let i = 0; i < cards.length; i++) {
			const chosen = nextCard(input(cards, rows, mixed))!;
			rows.push({ ...answer(chosen.card.id, [...chosen.card.ideas], TODAY, "right", { session: "chat_now" }), topic: chosen.card.topic });
		}
		assert.deepEqual(rows.map(row => row.card), ["acc-1", "dcf-1", "lbo-1", "acc-2", "dcf-2", "acc-3"]);
	});
});

describe("the progress counts", () => {
	const cards = [card("c-1", ["n_a"]), card("c-2", ["n_a"]), card("c-3", ["n_b"])];
	const count = (rows: AnswerRow[]) => progress({ scope: { kind: "topic", topic: accounting }, cards, answers: rows, curriculum: EMPTY_CURRICULUM });
	const cases: Array<[rule: string, rows: AnswerRow[], expected: { answered: number; total: number; revisit: number }]> = [
		["a Topic never practiced", [], { answered: 0, total: 3, revisit: 0 }],
		["a skip adds nothing", [answer("c-1", ["n_a"], TODAY, "skipped")], { answered: 0, total: 3, revisit: 0 }],
		["each card answered counts once", [answer("c-1", ["n_a"], day(-1), "right"), answer("c-1", ["n_a"], TODAY, "right"), answer("c-3", ["n_b"], TODAY, "right")], { answered: 2, total: 3, revisit: 0 }],
		["to revisit counts returning Ideas, not cards", [answer("c-1", ["n_a"], TODAY, "missed"), answer("c-3", ["n_b"], TODAY, "right")], { answered: 2, total: 3, revisit: 1 }],
		["a converted row with no card counts toward no card", [answer(null, ["n_a"], day(-3), "missed")], { answered: 0, total: 3, revisit: 1 }],
	];
	for (const [rule, rows, expected] of cases) it(rule, () => assert.deepEqual(count(rows), expected));

	it("own cards count in their Topic", () => {
		const own = { id: "own-1" as CardId, session: "chat_a", day: TODAY, topic: accounting, level: "easy" as LevelId, question: "Q?", ideas: ["n_a" as IdeaId] as [IdeaId] };
		const deck = deckCards([{ id: "acc-1", topic: accounting, level: "easy" as LevelId, ideas: ["n_a" as IdeaId] as [IdeaId] }], [own]);
		assert.deepEqual(deck.map(c => [c.id, c.own]), [["acc-1", false], ["own-1", true]]);
		assert.equal(progress({ scope: { kind: "topic", topic: accounting }, cards: deck, answers: [], curriculum: EMPTY_CURRICULUM }).total, 2);
	});
});

describe("Subtopic labels", () => {
	const curriculum: DeckCurriculum = {
		subtopics: [{ id: "st_1" as SubtopicId }],
		ideas: [{ id: "n_1" as IdeaId, subtopic: "st_1" as SubtopicId }, { id: "n_2" as IdeaId, subtopic: "st_1" as SubtopicId }],
	};
	const both = (offset: number, result: Result) => answer("c", ["n_1", "n_2"], day(offset), result);
	const cases: Array<[label: string, rows: AnswerRow[], taught: string[], expected: string | undefined]> = [
		["gray: nothing taught or answered", [], [], undefined],
		["gray: only skipped", [both(-1, "skipped")], [], undefined],
		["Taught: Learn taught an Idea and no card is answered", [], ["n_1"], "taught"],
		["Shaky: an Idea is coming back", [answer("c", ["n_1"], day(-1), "missed")], ["n_1"], "shaky"],
		["Holding: answered, nothing coming back, not yet Solid", [both(-1, "right")], [], "holding"],
		["Holding: one Idea never answered", [...[-2, -1].map(d => answer("c", ["n_1"], day(d), "right"))], [], "holding"],
		["Solid: every Idea right on two different days, none coming back", [both(-2, "right"), both(-1, "right")], [], "solid"],
		["Solid after a miss clears", [both(-4, "right"), both(-3, "missed"), both(-2, "right"), both(-1, "right")], [], "solid"],
	];
	for (const [label, rows, taught, expected] of cases) {
		it(label, () => {
			const taughtDays = new Map(taught.map(i => [i as IdeaId, day(-5)]));
			assert.equal(subtopicLabels(curriculum, rows, taughtDays).get("st_1" as SubtopicId), expected);
		});
	}
});

describe("the round summary's lists", () => {
	const S = (id: string) => id as SubtopicId;
	const curriculum: DeckCurriculum = {
		subtopics: ["st_1", "st_2", "st_3"].map(id => ({ id: S(id) })),
		ideas: [["n_1", "st_1"], ["n_2", "st_2"], ["n_2b", "st_2"], ["n_2c", "st_2"], ["n_3", "st_3"]].map(([id, subtopic]) => ({ id: id as IdeaId, subtopic: S(subtopic!) })),
	};
	const now = (cardId: string, ideas: string[], result: Result, missed: string[] = []) => answer(cardId, ideas, TODAY, result, { session: "chat_now", missed });
	const cases: Array<[rule: string, rows: AnswerRow[], improved: string[], revisit: Array<[subtopic: string, ...ideas: string[]]>]> = [
		["one right card and one missed card on two Subtopics", [now("c-1", ["n_1"], "right"), now("c-2", ["n_2"], "missed")], ["st_1"], [["st_2", "n_2"]]],
		["a hinted card on a Subtopic keeps it from improving", [now("c-1", ["n_1"], "right"), now("c-2", ["n_1"], "hinted")], [], [["st_1", "n_1"]]],
		["only what this session answered", [answer("c-3", ["n_3"], day(-1), "missed"), now("c-1", ["n_1"], "right")], ["st_1"], []],
		["a returning Idea answered right improved, and is not also to revisit", [answer("c-1", ["n_1"], day(-1), "missed"), now("c-2", ["n_1"], "right")], ["st_1"], []],
		["a miss on one of a card's Ideas leaves its other Subtopic improving", [now("c-1", ["n_1", "n_2"], "missed", ["n_2"]), now("c-3", ["n_1"], "right")], ["st_1"], [["st_2", "n_2"]]],
		["a Subtopic to revisit lists each of its Ideas still coming back, in curriculum order", [now("c-4", ["n_2b"], "missed"), now("c-2", ["n_2"], "missed"), now("c-5", ["n_2c"], "right")], [], [["st_2", "n_2", "n_2b"]]],
		["skips show nothing", [now("c-1", ["n_1"], "skipped")], [], []],
	];
	for (const [rule, rows, improved, revisit] of cases) {
		it(rule, () => assert.deepEqual(roundSummary("chat_now", rows, curriculum), { improved, revisit: revisit.map(([subtopic, ...ideas]) => ({ subtopic, ideas })) }));
	}

	it("is as of the session's last answer, not later sessions", () => {
		const rows = [now("c-1", ["n_1"], "missed"), answer("c-1", ["n_1"], day(1), "right", { session: "chat_later" }), answer("c-1", ["n_1"], day(2), "right", { session: "chat_later" })];
		assert.deepEqual(roundSummary("chat_now", rows, curriculum), { improved: [], revisit: [{ subtopic: "st_1", ideas: ["n_1"] }] });
	});
});

describe("Ideas taught in Learn", () => {
	it("counts provenance from Learn sessions only, with the last such day", () => {
		const learn = new Map([["chat_learn1", day(-3)], ["chat_learn2", day(-1)]]);
		const taught = taughtIdeas([
			{ id: "n_1", provenance: [{ chatId: "src_curriculum" }, { chatId: "chat_learn1" }, { chatId: "chat_learn2" }] },
			{ id: "n_2", provenance: [{ chatId: "src_curriculum" }] },
			{ id: "n_3", provenance: [{ chatId: "chat_practice" }] },
		], learn);
		assert.deepEqual([...taught], [["n_1", day(-1)]]);
	});
});

describe("the deck-next call", () => {
	const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "ib-deck-next-"));
	after(() => fs.rmSync(scratch, { recursive: true, force: true }));
	const item = (id: string, ideas: string[]) => ({ id, topic: accounting, level: "easy", ideas }) as unknown as BankItem;
	const bank = { items: [item("acc-2", ["n_practiced"]), item("acc-1", ["n_learned"]), item("acc-3", ["n_other"])], rejects: [] };
	const learning = {
		listSessions: () => [
			{ id: "chat_learn", kind: "teach", updatedAt: "2026-11-26T10:00:00Z" },
			{ id: "chat_practice", kind: "practice", updatedAt: "2026-11-26T10:00:00Z" },
		],
		graph: () => ({ propositions: [
			{ id: "n_practiced", provenance: [{ chatId: "chat_practice", messageId: "" }] },
			{ id: "n_learned", provenance: [{ chatId: "src_curriculum", messageId: "" }, { chatId: "chat_learn", messageId: "" }] },
		] }),
		getSession: (id: string) => ({ kind: id === "chat_practice" ? "practice" : undefined }),
	} as unknown as Parameters<typeof taughtCache>[0];
	const host: DeckReader = { record: openRecord(scratch), now: () => new Date(2026, 10, 27, 9), taught: taughtCache(learning).read };
	appendRecord(scratch, { answer: answer("acc-3", ["n_other"], "2026-11-20" as IsoDate, "right") });

	it("serves a card on an Idea a Learn session taught, not one a Practice session added", () => {
		const next = deckNext(host, { curriculum: EMPTY_CURRICULUM, bank }, { session: "chat_now", scope: { kind: "topic", topic: "accounting" } });
		assert.deepEqual([next?.card.id, next?.reason], ["acc-1", { group: "taught", idea: "n_learned" }]);
	});

	it("narrows a Subtopic deck by the parsed Curriculum Graph", () => {
		const curriculum = loadCurriculum(path.join(import.meta.dirname, "fixtures", "ib-content"));
		const tagged = { items: [item("acc-4", ["fx-three-statements"]), item("dcf-4", ["fx-unlevered-fcf"])], rejects: [] };
		const request = { session: "chat_now", scope: { kind: "subtopics", subtopics: ["dcf.fixture-free-cash-flow"] } };
		assert.equal(deckNext(host, { curriculum, bank: tagged }, request)?.card.id, "dcf-4");
		assert.equal(deckNext(host, { curriculum: EMPTY_CURRICULUM, bank: tagged }, request), null, "with no curriculum, no card is in any Subtopic");
	});

	it("reads taught Ideas once, and again only after a Learn session or the graph changes", () => {
		let reads = 0;
		const cache = taughtCache({ ...learning, listSessions: () => { reads++; return learning.listSessions(); } });
		cache.read(); cache.read();
		cache.observe({ type: "turn-settled", chatId: "chat_practice" });
		cache.observe({ type: "record-changed", chatId: "chat_practice" });
		cache.observe({ type: "home-opened" });
		cache.read();
		assert.equal(reads, 1, "Practice turns and card moves change nothing taught");
		cache.observe({ type: "turn-settled", chatId: "chat_learn" });
		cache.read();
		cache.observe({ type: "activity-changed" });
		cache.read();
		assert.equal(reads, 3);
	});

	const bad: Array<[unknown, RegExp]> = [
		[{ session: "chat_now", scope: { kind: "topic", topic: "poetry" } }, /scope\.topic: unknown topic/],
		[{ session: "chat_now", scope: { kind: "everything" } }, /scope\.kind/],
		[{ session: "", scope: { kind: "mixed" } }, /session/],
		[{ session: "chat_now", scope: { kind: "subtopics", subtopics: [] } }, /scope\.subtopics/],
	];
	for (const [request, message] of bad) {
		it(`refuses ${JSON.stringify(request)} as a bad request`, () =>
			assert.throws(() => deckNext(host, { curriculum: EMPTY_CURRICULUM, bank }, request), (e: Error & { status?: number }) => message.test(e.message) && e.status === 400));
	}
});
