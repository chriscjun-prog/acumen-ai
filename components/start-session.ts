import type { TopicId } from "@/src/core";
import { clearOpeningPrompt, OPENING_PROMPT_FAILURE, stashOpeningPrompt } from "./opening-prompt";

/** The server refused the start and said why, such as a question it can't file under a Topic. */
export class StartRefused extends Error {}

interface SessionCreation {
	title: string;
	kind?: "practice";
	/** Open on the deck's first card instead of sending an opening prompt. */
	deck?: true;
	/** The title is a question the learner brought: open on it as one of their cards. */
	ownQuestion?: true;
	topic?: TopicId;
	graphContext?: { propositions: readonly { id: string; name: string; statement: string }[] };
}

/** Per source-composer instance. Retain a successful creation if storage
 * fails, so an unchanged retry does not create another empty session.
 * Changed text/context/settings is a different start, not a stale title.
 */
export class SessionStarter {
	private created?: { identity: string; id: string };

	async start(body: SessionCreation, fetchLike: typeof fetch, settingsIdentity?: string): Promise<string> {
		const identity = JSON.stringify([body, settingsIdentity]);
		if (this.created?.identity !== identity) {
			if (this.created) clearOpeningPrompt(this.created.id);
			this.created = undefined;
			const res = await fetchLike("/api/chats", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
			});
			if (!res.ok) {
				const why = res.status === 422 ? ((await res.json().catch(() => ({}))) as { error?: unknown }).error : undefined;
				throw typeof why === "string" ? new StartRefused(why) : new Error(OPENING_PROMPT_FAILURE);
			}
			const result = await res.json() as { id?: unknown };
			if (typeof result.id !== "string" || !/^[A-Za-z0-9_-]+$/.test(result.id)) throw new Error(OPENING_PROMPT_FAILURE);
			this.created = { identity, id: result.id };
		}
		if (!stashOpeningPrompt(this.created.id, body.title)) throw new Error(OPENING_PROMPT_FAILURE);
		return `/chat/${this.created.id}`;
	}
}
