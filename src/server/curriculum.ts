/**
 * The development curriculum loader. Until the content server delivers the
 * Curriculum Graph per account (ROADMAP step 21), the server writes it into
 * the student's Knowledge Graph at start, from the content checkout in
 * LH_CONTENT_DIR. Plugins cannot write the graph, so this is core (ADR 0002).
 *
 * Each Idea becomes one proposition whose only source is the curriculum.
 * An Idea already in the graph is left alone, so a rerun writes nothing and
 * the provenance that marks an Idea as taught survives.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import type { GraphNode } from "../core/contracts.ts";
import type { GraphStore } from "../core/ports.ts";
import { CURRICULUM_SOURCE_ID } from "../core/session-clusters.ts";

const CURRICULUM_FILE = path.join("curriculum", "curriculum.json");
const CURRICULUM_SOURCE_LABEL = "IB curriculum";

type Proposition = Pick<GraphNode, "id" | "name" | "statement">;

// The content repo's Idea ID rule. With no underscore, an Idea ID never collides with a minted `n_` proposition or an `arg_` chain.
const IDEA_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const blank = (value: unknown) => typeof value !== "string" || !value.trim();

function propositions(raw: unknown): Proposition[] {
	const ideas = (raw as { ideas?: unknown } | null)?.ideas;
	if (!Array.isArray(ideas)) throw new Error(`${CURRICULUM_FILE}: ideas must be a list`);
	const problems: string[] = [], seen = new Set<string>();
	for (const [index, idea] of ideas.entries()) {
		const { id, name, statement } = (idea ?? {}) as Partial<Record<keyof Proposition, unknown>>;
		if (typeof id !== "string" || !IDEA_ID.test(id) || id.length > 40) {
			problems.push(`idea #${index + 1}: id must be kebab-case, at most 40 characters`);
			continue;
		}
		if (seen.has(id)) problems.push(`idea ${id}: duplicate id`);
		seen.add(id);
		if (blank(name) || blank(statement)) problems.push(`idea ${id}: needs a name and a statement`);
	}
	if (problems.length) throw new Error(`${CURRICULUM_FILE}: ${problems.join("; ")}`);
	return ideas.map(({ id, name, statement }: Proposition) => ({ id, name, statement }));
}

type CurriculumGraph = Pick<GraphStore, "readNodes" | "appendNode" | "readSources" | "upsertSource">;

/** Write every Idea in `<contentDirectory>/curriculum/curriculum.json` that the graph lacks. Throws, writing nothing, on an unreadable or invalid file. */
export function deliverCurriculum(contentDirectory: string, graph: CurriculumGraph, now = new Date()): { ideas: number; added: number } {
	const started = performance.now();
	const ideas = propositions(JSON.parse(fs.readFileSync(path.join(contentDirectory, CURRICULUM_FILE), "utf8")));
	const createdAt = now.toISOString();
	if (!graph.readSources().some((source) => source.id === CURRICULUM_SOURCE_ID)) {
		graph.upsertSource({ id: CURRICULUM_SOURCE_ID, filePath: CURRICULUM_SOURCE_LABEL, importedAt: createdAt });
	}
	const existing = new Set(graph.readNodes().map((node) => node.id));
	const missing = ideas.filter((idea) => !existing.has(idea.id));
	for (const idea of missing) {
		graph.appendNode({ ...idea, aliases: [], createdAt, provenance: [{ chatId: CURRICULUM_SOURCE_ID, messageId: "" }] });
	}
	console.info(`[curriculum] ${ideas.length} Ideas in ${contentDirectory}: ${missing.length} added to the Knowledge Graph in ${Math.round(performance.now() - started)} ms`);
	return { ideas: ideas.length, added: missing.length };
}
