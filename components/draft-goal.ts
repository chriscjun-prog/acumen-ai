/** Same-tab handover of a new draft's goal. Like the opening prompt, the text never rides the URL. */
const keyFor = (id: string) => `lh.draftGoal.${id}`;

/** The draft ID to put in the URL, or undefined when storage refused the goal. */
export function stashDraftGoal(goal: string): string | undefined {
	try {
		const id = crypto.randomUUID();
		const storage = globalThis.sessionStorage;
		storage.setItem(keyFor(id), goal);
		return storage.getItem(keyFor(id)) === goal ? id : undefined;
	} catch {
		return undefined;
	}
}

export function readDraftGoal(id: string): string | undefined {
	try {
		return globalThis.sessionStorage.getItem(keyFor(id)) ?? undefined;
	} catch {
		return undefined;
	}
}
