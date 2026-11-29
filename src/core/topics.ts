import topicsJson from "../../content/topics.json";
import type { LevelId, TopicId } from "./contracts.ts";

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

export const LEVELS: readonly Level[] = topicsJson.levels.map((l) => ({ id: l.id as LevelId, label: l.label }));

export function findLevel(id: unknown): Level | undefined {
	return LEVELS.find((l) => l.id === id);
}
