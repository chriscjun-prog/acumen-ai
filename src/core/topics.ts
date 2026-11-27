import topicsJson from "../../content/topics.json";
import type { GraphChain, GraphNode, TopicId } from "./contracts.ts";

export interface Topic {
	readonly id: TopicId;
	readonly label: string;
}

export const TOPICS: readonly Topic[] = topicsJson.topics.map((t) => ({ id: t.id as TopicId, label: t.label }));

export function findTopic(id: unknown): Topic | undefined {
	return TOPICS.find((t) => t.id === id);
}

/** The ideas a Topic's own sessions taught: propositions one of `topicSessions` contributed to, and the chains made only of them. The Curriculum Graph is never a session, so it never counts. */
export function taughtInTopic(graph: { propositions: readonly GraphNode[]; chains: readonly GraphChain[] }, topicSessions: ReadonlySet<string>): { propositions: GraphNode[]; chains: GraphChain[] } {
	const propositions = graph.propositions.filter((node) => node.provenance.some((point) => topicSessions.has(point.chatId)));
	const kept = new Set(propositions.map((node) => node.id));
	const chains = graph.chains.filter((chain) => kept.has(chain.conclusion) && chain.premises.every((id) => kept.has(id)));
	return { propositions, chains };
}
