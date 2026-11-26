import type { Topic, TopicId } from "./topics.ts";

export const SWITCH_TOOL = "offer_topic_switch";

/** What the Switch card shows: the tool result's details. `goal` is the student's latest message. */
export interface SwitchOffer {
	readonly from: Topic;
	readonly to: Topic;
	readonly goal: string;
}

const topic = (value: unknown): Topic | undefined => {
	const t = value as Partial<Topic> | null;
	return t && typeof t.id === "string" && typeof t.label === "string" ? { id: t.id as TopicId, label: t.label } : undefined;
};

/** Read saved tool details; anything else renders no card. */
export function readSwitchOffer(value: unknown): SwitchOffer | undefined {
	const v = value as Record<string, unknown> | null;
	const from = topic(v?.from), to = topic(v?.to);
	return from && to && typeof v?.goal === "string" ? { from, to, goal: v.goal } : undefined;
}
