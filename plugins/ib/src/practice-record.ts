import * as fs from "node:fs";
import * as path from "node:path";
import * as z from "zod";
import "./zod-messages.ts";
import type { SubtopicId } from "./deck.ts";
import { TOPICS, type LevelId, type TopicId } from "./topics.ts";

/** An ISO 8601 calendar date, `YYYY-MM-DD`. */
export type IsoDate = string & { readonly __brand: "IsoDate" };

/**
 * An Idea the deck schedules: a Curriculum Graph Idea's permanent ID, or
 * `label:` and a written label's normalized text when a pasted question
 * matches none. Proposition IDs start with `n_`, so the two never collide.
 */
export type IdeaId = string & { readonly __brand: "IdeaId" };
/** A card's permanent ID: a bank item's `id`, such as `acc-0003`, or an own card's. */
export type CardId = string & { readonly __brand: "CardId" };

export const MISS_CLASSES = ["cue", "discrimination", "execution", "careless", "structural"] as const;
export type MissClass = (typeof MISS_CLASSES)[number];

interface AnswerFields {
	/** One per served card. A later row with the same ID replaces it and keeps its place. */
	readonly id: string;
	readonly session: string;
	/** Null only on a row converted from version 1, which never stored a card. */
	readonly card: CardId | null;
	readonly ideas: readonly IdeaId[];
	readonly topic: TopicId;
	/** The student's local calendar day. */
	readonly day: IsoDate;
}
interface MissFields {
	readonly missClass: MissClass | null;
	/** The Ideas the miss was on, from the card's. Empty when the tutor named none, so the miss counts for all of them. */
	readonly missedIdeas: readonly IdeaId[];
}
/** One card answer. `hinted` is a right answer that needed hints. */
export type AnswerRow = AnswerFields & (
	| { readonly result: "right"; readonly hints: 0 }
	| { readonly result: "skipped"; readonly hints: 0 }
	| (MissFields & { readonly result: "hinted"; readonly hints: 1 | 2 | 3 })
	| (MissFields & { readonly result: "missed"; readonly hints: 0 | 1 | 2 | 3 })
);

/** A question the student pasted, kept as a card in their deck. */
export interface OwnCard {
	readonly id: CardId;
	readonly session: string;
	readonly day: IsoDate;
	readonly topic: TopicId;
	readonly level: LevelId;
	readonly question: string;
	/** The Curriculum Graph Ideas it matched, or one label Idea when it matched none. */
	readonly ideas: readonly [IdeaId, ...IdeaId[]];
}

export interface RoundSummary {
	readonly session: string;
	readonly day: IsoDate;
	readonly improved: readonly SubtopicId[];
	readonly revisit: readonly SubtopicId[];
}

/** One line of the record file. */
export type RecordEntry = { readonly answer: AnswerRow } | { readonly card: OwnCard } | { readonly summary: RoundSummary };

export interface PracticeRecord {
	/** In the order each row was first written. */
	readonly answers: readonly AnswerRow[];
	readonly cards: readonly OwnCard[];
	/** At most one per session: the first one written. */
	readonly summaries: readonly RoundSummary[];
}

export function labelIdea(text: string): IdeaId {
	return `label:${text.trim().replace(/\s+/g, " ").toLowerCase()}` as IdeaId;
}

