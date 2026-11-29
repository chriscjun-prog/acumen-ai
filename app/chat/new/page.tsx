import { NewSession } from "@/components/new-session";
import { cardLearnDraft, getCardHost, propositionPicks, readSettingsRecord } from "@/src/server";
import { findTopic, slotsConfigured } from "@/src/core";

export const dynamic = "force-dynamic";

/**
 * The draft view behind "+ New session" (owner, 2026-09-13): NO session is
 * created until the first message is sent — the view is a sessionless empty
 * chat; on send it creates the chat (title = that message) and redirects to
 * the real page, whose initialPrompt path delivers the message as turn 1.
 * Static segment beats the dynamic [id] route — "new" is never a chat id.
 *
 * The draft's model control binds the STRONG SLOT (the new-session
 * default); the session the first send creates is stamped from it
 * server-side (per-session models, owner 2026-09-28).
 */
export default async function NewSessionPage({
	searchParams,
}: {
	searchParams: Promise<{ mode?: string; topic?: string; draft?: string; attach?: string | string[]; cardSession?: string; revisit?: string; label?: string }>;
}) {
	const { mode, topic, draft, attach, cardSession, revisit, label } = await searchParams;
	const fromCard = await cardLearnDraft(cardSession, revisit);
	const practice = mode === "practice" && !fromCard;
	// A loaded deck makes every Practice session a card session, so the Practice draft takes a pasted question and no picked nodes.
	const deck = practice && (await getCardHost()).resolveDeck().status === "available";
	const attached = deck ? [] : propositionPicks(fromCard ? fromCard.propositions : [attach ?? []].flat());
	const named = typeof label === "string" && label.trim() && !practice && attached.length ? label.trim() : undefined;
	return (
		<NewSession
			key={JSON.stringify([mode, topic, draft, attach, cardSession, revisit, label])}
			initialConfigured={slotsConfigured(readSettingsRecord()?.models)}
			mode={practice ? "practice" : "teach"}
			deck={deck}
			topic={findTopic(fromCard ? fromCard.topic : topic)}
			draft={typeof draft === "string" ? draft : undefined}
			attached={attached}
			learnThis={fromCard ? { session: fromCard.session, label: fromCard.label, ...(typeof revisit === "string" ? { revisit } : {}) } : named ? { label: named } : undefined}
		/>
	);
}
