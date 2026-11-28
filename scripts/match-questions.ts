/**
 * The prototype behind the Your question matcher (BUILD-PLAN D4): how well a
 * pasted question finds its Curriculum Graph Ideas, its Topic and its Level.
 *
 *   LH_CONTENT_DIR="/path/to/content" npx tsx scripts/match-questions.ts [--all]
 *
 * Each of 50 bank questions, about six per Topic, is pasted with itself left
 * out of the bank, and its own tags are the answer key. `--all` also runs
 * every item that way. The baseline matches each question to the Ideas whose
 * wording is closest (TF-IDF cosine). The matcher is the one the plugin runs.
 * Off-bank questions written here check the fallback to a written label.
 * Prints rates only, never bank text.
 */
import { loadBank, type BankItem } from "../plugins/ib/src/bank.ts";
import { loadCurriculum } from "../plugins/ib/src/curriculum.ts";
import { questionMatcher, words, type QuestionMatcher } from "../plugins/ib/src/matcher.ts";
import type { IdeaId } from "../plugins/ib/src/practice-record.ts";
import type { TopicId } from "../plugins/ib/src/topics.ts";

const directory = process.env.LH_CONTENT_DIR;
if (!directory) {
	console.error("Set LH_CONTENT_DIR to the content checkout (the folder that holds bank/ and curriculum/).");
	process.exit(2);
}
const curriculum = loadCurriculum(directory);
const { items } = loadBank(directory, curriculum);
const subtopicOf = new Map(curriculum.ideas.map(idea => [idea.id, idea.subtopic]));
const topicOf = new Map(curriculum.subtopics.map(subtopic => [subtopic.id, subtopic.topic]));
const ideaTopic = (idea: IdeaId) => topicOf.get(subtopicOf.get(idea)!);

const byTopic = Map.groupBy(items, item => item.topic);
const sample: BankItem[] = [];
for (let round = 0; sample.length < 50; round++) for (const list of byTopic.values()) {
	const item = list[(round * 37 + 11) % list.length]!;
	if (sample.length < 50 && !sample.includes(item)) sample.push(item);
}

function baseline(): (question: string) => { ideas: IdeaId[]; topic: TopicId | undefined } {
	const docs = curriculum.ideas.map(idea => words(`${idea.name} ${idea.statement}`));
	const df = new Map<string, number>();
	for (const doc of docs) for (const word of new Set(doc)) df.set(word, (df.get(word) ?? 0) + 1);
	const vector = (doc: string[]) => {
		const tf = new Map<string, number>();
		for (const word of doc) tf.set(word, (tf.get(word) ?? 0) + 1);
		const v = new Map([...tf].map(([word, n]) => [word, (1 + Math.log(n)) * Math.log(docs.length / (df.get(word) ?? docs.length))]));
		const norm = Math.hypot(...v.values()) || 1;
		return new Map([...v].map(([word, w]) => [word, w / norm]));
	};
	const vectors = docs.map(vector);
	return question => {
		const q = vector(words(question));
		const scored = curriculum.ideas.map((idea, i) => ({ id: idea.id, s: [...q].reduce((sum, [word, w]) => sum + w * (vectors[i]!.get(word) ?? 0), 0) }))
			.filter(x => x.s > 0).sort((a, b) => b.s - a.s);
		const ideas = scored.filter(x => x.s >= scored[0]!.s * 0.6).slice(0, 3).map(x => x.id);
		return { ideas, topic: ideas[0] && ideaTopic(ideas[0]) };
	};
}

type Match = (question: string, leftOut: BankItem) => { ideas: readonly IdeaId[]; topic: TopicId | undefined; level?: string } | null;
function score(name: string, set: readonly BankItem[], match: Match): void {
	let main = 0, any = 0, subtopic = 0, topic = 0, filed = 0, level = 0, labels = 0;
	for (const item of set) {
		const placed = match(item.question, item);
		if (!placed || placed.ideas[0]!.startsWith("label:")) { labels++; continue; }
		const truth = new Set<string>(item.ideas), subtopics = new Set(item.ideas.map(idea => subtopicOf.get(idea)));
		if (placed.ideas[0] === item.ideas[0]) main++;
		if (placed.ideas.some(idea => truth.has(idea))) any++;
		if (placed.ideas.some(idea => subtopics.has(subtopicOf.get(idea)!))) subtopic++;
		if (placed.topic === ideaTopic(item.ideas[0])) topic++;
		if (placed.topic === item.topic) filed++;
		if (placed.level === item.level) level++;
	}
	const pct = (n: number) => `${Math.round((100 * n) / set.length)}%`.padStart(4);
	console.log(`${name.padEnd(22)} any Idea ${pct(any)}  main Idea ${pct(main)}  Subtopic ${pct(subtopic)}  Topic ${pct(topic)}  filed Topic ${pct(filed)}  Level ${pct(level)}  no match ${pct(labels)}`);
}

const leaveOut = (item: BankItem): QuestionMatcher => questionMatcher({ bank: { items: items.filter(other => other !== item) }, curriculum });
const plain = baseline();
const runs = (name: string, set: readonly BankItem[]) => {
	score(`${name}, baseline`, set, question => plain(question));
	score(`${name}, matcher`, set, (question, item) => leaveOut(item)(question));
};
console.log(`${items.length} bank items, ${curriculum.ideas.length} Ideas. "Topic" is the main Idea's Topic (DECISIONS, Your question); "filed Topic" is the item's own.`);
runs("50 questions", sample);
if (process.argv.includes("--all")) runs(`all ${items.length}`, items);

const OFF_BANK = [
	"Why do you want to work in investment banking?", "Tell me about a time you led a team through a difficult project.", "Walk me through your resume.",
	"What is your greatest weakness?", "Where do you see yourself in five years?", "Why our firm and not another bank?", "Describe a time you failed and what you learned.",
	"What do you do for fun outside of work?", "How would you handle a disagreement with a senior colleague?", "What is the capital of France?",
	"How many golf balls fit in a school bus?", "Explain photosynthesis.", "What programming languages do you know?", "What is your favorite book and why?",
	"How do you stay organized when juggling many deadlines?",
];
const SHORT = [
	"What is EBITDA?", "What is WACC?", "What is goodwill?", "Define free cash flow.", "What is a DCF?", "What is an LBO?", "Is a merger accretive or dilutive?",
	"What is net working capital?", "How do you calculate enterprise value?", "What is a 338(h)(10) election?", "What is debtor in possession financing?", "Why would a company issue convertible bonds?",
];
const matcher = questionMatcher({ bank: { items }, curriculum });
const kinds = (questions: readonly string[]) => {
	const placed = questions.map(matcher);
	return `${placed.filter(p => p && !p.ideas[0].startsWith("label:")).length} matched, ${placed.filter(p => p?.ideas[0].startsWith("label:")).length} written labels, ${placed.filter(p => !p).length} unplaced`;
};
console.log(`${OFF_BANK.length} off-bank questions: ${kinds(OFF_BANK)}`);
console.log(`${SHORT.length} short technical questions: ${kinds(SHORT)}`);
