import { createHash } from "node:crypto";
import type { BankItem } from "./bank.ts";
import type { Curriculum } from "./curriculum.ts";
import { labelIdea, type IdeaId } from "./practice-record.ts";
import type { LevelId, TopicId } from "./topics.ts";

export interface Placement {
	readonly topic: TopicId;
	readonly level: LevelId;
	/** Up to three Curriculum Graph Ideas, best first, or one written label when none matched. */
	readonly ideas: readonly [IdeaId, ...IdeaId[]];
}

/** A pasted question's placement, or null when no bank question shares a word with it. */
export type QuestionMatcher = (question: string) => Placement | null;

export interface MatcherContent {
	readonly bank: { readonly items: readonly Pick<BankItem, "question" | "topic" | "level" | "ideas">[] };
	readonly curriculum: Pick<Curriculum, "ideas" | "subtopics">;
}

const STOP = new Set(("a an the and or of to in on for with by at from as is are was were be been being it its this that these those what which who whom how why when where "
	+ "do does did can could would should will shall may might must you your we our they their he she his her i me my if then than so not no yes into over under about between "
	+ "through during before after above below up down out off again further once there here all any both each few more most other some such only own same too very just also "
	+ "vs versus per walk explain describe tell give list name define difference differences").split(" "));

function stem(word: string): string {
	if (word.length > 5 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
	if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3);
	if (word.length > 4 && word.endsWith("ed")) return word.slice(0, -2);
	if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
	return word;
}

