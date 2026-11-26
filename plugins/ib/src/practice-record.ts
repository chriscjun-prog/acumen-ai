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

export const MISS_CLASSES = ["cue", "discrimination", "execution", "careless", "structural"] as const;
export type MissClass = (typeof MISS_CLASSES)[number];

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
	readonly idea: IdeaId;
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
