import type { PracticeRoundSummary } from "learnharness-plugin-api";
import type { Curriculum, Subtopic } from "./curriculum.ts";
import { roundSummary } from "./deck.ts";
import { localIsoDate, type RecordStore } from "./practice-record.ts";
import { TOPICS } from "./topics.ts";

export interface RoundSummaryHost {
	readonly record: RecordStore;
	readonly curriculum: Pick<Curriculum, "subtopics" | "ideas">;
	now?: () => Date;
}

/**
 * Write the session's round summary from its answers (DECISIONS, Round
 * summary). Nothing is written while the last one written still holds, with
 * no answer since and the same lists, or while the session has nothing to
 * show. Returns whether it wrote.
 */
export function writeRoundSummary(host: RoundSummaryHost, session: string): boolean {
	const record = host.record.read();
	const { improved, revisit } = roundSummary(session, record.answers, host.curriculum);
	const lists = { improved, revisit: revisit.map(r => r.subtopic) };
	const current = record.summaries.find(s => s.session === session);
	if (current ? JSON.stringify([current.improved, current.revisit]) === JSON.stringify([lists.improved, lists.revisit]) : !improved.length && !revisit.length) return false;
	host.record.append({ summary: { session, day: localIsoDate(host.now?.() ?? new Date()), ...lists } });
	return true;
}

/** The session's round summary as students see it, while it still holds: Subtopics by label, and the Ideas each Learn this attaches. */
export function roundSummaryView(host: Pick<RoundSummaryHost, "record" | "curriculum">, session: string): PracticeRoundSummary | null {
	const record = host.record.read();
	const summary = record.summaries.find(s => s.session === session);
	if (!summary) return null;
	const subtopics = new Map<string, Subtopic>(host.curriculum.subtopics.map(subtopic => [subtopic.id, subtopic]));
	const gaps = new Map<string, readonly string[]>(roundSummary(session, record.answers, host.curriculum).revisit.map(r => [r.subtopic, r.ideas]));
	const label = (subtopic: Subtopic) => `${TOPICS.topics.find(topic => topic.id === subtopic.topic)!.label} · ${subtopic.label}`;
	return {
		improved: summary.improved.flatMap(id => { const subtopic = subtopics.get(id); return subtopic ? [label(subtopic)] : []; }),
		revisit: summary.revisit.flatMap(id => {
			const subtopic = subtopics.get(id);
			return subtopic ? [{ label: label(subtopic), learn: { topic: subtopic.topic, propositions: [...(gaps.get(id) ?? [])] } }] : [];
		}),
	};
}