export const words = (text: string): string[] =>
	(text.toLowerCase().match(/[a-z0-9]+(?:[&'][a-z0-9]+)*/g) ?? []).filter(word => !STOP.has(word) && !/^\d+$/.test(word)).map(stem);

function terms(text: string): string[] {
	const each = words(text);
	return [...each, ...each.slice(1).map((word, i) => `${each[i]} ${word}`)];
}

const K1 = 1.2, B = 0.75;
function bm25(docs: readonly string[][]) {
	const df = new Map<string, number>();
	for (const doc of docs) for (const term of new Set(doc)) df.set(term, (df.get(term) ?? 0) + 1);
	const idf = (term: string) => { const n = df.get(term); return n ? Math.log(1 + (docs.length - n + 0.5) / (n + 0.5)) : 0; };
	const average = docs.reduce((sum, doc) => sum + doc.length, 0) / Math.max(docs.length, 1);
	const postings = new Map<string, { doc: number; weight: number }[]>();
	docs.forEach((doc, index) => {
		const tf = new Map<string, number>();
		for (const term of doc) tf.set(term, (tf.get(term) ?? 0) + 1);
		for (const [term, f] of tf) {
			let list = postings.get(term);
			if (!list) postings.set(term, list = []);
			list.push({ doc: index, weight: idf(term) * (f * (K1 + 1)) / (f + K1 * (1 - B + B * doc.length / average)) });
		}
	});
	return {
		idf,
		idfOfUnseen: Math.log(1 + (docs.length - 0.5) / 1.5),
		scores(query: readonly string[]): Float64Array {
			const scores = new Float64Array(docs.length);
			for (const term of new Set(query)) for (const { doc, weight } of postings.get(term) ?? []) scores[doc]! += weight;
			return scores;
		},
	};
}

const FALLBACK_LEVEL = "medium" as LevelId;
const ideaWording = (idea: Pick<Curriculum["ideas"][number], "name" | "statement">) => `${idea.name} ${idea.statement}`;
const NEIGHBORS = 10, SECONDARY_IDEA = 0.6, IDEA_TEXT = 1, KEEP = 0.5, MAX_IDEAS = 3, COVERED = 0.5, STRONG = 9, LABEL_WORDS = 12;

function best<K>(votes: ReadonlyMap<K, number>): K | undefined {
	let found: K | undefined, top = -Infinity;
	for (const [key, vote] of votes) if (vote > top) { found = key; top = vote; }
	return found;
}
const add = <K>(votes: Map<K, number>, key: K, vote: number) => votes.set(key, (votes.get(key) ?? 0) + vote);

/** Its opening words, and a digest of the whole question, so two pastes that open alike are two Ideas. */
function writtenLabel(question: string): IdeaId {
	const words = question.trim().toLowerCase().split(/\s+/);
	return labelIdea(`${words.slice(0, LABEL_WORDS).join(" ")} #${createHash("sha256").update(words.join(" ")).digest("hex").slice(0, 8)}`);
}

function shareOfWordingIn(question: string, nearest: string, index: ReturnType<typeof bm25>): number {
	const asked = [...new Set(words(question))], near = new Set(words(nearest));
	const weight = (word: string) => index.idf(word) || index.idfOfUnseen;
	return asked.filter(word => near.has(word)).reduce((sum, word) => sum + weight(word), 0) / asked.reduce((sum, word) => sum + weight(word), 0);
}

export function questionMatcher(content: MatcherContent): QuestionMatcher {
	let index: ReturnType<typeof build> | null = null;
	function build() {
		const items = content.bank.items;
		const topicOf = new Map(content.curriculum.subtopics.map(subtopic => [subtopic.id, subtopic.topic]));
		const levelsOf = new Map<IdeaId, Map<LevelId, number>>();
		for (const item of items) for (const idea of item.ideas) {
			let levels = levelsOf.get(idea);
			if (!levels) levelsOf.set(idea, levels = new Map());
			add(levels, item.level, 1);
		}
		return {
			items,
			questions: bm25(items.map(item => terms(item.question))),
			ideas: bm25(content.curriculum.ideas.map(idea => terms(ideaWording(idea)))),
			ideaTopic: new Map(content.curriculum.ideas.map(idea => [idea.id, topicOf.get(idea.subtopic)!])),
			usualLevel: (idea: IdeaId) => best(levelsOf.get(idea) ?? new Map()) ?? FALLBACK_LEVEL,
		};
	}
	return question => {
		const { items, questions, ideas, ideaTopic, usualLevel } = index ??= build();
		const query = terms(question);
		const scores = questions.scores(query), byText = ideas.scores(query);
		const near = [...scores.keys()].filter(i => scores[i]! > 0).sort((a, b) => scores[b]! - scores[a]!).slice(0, NEIGHBORS);
		const textTop = Math.max(0, ...byText), closestIdea = content.curriculum.ideas[byText.indexOf(textTop)];
		if (!near.length && !textTop) return null;
		const top = near.length ? scores[near[0]!]! : 0;
		const ideaVotes = new Map<IdeaId, number>(), levelVotes = new Map<LevelId, number>(), topicVotes = new Map<TopicId, number>();
		for (const i of near) {
			const item = items[i]!, weight = scores[i]! / top;
			item.ideas.forEach((idea, n) => add(ideaVotes, idea, weight * (n === 0 ? 1 : SECONDARY_IDEA)));
			add(levelVotes, item.level, weight);
			add(topicVotes, item.topic, weight);
		}
		if (textTop > 0) content.curriculum.ideas.forEach((idea, i) => { if (byText[i]! > 0) add(ideaVotes, idea.id, IDEA_TEXT * byText[i]! / textTop); });
		const share = Math.max(near.length ? shareOfWordingIn(question, items[near[0]!]!.question, questions) : 0, closestIdea ? shareOfWordingIn(question, ideaWording(closestIdea), questions) : 0);
		if (share < COVERED && top < STRONG) {
			const fallback = closestIdea && !near.length ? closestIdea.id : undefined;
			return { topic: best(topicVotes) ?? ideaTopic.get(fallback!)!, level: best(levelVotes) ?? usualLevel(fallback!), ideas: [writtenLabel(question)] };
		}
		const ranked = [...ideaVotes].sort((a, b) => b[1] - a[1]);
		const kept = ranked.filter(([, vote]) => vote >= ranked[0]![1] * KEEP).slice(0, MAX_IDEAS).map(([idea]) => idea);
		return { topic: ideaTopic.get(kept[0]!)!, level: best(levelVotes) ?? usualLevel(kept[0]!), ideas: kept as [IdeaId, ...IdeaId[]] };
	};
}
