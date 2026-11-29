import type { PluginLearningData, PracticeRoundSummary } from "learnharness-plugin-api";
import type { Curriculum, Subtopic } from "./curriculum.ts";
import { roundSummary } from "./deck.ts";
import { localIsoDate, type RecordStore } from "./practice-record.ts";
import { TOPICS } from "./topics.ts";

export interface RoundSummaryHost {
	readonly record: RecordStore;
	readonly curriculum: Pick<Curriculum, "subtopics" | "ideas">;
	now?: () => Date;
}

export function writeRoundSummary(host: RoundSummaryHost, session: string): boolean {
	const record = host.record.read();
	const { improved, revisit } = roundSummary(session, record.answers, host.curriculum);
	const lists = { improved, revisit: revisit.map(r => r.subtopic) };
	const current = record.currentSummaries.find(s => s.session === session);
	const unchanged = !!current && JSON.stringify([current.improved, current.revisit]) === JSON.stringify([lists.improved, lists.revisit]);
	const empty = !current && !improved.length && !revisit.length;
	if (unchanged || empty) return false;
	host.record.append({ summary: { session, day: localIsoDate(host.now?.() ?? new Date()), ...lists } });
	return true;
}

export function roundSummaryView(host: Pick<RoundSummaryHost, "record" | "curriculum">, session: string): PracticeRoundSummary | null {
	const record = host.record.read();
	const summary = record.currentSummaries.find(s => s.session === session);
	if (!summary) return null;
	const subtopics = new Map<string, Subtopic>(host.curriculum.subtopics.map(subtopic => [subtopic.id, subtopic]));
	const gaps = new Map<string, readonly string[]>(roundSummary(session, record.answers, host.curriculum).revisit.map(r => [r.subtopic, r.ideas]));
	const label = (subtopic: Subtopic) => `${TOPICS.topics.find(topic => topic.id === subtopic.topic)!.label} · ${subtopic.label}`;
	return {
		improved: summary.improved.flatMap(id => { const subtopic = subtopics.get(id); return subtopic ? [label(subtopic)] : []; }),
		revisit: summary.revisit.flatMap(id => {
			const subtopic = subtopics.get(id);
			const ideas = gaps.get(id);
			return subtopic && ideas ? [{ topic: subtopic.topic, propositions: [...ideas], label: label(subtopic) }] : [];
		}),
	};
}

/**
 * When the learner opens Home or starts a session, every card session left
 * open gets its round summary (owner follow-up 3) and stays open. There is
 * no timer and no model call.
 */
export function summarizeLeftOpen(host: RoundSummaryHost & { readonly learning: Pick<PluginLearningData, "listSessions"> }, event: { readonly type: string; readonly chatId?: string }): void {
	if (event.type !== "home-opened" && event.type !== "chat-created") return;
	const started = event.type === "chat-created" ? event.chatId : undefined;
	for (const session of host.learning.listSessions()) {
		if (session.kind !== "practice" || session.cardProgress === undefined || session.endedAt || session.busy || session.id === started) continue;
		try { writeRoundSummary(host, session.id); }
		catch (error) { console.warn(`[ib] The round summary for ${session.id} could not be written:`, error); }
	}
}
