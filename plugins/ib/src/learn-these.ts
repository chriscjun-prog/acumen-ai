import type { Recap, RecapEntry } from "./practice-record.ts";
import type { Topic, TopicId } from "./topics.ts";

export interface LearnThese {
	readonly topic: Topic;
	readonly ideas: readonly Pick<RecapEntry, "idea" | "name">[];
}

export function learnThese(recap: Recap, sessionTopic: TopicId | undefined, topics: readonly Topic[]): LearnThese[] {
	const next = recap.entries.filter(e => e.learnNext);
	return topics.flatMap(topic => {
		const ideas = next.filter(e => (sessionTopic ?? e.topic) === topic.id).map(({ idea, name }) => ({ idea, name }));
		return ideas.length ? [{ topic, ideas }] : [];
	});
}

export function learnTheseDraft({ topic, ideas }: LearnThese): { topic: string; goal?: string; propositions?: string[] } {
	const propositions = ideas.flatMap(({ idea }) => idea.kind === "proposition" ? [idea.id] : []);
	const goal = ideas.flatMap(({ idea }) => idea.kind === "label" ? [idea.text] : []).join("; ");
	return { topic: topic.id, ...(goal ? { goal } : {}), ...(propositions.length ? { propositions } : {}) };
}
