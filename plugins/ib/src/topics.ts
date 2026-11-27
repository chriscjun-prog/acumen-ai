import * as z from "zod";
import "./zod-messages.ts";
import topicsJson from "../../../content/topics.json";

/** A Topic ID from `content/topics.json`, such as `accounting`. Permanent. */
export type TopicId = string & { readonly __brand: "TopicId" };
/** A Level ID from `content/topics.json`: `basic` or `advanced`. Permanent. */
export type LevelId = string & { readonly __brand: "LevelId" };

export interface Topic { readonly id: TopicId; readonly label: string }
export interface Level { readonly id: LevelId; readonly label: string }
export interface Topics {
	/** In home-page order. */
	readonly topics: readonly Topic[];
	readonly levels: readonly Level[];
	isTopicId(value: unknown): value is TopicId;
	isLevelId(value: unknown): value is LevelId;
}

const entry = z.strictObject({ id: z.string().regex(/^[a-z][a-z0-9-]*$/), label: z.string().regex(/\S/, "must not be blank") });
const config = z.strictObject({ version: z.literal(1), levels: z.array(entry).min(1), topics: z.array(entry).min(1) });

function uniqueIds(entries: readonly { id: string }[], kind: string): ReadonlySet<string> {
	const ids = new Set(entries.map(e => e.id));
	if (ids.size !== entries.length) throw new Error(`topics.json has a duplicate ${kind} ID`);
	return ids;
}

/** Parse `content/topics.json`. Throws on any invalid or duplicate entry. */
export function parseTopics(raw: unknown): Topics {
	const parsed = config.parse(raw);
	const topicIds = uniqueIds(parsed.topics, "topic"), levelIds = uniqueIds(parsed.levels, "level");
	return {
		topics: parsed.topics.map(t => ({ id: t.id as TopicId, label: t.label })),
		levels: parsed.levels.map(l => ({ id: l.id as LevelId, label: l.label })),
		isTopicId: (value): value is TopicId => typeof value === "string" && topicIds.has(value),
		isLevelId: (value): value is LevelId => typeof value === "string" && levelIds.has(value),
	};
}

/** The app's Topics, bundled from `content/topics.json` at build time. */
export const TOPICS: Topics = parseTopics(topicsJson);

export type LevelLabel = "Easy" | "Medium" | "Hard";
/** Until the bank is re-leveled (BUILD-PLAN CG2), basic reads as Easy and advanced as Medium. */
const LEVEL_LABELS: Readonly<Record<string, LevelLabel>> = { easy: "Easy", medium: "Medium", hard: "Hard", basic: "Easy", advanced: "Medium" };

/** A Level as the student sees it, the one place a Level ID becomes a label. */
export function levelLabel(level: LevelId): LevelLabel {
	const label = LEVEL_LABELS[level];
	if (!label) throw new Error(`No student-facing label for Level ${level}`);
	return label;
}
