import type { PracticeRoundSummary } from "learnharness-plugin-api";
import type { Curriculum, Subtopic } from "./curriculum.ts";
import { roundSummary } from "./deck.ts";
import { localIsoDate, type RecordStore, type RoundSummary } from "./practice-record.ts";
import { TOPICS } from "./topics.ts";

export interface RoundSummaryHost {
	readonly record: RecordStore;
	readonly curriculum: Pick<Curriculum, "subtopics" | "ideas">;
	now?: () => Date;
}

const lists = ({ improved, revisit }: Pick<RoundSummary, "improved" | "revisit">) => JSON.stringify({ improved, revisit });

/**
 * Write the session's round summary from its answers (DECISIONS, Round
 * summary). Nothing is written when it matches the one last written, or
 * when the session has nothing to show yet. Returns whether it wrote.
 */
export function writeRoundSummary(host: RoundSummaryHost, session: string): boolean {
	const record = host.record.read();
	const summary = roundSummary(session, record.answers, host.curriculum);
	const last = record.summaries.find(s => s.session === session) ?? { improved: [], revisit: [] };
	if (lists(summary) === lists(last)) return false;
	host.record.append({ summary: { session, day: localIsoDate(host.now?.() ?? new Date()), ...summary } });
	return true;
}

/** The session's last round summary as students see it: Subtopics by label, and what each Learn this attaches. */
export function roundSummaryView(host: Pick<RoundSummaryHost, "record" | "curriculum">, session: string): PracticeRoundSummary | null {
	const summary = host.record.read().summaries.find(s => s.session === session);
	if (!summary) return null;
	const subtopics = new Map<string, Subtopic>(host.curriculum.subtopics.map(subtopic => [subtopic.id, subtopic]));
	const label = (subtopic: Subtopic) => `${TOPICS.topics.find(topic => topic.id === subtopic.topic)?.label ?? subtopic.topic} · ${subtopic.label}`;
	return {
		improved: summary.improved.flatMap(id => { const subtopic = subtopics.get(id); return subtopic ? [label(subtopic)] : []; }),
		revisit: summary.revisit.flatMap(({ subtopic: id, ideas }) => {
			const subtopic = subtopics.get(id);
			return subtopic ? [{ label: label(subtopic), learn: { topic: subtopic.topic, propositions: [...ideas] } }] : [];
		}),
	};
}