/** Append-only, one {@link RecordEntry} per line (ADR 0004). */
export const RECORD_LOG_FILE = "practice-record.jsonl";

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).transform(s => s as IsoDate);
const nonEmpty = (value: unknown) => typeof value === "string" && value.length > 0;
const ideaId = z.custom<IdeaId>(nonEmpty, "must be a nonempty string");
const cardId = z.custom<CardId>(nonEmpty, "must be a nonempty string");
const topicId = z.custom<TopicId>(TOPICS.isTopicId, "unknown topic");
const answerFields = { id: z.string().min(1), session: z.string().min(1), card: cardId.nullable(), ideas: z.array(ideaId), topic: topicId, day: isoDateSchema };
const missFields = { missClass: z.enum(MISS_CLASSES).nullable(), missedIdeas: z.array(ideaId) };
const answerSchema = z.discriminatedUnion("result", [
	z.strictObject({ ...answerFields, result: z.literal("right"), hints: z.literal(0) }),
	z.strictObject({ ...answerFields, result: z.literal("skipped"), hints: z.literal(0) }),
	z.strictObject({ ...answerFields, ...missFields, result: z.literal("hinted"), hints: z.literal([1, 2, 3]) }),
	z.strictObject({ ...answerFields, ...missFields, result: z.literal("missed"), hints: z.literal([0, 1, 2, 3]) }),
]).refine(row => !("missedIdeas" in row) || row.missedIdeas.every(idea => row.ideas.includes(idea)), { path: ["missedIdeas"], message: "must be Ideas of the card" });
const ownCardSchema = z.strictObject({
	id: cardId, session: z.string().min(1), day: isoDateSchema, topic: topicId,
	level: z.custom<LevelId>(TOPICS.isLevelId, "unknown level"),
	question: z.string().regex(/\S/, "must not be blank"),
	ideas: z.array(ideaId).min(1).transform(ideas => ideas as [IdeaId, ...IdeaId[]]),
});
const subtopicId = z.custom<SubtopicId>(nonEmpty, "must be a nonempty string");
const summarySchema = z.strictObject({ session: z.string().min(1), day: isoDateSchema, improved: z.array(subtopicId), revisit: z.array(subtopicId) });
const entrySchema: z.ZodType<RecordEntry> = z.union([
	z.strictObject({ answer: answerSchema }),
	z.strictObject({ card: ownCardSchema }),
	z.strictObject({ summary: summarySchema }),
]);

export interface RecordStore {
	/**
	 * The record. Before its file exists, it is the version 1 Recaps,
	 * converted. A line that is not JSON is a torn append and is skipped, and
	 * a last line with no newline is still being written, so it waits. A JSON
	 * line that is not an entry throws, naming its line.
	 */
	read(): PracticeRecord;
	/**
	 * Append one entry. The first append creates the file holding the version
	 * 1 Recaps as rows, so that conversion happens once. After a torn last
	 * line it starts a new line. Throws, writing nothing, on an invalid entry.
	 */
	append(entry: RecordEntry): void;
}

const NEWLINE = 0x0a;

interface Parsed {
	readonly inode: number;
	/** Bytes read so far: whole lines, and then `partial`. */
	offset: number;
	partial: Buffer;
	lines: number;
	readonly answers: Map<string, AnswerRow>;
	readonly cards: Map<CardId, OwnCard>;
	readonly summaries: Map<string, RoundSummary>;
	record: PracticeRecord | null;
}

/**
 * The record of one data directory. The first read parses the whole file;
 * later reads parse only what was appended since, by this store or anyone
 * else. A file that shrank or was replaced is read again from the start.
 */
