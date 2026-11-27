import type { BankItem } from "./bank.ts";
import { ideaKey, type IsoDate, type Recap, type RecapEntry } from "./practice-record.ts";
import type { LevelId, TopicId } from "./topics.ts";

export const DRAW_SIZE = 3;

export interface DueReturn { readonly entry: RecapEntry; readonly item: BankItem | null }
export interface Draw { readonly returns: readonly DueReturn[]; readonly items: readonly BankItem[] }

export interface DrawRequest {
	readonly topic: TopicId | null;
	readonly level: LevelId | null;
	readonly today: IsoDate;
	readonly drawn: ReadonlySet<string>;
	readonly offered: ReadonlySet<string>;
	readonly random: () => number;
}

function latestByIdea(recaps: readonly Recap[]): Map<string, RecapEntry> {
	const latest = new Map<string, RecapEntry>();
	for (const recap of recaps) for (const entry of recap.entries) latest.set(ideaKey(entry.idea), entry);
	return latest;
}

const leastRecentFirst = (a: RecapEntry, b: RecapEntry) => a.at.localeCompare(b.at) || a.nextReturn!.localeCompare(b.nextReturn!);

function shuffled<T>(list: readonly T[], random: () => number): T[] {
	const out = [...list];
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[out[i], out[j]] = [out[j]!, out[i]!];
	}
	return out;
}

export function drawFromBank(bank: readonly BankItem[], recaps: readonly Recap[], request: DrawRequest): Draw {
	const { topic, level, today, drawn, offered } = request;
	const isDue = (entry: RecapEntry) => entry.nextReturn !== null && entry.nextReturn <= today;
	const latest = latestByIdea(recaps);
	const notDueYet = new Set([...latest].filter(([, entry]) => !isDue(entry)).map(([key]) => key));
	const candidates = shuffled(bank.filter(item => (topic === null || item.topic === topic) && !drawn.has(item.id)), request.random);
	const taken = new Set<string>();
	const take = (fits: (item: BankItem) => boolean): BankItem | null => {
		const item = candidates.find(c => !taken.has(c.id) && fits(c)) ?? null;
		if (item) taken.add(item.id);
		return item;
	};

	const due = [...latest]
		.filter(([key, entry]) => !offered.has(key) && (topic === null || entry.topic === topic) && isDue(entry))
		.map(([, entry]) => entry)
		.sort(leastRecentFirst)
		.slice(0, DRAW_SIZE);
	const returns = due.map((entry): DueReturn => {
		const { idea } = entry;
		if (idea.kind !== "proposition") return { entry, item: null };
		const tagged = (item: BankItem) => item.ideas.some(id => id === idea.id);
		return { entry, item: take(item => tagged(item) && (level === null || item.level === level)) ?? take(tagged) };
	});

	const resting = (item: BankItem) => item.ideas.length > 0 && item.ideas.every(id => notDueYet.has(ideaKey({ kind: "proposition", id })));
	const items: BankItem[] = [];
	while (items.length < DRAW_SIZE - returns.length) {
		const item = take(c => (level === null || c.level === level) && !resting(c));
		if (!item) break;
		items.push(item);
	}
	return { returns, items };
}
