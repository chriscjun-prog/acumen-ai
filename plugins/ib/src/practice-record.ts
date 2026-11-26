import * as fs from "node:fs";
import * as path from "node:path";
import * as z from "zod";
import "./zod-messages.ts";
import { TOPICS, type TopicId } from "./topics.ts";

/** The unit the Practice Record tracks: a Knowledge Graph proposition when one matches, otherwise a short written label. */
export type IdeaId =
	| { readonly kind: "proposition"; readonly id: string }
	| { readonly kind: "label"; readonly text: string };

export type PracticeOutcome = "solid" | "missed" | "careless";

/** An ISO 8601 calendar date, `YYYY-MM-DD`. */
export type IsoDate = string & { readonly __brand: "IsoDate" };

/** How one Idea went in one Practice session. The Recap tool is its only writer (ADR 0001). */
export interface PracticeRecordEntry {
	readonly idea: IdeaId;
	readonly topic: TopicId;
	readonly outcome: PracticeOutcome;
	readonly at: IsoDate;
	/** When the Idea comes back in Practice; null once it is retired. */
	readonly nextReturn: IsoDate | null;
}

/** The Practitioner's miss classes, as the practice doctrine names them. */
export const MISS_CLASSES = ["cue", "discrimination", "execution", "careless", "structural"] as const;
export type MissClass = (typeof MISS_CLASSES)[number];

/** One Recap line: the record entry, the name the student sees, and whether it is listed under Learn next. */
export interface RecapEntry extends PracticeRecordEntry {
	readonly name: string;
	/** Only on missed entries: structural, discrimination or repeated cue misses. */
	readonly learnNext?: true;
}

/** The Recap of one Practice session, written once. */
export interface Recap {
	readonly session: string;
	readonly at: IsoDate;
	readonly entries: readonly RecapEntry[];
}

/** One Idea as the Practitioner reports it: every miss it had this session. */
export interface RecapIdea {
	readonly idea: IdeaId;
	readonly name: string;
	readonly topic: TopicId;
	readonly misses: readonly MissClass[];
}

/** Days until an Idea returns, by how many sessions in a row it has held up (0 = just missed). */
const RETURN_DAYS = [1, 3, 7, 21] as const;

/**
 * Route one Idea's misses (DECISIONS, guard 5). Structural misses, discrimination
 * errors and repeated cue misses go to Learn next. Execution slips and a single cue
 * miss are recorded as missed and come back in Practice. A slip made once is careless;
 * the same slip twice is a miss. No miss at all is solid.
 */
export function routeMisses(misses: readonly MissClass[]): { outcome: PracticeOutcome; learnNext: boolean } {
	const count = (miss: MissClass) => misses.filter(m => m === miss).length;
	if (count("structural") || count("discrimination") || count("cue") > 1) return { outcome: "missed", learnNext: true };
	if (count("execution") || count("cue") || count("careless") > 1) return { outcome: "missed", learnNext: false };
	return { outcome: count("careless") ? "careless" : "solid", learnNext: false };
}

/**
 * The return schedule. A miss comes back in 1 day. Each session it holds up (solid or
 * careless) moves it out to 3, 7, then 21 days. Solid twice in a row retires it (null).
 * `history` is the Idea's earlier outcomes, oldest first.
 */
export function nextReturn(history: readonly PracticeOutcome[], outcome: PracticeOutcome, at: IsoDate): IsoDate | null {
	if (outcome === "solid" && history.at(-1) === "solid") return null;
	const outcomes = [...history, outcome];
	let held = 0;
	while (held < outcomes.length && outcomes[outcomes.length - 1 - held] !== "missed") held++;
	return addDays(at, RETURN_DAYS[Math.min(held, RETURN_DAYS.length - 1)]!);
}

/** The local calendar date of `time`. */
export function isoDate(time: Date): IsoDate {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}` as IsoDate;
}

export function addDays(date: IsoDate, days: number): IsoDate {
	return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10) as IsoDate;
}

/** Ideas match by proposition ID, or by label text ignoring case and spacing. */
export function ideaKey(idea: IdeaId): string {
	return idea.kind === "proposition" ? `p:${idea.id}` : `l:${idea.text.trim().replace(/\s+/g, " ").toLowerCase()}`;
}

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).transform(s => s as IsoDate);
const ideaSchema = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal("proposition"), id: z.string().min(1) }),
	z.strictObject({ kind: z.literal("label"), text: z.string().min(1) }),
]);
const entrySchema = z.strictObject({
	idea: ideaSchema,
	name: z.string(),
	topic: z.string().refine(TOPICS.isTopicId, "unknown topic"),
	outcome: z.enum(["solid", "missed", "careless"]),
	at: isoDateSchema,
	nextReturn: isoDateSchema.nullable(),
	learnNext: z.literal(true).optional(),
});
const fileSchema = z.strictObject({
	version: z.literal(1),
	recaps: z.array(z.strictObject({ session: z.string().min(1), at: isoDateSchema, entries: z.array(entrySchema) })),
});
type RecordFile = { version: 1; recaps: Recap[] };

export const RECORD_FILE = "practice-record.json";

/** Every Recap written so far, oldest first. A missing file is an empty record. */
export function readRecaps(directory: string): readonly Recap[] {
	return readFile(path.join(directory, RECORD_FILE)).recaps;
}

function readFile(file: string): RecordFile {
	let raw: string;
	try { raw = fs.readFileSync(file, "utf8"); }
	catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, recaps: [] }; throw error; }
	return fileSchema.parse(JSON.parse(raw)) as RecordFile;
}

/**
 * Write a session's Recap to the Practice Record, once. A session that already has a
 * Recap keeps it: the call returns the stored Recap and writes nothing. Synchronous, so
 * no other write can land between the read and the rename.
 */
export function writeRecap(directory: string, session: string, ideas: readonly RecapIdea[], today: IsoDate): { recap: Recap; written: boolean } {
	const file = path.join(directory, RECORD_FILE);
	const record = readFile(file);
	const existing = record.recaps.find(r => r.session === session);
	if (existing) return { recap: existing, written: false };
	const earlier = record.recaps.flatMap(r => r.entries);
	const entries = ideas.map((item): RecapEntry => {
		const key = ideaKey(item.idea);
		const history = earlier.filter(e => ideaKey(e.idea) === key).map(e => e.outcome);
		const { outcome, learnNext } = routeMisses(item.misses);
		return {
			idea: item.idea, name: item.name, topic: item.topic, outcome, at: today,
			nextReturn: nextReturn(history, outcome, today), ...(learnNext ? { learnNext: true as const } : {}),
		};
	});
	const recap: Recap = { session, at: today, entries };
	fs.mkdirSync(directory, { recursive: true });
	const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
	fs.writeFileSync(temp, JSON.stringify({ version: 1, recaps: [...record.recaps, recap] }, null, "\t"));
	fs.renameSync(temp, file);
	return { recap, written: true };
}