export function openRecord(directory: string): RecordStore {
	const file = path.join(directory, RECORD_LOG_FILE);
	let parsed: Parsed | null = null;

	function take(state: Parsed, bytes: Buffer): void {
		const buffer = state.partial.length ? Buffer.concat([state.partial, bytes]) : bytes;
		const end = buffer.lastIndexOf(NEWLINE);
		state.partial = buffer.subarray(end + 1);
		if (end < 0) return;
		for (const text of buffer.subarray(0, end).toString("utf8").split("\n")) {
			state.lines++;
			if (!text) continue;
			let value: unknown;
			try { value = JSON.parse(text); } catch { continue; }
			const result = entrySchema.safeParse(value);
			if (!result.success) throw new Error(`${RECORD_LOG_FILE}:${state.lines}: ${result.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
			const entry = result.data;
			if ("answer" in entry) state.answers.set(entry.answer.id, entry.answer);
			else if ("card" in entry) { if (!state.cards.has(entry.card.id)) state.cards.set(entry.card.id, entry.card); }
			else if (!state.summaries.has(entry.summary.session)) state.summaries.set(entry.summary.session, entry.summary);
		}
		state.record = null;
	}

	function read(): PracticeRecord {
		let stat: fs.Stats;
		try { stat = fs.statSync(file); }
		catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
			parsed = null;
			return { answers: answersFromRecaps(readRecaps(directory)), cards: [], summaries: [] };
		}
		if (!parsed || parsed.inode !== stat.ino || stat.size < parsed.offset) {
			parsed = { inode: stat.ino, offset: 0, partial: Buffer.alloc(0), lines: 0, answers: new Map(), cards: new Map(), summaries: new Map(), record: null };
		}
		const state = parsed;
		if (stat.size > state.offset) {
			const bytes = Buffer.alloc(stat.size - state.offset);
			const fd = fs.openSync(file, "r");
			try { fs.readSync(fd, bytes, 0, bytes.length, state.offset); } finally { fs.closeSync(fd); }
			try { take(state, bytes); }
			catch (error) { parsed = null; throw error; }
			state.offset = stat.size;
		}
		return state.record ??= { answers: [...state.answers.values()], cards: [...state.cards.values()], summaries: [...state.summaries.values()] };
	}

	function append(entry: RecordEntry): void {
		const line = `${JSON.stringify(entrySchema.parse(entry))}\n`;
		if (fs.existsSync(file)) {
			fs.appendFileSync(file, endsInNewline(file) ? line : `\n${line}`);
			return;
		}
		const converted = answersFromRecaps(readRecaps(directory)).map(answer => `${JSON.stringify({ answer })}\n`).join("");
		fs.mkdirSync(directory, { recursive: true });
		const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
		fs.writeFileSync(temp, converted + line);
		fs.renameSync(temp, file);
	}

	return { read, append };
}

function endsInNewline(file: string): boolean {
	const fd = fs.openSync(file, "r");
	try {
		const size = fs.fstatSync(fd).size;
		if (!size) return true;
		const last = Buffer.alloc(1);
		fs.readSync(fd, last, 0, 1, size - 1);
		return last[0] === NEWLINE;
	} finally { fs.closeSync(fd); }
}

/** Read the record once. A server keeps one {@link openRecord} store instead. */
export const readRecord = (directory: string): PracticeRecord => openRecord(directory).read();
/** Append one entry once. A server keeps one {@link openRecord} store instead. */
export const appendRecord = (directory: string, entry: RecordEntry): void => openRecord(directory).append(entry);

/** Version 1 Recaps as rows (ADR 0004): solid is right, missed and careless are missed, on the Recap's day, with no card. */
export function answersFromRecaps(recaps: readonly Recap[]): AnswerRow[] {
	return recaps.flatMap(recap => recap.entries.map((entry, index): AnswerRow => {
		const fields = {
			id: `v1:${recap.session}:${index}`, session: recap.session, card: null, topic: entry.topic, day: entry.at,
			ideas: [entry.idea.kind === "proposition" ? entry.idea.id as IdeaId : labelIdea(entry.idea.text)],
		};
		return entry.outcome === "solid"
			? { ...fields, result: "right", hints: 0 }
			: { ...fields, result: "missed", hints: 0, missClass: entry.outcome === "careless" ? "careless" : null, missedIdeas: [] };
	}));
}

export type RecapIdeaRef =
	| { readonly kind: "proposition"; readonly id: string }
	| { readonly kind: "label"; readonly text: string };

export type PracticeOutcome = "solid" | "missed" | "careless";

/** How one Idea went in one Practice session. The Recap tool is its only writer (ADR 0001). */
export interface PracticeRecordEntry {
	readonly idea: RecapIdeaRef;
	readonly topic: TopicId;
	readonly outcome: PracticeOutcome;
	readonly at: IsoDate;
	/** When the Idea comes back in Practice; null once it is retired. */
	readonly nextReturn: IsoDate | null;
}

export type RecapEntry = PracticeRecordEntry & { readonly name: string } & (
	| { readonly outcome: "missed"; readonly learnNext?: true }
	| { readonly outcome: "solid" | "careless"; readonly learnNext?: never }
);

export interface Recap {
	readonly session: string;
	readonly at: IsoDate;
	readonly entries: readonly RecapEntry[];
}

export interface RecapIdea {
	readonly idea: RecapIdeaRef;
	readonly name: string;
	readonly topic: TopicId;
	readonly misses: readonly MissClass[];
}

const RETURN_DAYS_BY_SESSIONS_HELD = [1, 3, 7, 21] as const;

export function routeMisses(misses: readonly MissClass[]): { outcome: "missed"; learnNext: boolean } | { outcome: "solid" | "careless"; learnNext: false } {
	const count = (miss: MissClass) => misses.filter(m => m === miss).length;
	if (count("structural") || count("discrimination") || count("cue") > 1) return { outcome: "missed", learnNext: true };
	if (count("execution") || count("cue") || count("careless") > 1) return { outcome: "missed", learnNext: false };
	return { outcome: count("careless") ? "careless" : "solid", learnNext: false };
}

function sessionsHeldSinceLastMiss(outcomes: readonly PracticeOutcome[]): number {
	const lastMiss = outcomes.lastIndexOf("missed");
	return outcomes.length - 1 - lastMiss;
}

export function nextReturn(history: readonly PracticeOutcome[], outcome: PracticeOutcome, at: IsoDate): IsoDate | null {
	if (outcome === "solid" && history.at(-1) === "solid") return null;
	const held = sessionsHeldSinceLastMiss([...history, outcome]);
	return addDays(at, RETURN_DAYS_BY_SESSIONS_HELD[Math.min(held, RETURN_DAYS_BY_SESSIONS_HELD.length - 1)]!);
}

export function localIsoDate(time: Date): IsoDate {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}` as IsoDate;
}

export function addDays(date: IsoDate, days: number): IsoDate {
	return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10) as IsoDate;
}

export function ideaKey(idea: RecapIdeaRef): string {
	return idea.kind === "proposition" ? `p:${idea.id}` : `l:${idea.text.trim().replace(/\s+/g, " ").toLowerCase()}`;
}

const recapIdeaSchema = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal("proposition"), id: z.string().min(1) }),
	z.strictObject({ kind: z.literal("label"), text: z.string().min(1) }),
]);
const recapEntrySchema = z.strictObject({
	idea: recapIdeaSchema,
	name: z.string(),
	topic: z.string().refine(TOPICS.isTopicId, "unknown topic"),
	outcome: z.enum(["solid", "missed", "careless"]),
	at: isoDateSchema,
	nextReturn: isoDateSchema.nullable(),
	learnNext: z.literal(true).optional(),
});
const fileSchema = z.strictObject({
	version: z.literal(1),
	recaps: z.array(z.strictObject({ session: z.string().min(1), at: isoDateSchema, entries: z.array(recapEntrySchema) })),
});
type RecordFile = { version: 1; recaps: Recap[] };

