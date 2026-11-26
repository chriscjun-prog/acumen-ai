import { ideaKey, type IsoDate, type PracticeRecordEntry, type Recap } from "./practice-record.ts";
import { TOPICS, type TopicId } from "./topics.ts";

interface TopicProgress { lastPracticed: IsoDate; toRevisit: number }

const DAY_MS = 86_400_000;

/** An Idea counts once, under the Topic of its latest entry, and only when that entry's return date has arrived. */
function topicProgress(recaps: readonly Recap[], today: IsoDate): ReadonlyMap<TopicId, TopicProgress> {
	const latest = new Map<string, PracticeRecordEntry>();
	const progress = new Map<TopicId, TopicProgress>();
	for (const entry of recaps.flatMap(r => r.entries)) {
		latest.set(ideaKey(entry.idea), entry);
		const topic = progress.get(entry.topic);
		if (!topic) progress.set(entry.topic, { lastPracticed: entry.at, toRevisit: 0 });
		else if (entry.at > topic.lastPracticed) topic.lastPracticed = entry.at;
	}
	for (const entry of latest.values()) if (entry.nextReturn !== null && entry.nextReturn <= today) progress.get(entry.topic)!.toRevisit++;
	return progress;
}

function practicedAgo(last: IsoDate, today: IsoDate): string {
	const days = Math.max(0, Math.round((Date.parse(today) - Date.parse(last)) / DAY_MS));
	return days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}

function progressLine(progress: TopicProgress | undefined, today: IsoDate): string {
	if (!progress) return "Not practiced yet";
	const n = progress.toRevisit;
	const revisit = n === 0 ? "Nothing to revisit" : `${n} ${n === 1 ? "Idea" : "Ideas"} to revisit`;
	return `${revisit} · last practiced ${practicedAgo(progress.lastPracticed, today)}`;
}

/** The progress line under each Topic card the host asks about. */
export function progressLines(recaps: readonly Recap[], topicIds: readonly string[], today: IsoDate): Record<string, string> {
	const progress = topicProgress(recaps, today);
	return Object.fromEntries(topicIds.filter(TOPICS.isTopicId).map(id => [id, progressLine(progress.get(id), today)]));
}
