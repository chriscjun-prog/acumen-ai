import * as fs from "node:fs";
import * as path from "node:path";
import * as z from "zod";
import "./zod-messages.ts";
import type { Curriculum } from "./curriculum.ts";
import type { IdeaId } from "./practice-record.ts";
import { TOPICS, type LevelId, type TopicId } from "./topics.ts";

export type NumericUnit = "$" | "%" | "x" | "years" | "none";
/** One labeled value that code checks a student's answer against, within `tolerance`. */
export interface NumericAnswer {
	readonly label: string;
	readonly value: number;
	readonly unit: NumericUnit;
	readonly tolerance: number;
}
export type NumericAnswers = readonly [NumericAnswer, ...NumericAnswer[]];
export interface RubricPoint { readonly point: string; readonly required: boolean }
export interface WrongAnswer { readonly answer: string; readonly why: string }
export interface BankSource {
	readonly card: number;
	readonly fundamentals: boolean;
	readonly reported: readonly string[];
	readonly round: string | null;
}
export type DraftedField = "kind" | "rubric" | "commonWrongAnswers" | "numeric";
export interface BankReview {
	readonly status: "draft" | "approved" | "needs-fix";
	readonly drafted: readonly DraftedField[];
	readonly reviewer: string | null;
	readonly notes: string;
}
interface BankItemFields {
	readonly id: string;
	readonly topic: TopicId;
	readonly level: LevelId;
	readonly question: string;
	readonly modelAnswer: string;
	readonly rubric: readonly RubricPoint[];
	readonly commonWrongAnswers: readonly WrongAnswer[];
	/** The Curriculum Graph Ideas it tests, the main one first. */
	readonly ideas: readonly [IdeaId, ...IdeaId[]];
	readonly source: BankSource;
	readonly review: BankReview;
}
/**
 * One Question Bank item, in the content repo's format. A numeric item always
 * has numeric answers and a conceptual item never does. A walkthrough item may
 * carry them for the numbers it walks through.
 */
export type BankItem =
	| (BankItemFields & { readonly kind: "conceptual"; readonly numeric: null })
	| (BankItemFields & { readonly kind: "numeric"; readonly numeric: NumericAnswers })
	| (BankItemFields & { readonly kind: "walkthrough"; readonly numeric: NumericAnswers | null });

export interface BankReject {
	readonly file: string;
	readonly line: number;
	/** The item's `id`, or null when the line has none. */
	readonly id: string | null;
	readonly errors: readonly string[];
}
export interface Bank { readonly items: readonly BankItem[]; readonly rejects: readonly BankReject[] }
export const EMPTY_BANK: Bank = { items: [], rejects: [] };

const text = z.string().regex(/\S/, "must not be blank");
const numericAnswer = z.strictObject({
	label: text,
	value: z.number(),
	unit: z.enum(["$", "%", "x", "years", "none"]),
	tolerance: z.number().min(0),
});
const numericAnswers = z.array(numericAnswer).min(1, "needs at least one numeric answer")
	.transform(answers => answers as [NumericAnswer, ...NumericAnswer[]]);
const fields = {
	id: text,
	topic: z.custom<TopicId>(TOPICS.isTopicId, "unknown topic"),
	level: z.custom<LevelId>(TOPICS.isLevelId, "unknown level"),
	question: text,
	modelAnswer: text,
	rubric: z.array(z.strictObject({ point: text, required: z.boolean() })),
	commonWrongAnswers: z.array(z.strictObject({ answer: text, why: text })),
	ideas: z.array(text).min(1, "needs at least one Idea").transform(ideas => ideas as [IdeaId, ...IdeaId[]]),
	source: z.strictObject({ card: z.int(), fundamentals: z.boolean(), reported: z.array(text), round: text.nullable() }),
	review: z.strictObject({
		status: z.enum(["draft", "approved", "needs-fix"]),
		drafted: z.array(z.enum(["kind", "rubric", "commonWrongAnswers", "numeric"])),
		reviewer: text.nullable(),
		notes: z.string(),
	}),
};
const ID_PREFIX: Readonly<Record<string, string>> = {
	accounting: "acc", "ev-equity": "eve", valuation: "val", dcf: "dcf",
	"merger-model": "mrg", lbo: "lbo", restructuring: "rst", market: "mkt", "tech-banking": "tec",
};
const idPattern = new Map(TOPICS.topics.map(topic => {
	const prefix = ID_PREFIX[topic.id];
	if (!prefix) throw new Error(`No item ID prefix for Topic ${topic.id}`);
	return [topic.id, new RegExp(`^${prefix}-\\d+$`)];
}));
const bankItem: z.ZodType<BankItem> = z.discriminatedUnion("kind", [
	z.strictObject({ ...fields, kind: z.literal("conceptual"), numeric: z.null("must be null on a conceptual item") }),
	z.strictObject({ ...fields, kind: z.literal("numeric"), numeric: numericAnswers }),
	z.strictObject({ ...fields, kind: z.literal("walkthrough"), numeric: numericAnswers.nullable() }),
], { error: "kind must be conceptual, numeric or walkthrough" }).superRefine((item, ctx) => {
	const prefix = ID_PREFIX[item.topic];
	if (!idPattern.get(item.topic)!.test(item.id)) ctx.addIssue({ code: "custom", path: ["id"], message: `must be ${prefix}- and a number, such as ${prefix}-0003` });
	if (item.review.status !== "approved") return;
	if (!item.review.reviewer) ctx.addIssue({ code: "custom", path: ["review", "reviewer"], message: "an approved item needs a reviewer" });
	if (!item.rubric.length) ctx.addIssue({ code: "custom", path: ["rubric"], message: "an approved item needs a rubric" });
});

/**
 * Load `<contentDirectory>/bank/<topic>.jsonl` for every Topic. Each invalid
 * line becomes a reject naming its file, line and item ID; loading carries on.
 * An item tagged with an Idea the curriculum lacks is invalid.
 * Throws only when a Topic's file cannot be read.
 */
export function loadBank(contentDirectory: string, curriculum: Curriculum): Bank {
	const items: BankItem[] = [], rejects: BankReject[] = [];
	const firstSeen = new Map<string, string>();
	for (const topic of TOPICS.topics) {
		const file = `${topic.id}.jsonl`;
		const lines = fs.readFileSync(path.join(contentDirectory, "bank", file), "utf8").split("\n");
		lines.forEach((raw, index) => {
			if (!raw.trim()) return;
			const line = index + 1;
			let value: unknown;
			try { value = JSON.parse(raw); }
			catch (error) {
				rejects.push({ file, line, id: null, errors: [`not valid JSON (${(error as Error).message})`] });
				return;
			}
			const id = value && typeof value === "object" && "id" in value && typeof value.id === "string" ? value.id : null;
			const result = bankItem.safeParse(value);
			const errors = result.success ? [] : result.error.issues.map(i => `${i.path.join(".") || "item"}: ${i.message}`);
			if (result.success && result.data.topic !== topic.id) errors.push(`topic is ${result.data.topic}, but the item is in ${file}`);
			if (result.success) for (const idea of result.data.ideas) if (!curriculum.isIdeaId(idea)) errors.push(`ideas: unknown Idea ${idea}`);
			if (id !== null) {
				const first = firstSeen.get(id);
				if (first) errors.push(`duplicate id, first seen at ${first}`);
				else firstSeen.set(id, `${file}:${line}`);
			}
			if (result.success && !errors.length) items.push(result.data);
			else rejects.push({ file, line, id, errors });
		});
	}
	return { items, rejects };
}
