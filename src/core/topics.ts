import topicsJson from "../../content/topics.json";
import type { TopicId } from "./contracts.ts";

export interface Topic {
	readonly id: TopicId;
	readonly label: string;
}

/** The Topics in home-page order, from content/topics.json. */
export const TOPICS: readonly Topic[] = topicsJson.topics.map((t) => ({ id: t.id as TopicId, label: t.label }));

/** The Topic with this ID, or undefined for anything else. */
export function findTopic(id: unknown): Topic | undefined {
	return TOPICS.find((t) => t.id === id);
}