export const RECORD_FILE = "practice-record.json";

export function readRecaps(directory: string): readonly Recap[] {
	return readFile(path.join(directory, RECORD_FILE)).recaps;
}

function readFile(file: string): RecordFile {
	let raw: string;
	try { raw = fs.readFileSync(file, "utf8"); }
	catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, recaps: [] }; throw error; }
	return fileSchema.parse(JSON.parse(raw)) as RecordFile;
}

export function writeRecap(directory: string, session: string, ideas: readonly RecapIdea[], today: IsoDate): { recap: Recap; written: boolean } {
	const file = path.join(directory, RECORD_FILE);
	const record = readFile(file);
	const existing = record.recaps.find(r => r.session === session);
	if (existing) return { recap: existing, written: false };
	const earlier = record.recaps.flatMap(r => r.entries);
	const entries = ideas.map((item): RecapEntry => {
		const key = ideaKey(item.idea);
		const history = earlier.filter(e => ideaKey(e.idea) === key).map(e => e.outcome);
		const route = routeMisses(item.misses);
		const entry = { idea: item.idea, name: item.name, topic: item.topic, at: today, nextReturn: nextReturn(history, route.outcome, today) };
		return route.outcome === "missed" && route.learnNext ? { ...entry, outcome: "missed", learnNext: true } : { ...entry, outcome: route.outcome };
	});
	const recap: Recap = { session, at: today, entries };
	fs.mkdirSync(directory, { recursive: true });
	const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
	fs.writeFileSync(temp, JSON.stringify({ version: 1, recaps: [...record.recaps, recap] }, null, "\t"));
	fs.renameSync(temp, file);
	return { recap, written: true };
}
