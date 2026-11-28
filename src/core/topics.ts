import topicsJson from "../../content/topics.json";
import type { GraphChain, GraphNode, LevelId, TopicId } from "./contracts.ts";

export interface Topic {
	readonly id: TopicId;
	readonly label: string;
}

export const TOPICS: readonly Topic[] = topicsJson.topics.map((t) => ({ id: t.id as TopicId, label: t.label }));

export function findTopic(id: unknown): Topic | undefined {
	return TOPICS.find((t) => t.id === id);
}

export interface Level {
	readonly id: LevelId;
	readonly label: string;
}

/** Easiest first. */
export const LEVELS: readonly Level[] = topicsJson.levels.map((l) => ({ id: l.id as LevelId, label: l.label }));

export function findLevel(id: unknown): Level | undefined {
	return LEVELS.find((l) => l.id === id);
}

export function taughtInTopic(graph: { propositions: readonly GraphNode[]; chains: readonly GraphChain[] }, topicSessions: ReadonlySet<string>): { propositions: GraphNode[]; chains: GraphChain[] } {
	const propositions = graph.propositions.filter((node) => node.provenance.some((point) => topicSessions.has(point.chatId)));
	const kept = new Set(propositions.map((node) => node.id));
	const chains = graph.chains.filter((chain) => kept.has(chain.conclusion) && chain.premises.every((id) => kept.has(id)));
	return { propositions, chains };
}
