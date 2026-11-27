import * as fs from "node:fs";
import * as path from "node:path";
import * as z from "zod";
import "./zod-messages.ts";
import { TOPICS, type TopicId } from "./topics.ts";

/** A Subtopic's permanent ID, `<topic>.<slug>`, such as `accounting.working-capital`. */
export type SubtopicId = string & { readonly __brand: "SubtopicId" };
/** A Curriculum Graph Idea's permanent ID, such as `wc-cash-direction`. It is also the Idea's proposition ID in the Knowledge Graph. */
export type IdeaId = string & { readonly __brand: "IdeaId" };

export interface Subtopic {
	readonly id: SubtopicId;
	readonly topic: TopicId;
	/** What students see, after the Topic: "Accounting · Working capital". */
	readonly label: string;
}
export interface Idea {
	readonly id: IdeaId;
	readonly subtopic: SubtopicId;
	/** A short label for authors. Students never see Ideas. */
	readonly name: string;
	readonly statement: string;
	/** Direct prerequisites: the Ideas a student needs first. */
	readonly prereqs: readonly IdeaId[];
}
/** The Curriculum Graph, in the content repo's format (its README, "Curriculum Graph format"). */
export interface Curriculum {
	/** Bumps with each numbered changelog (ADR 0002). Zero when no curriculum is loaded. */
	readonly version: number;
	/** In teaching order, a handful per Topic. */
	readonly subtopics: readonly Subtopic[];
	readonly ideas: readonly Idea[];
	isIdeaId(value: unknown): value is IdeaId;
}
export const EMPTY_CURRICULUM: Curriculum = { version: 0, subtopics: [], ideas: [], isIdeaId: (_value): _value is IdeaId => false };

export const CURRICULUM_FILE = path.join("curriculum", "curriculum.json");

const SLUG = "[a-z0-9]+(?:-[a-z0-9]+)*";
const text = z.string().regex(/\S/, "must not be blank");
const file = z.strictObject({
	version: z.int().min(1),
	subtopics: z.array(z.strictObject({
		id: z.string().regex(new RegExp(`^${SLUG}\\.${SLUG}$`), "must be <topic>.<slug>"),
		topic: z.string(),
		label: text,
	})),
	ideas: z.array(z.strictObject({
		id: z.string().regex(new RegExp(`^${SLUG}$`), "must be kebab-case").max(40),
		subtopic: z.string(),
		name: text,
		statement: text,
		prereqs: z.array(z.string()),
	})),
});

/** Parse the curriculum file. Throws one error that lists every problem, naming the ID of each unknown Topic, Subtopic or Idea. */
export function parseCurriculum(raw: unknown): Curriculum {
	const result = file.safeParse(raw);
	if (!result.success) throw new Error(`${CURRICULUM_FILE}: ${result.error.issues.map(i => `${i.path.join(".") || "file"}: ${i.message}`).join("; ")}`);
	const { version, subtopics, ideas } = result.data;
	const problems: string[] = [];
	const subtopicIds = new Set<string>(), ideaIds = new Set<string>();
	for (const s of subtopics) {
		if (subtopicIds.has(s.id)) problems.push(`subtopic ${s.id}: duplicate id`);
		subtopicIds.add(s.id);
		if (!TOPICS.isTopicId(s.topic)) problems.push(`subtopic ${s.id}: unknown Topic ${s.topic}`);
	}
	for (const i of ideas) {
		if (ideaIds.has(i.id)) problems.push(`idea ${i.id}: duplicate id`);
		ideaIds.add(i.id);
		if (!subtopicIds.has(i.subtopic)) problems.push(`idea ${i.id}: unknown Subtopic ${i.subtopic}`);
	}
	for (const i of ideas) for (const p of i.prereqs) if (!ideaIds.has(p)) problems.push(`idea ${i.id}: unknown prerequisite Idea ${p}`);
	if (problems.length) throw new Error(`${CURRICULUM_FILE}: ${problems.join("; ")}`);
	return {
		version,
		subtopics: subtopics.map(s => ({ id: s.id as SubtopicId, topic: s.topic as TopicId, label: s.label })),
		ideas: ideas.map(i => ({ id: i.id as IdeaId, subtopic: i.subtopic as SubtopicId, name: i.name, statement: i.statement, prereqs: i.prereqs as IdeaId[] })),
		isIdeaId: (value): value is IdeaId => typeof value === "string" && ideaIds.has(value),
	};
}

/** Load `<contentDirectory>/curriculum/curriculum.json`. Throws when it cannot be read or is invalid. */
export function loadCurriculum(contentDirectory: string): Curriculum {
	return parseCurriculum(JSON.parse(fs.readFileSync(path.join(contentDirectory, CURRICULUM_FILE), "utf8")));
}
