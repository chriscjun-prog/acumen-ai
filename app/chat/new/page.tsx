import { NewSession } from "@/components/new-session";
import { getChat, listChats, propositionPicks, readSettingsRecord } from "@/src/server";
import { findTopic, learnThisDraft, slotsConfigured } from "@/src/core";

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
 *
 * `card=<Practice session>` is Learn this: the draft opens in that card's
 * Topic with its propositions attached, named by the card's label.
 */
export default async function NewSessionPage({
	searchParams,
}: {
	searchParams: Promise<{ mode?: string; topic?: string; draft?: string; attach?: string | string[]; card?: string }>;
}) {
	const { mode, topic, draft, attach, card } = await searchParams;
	const fromCard = typeof card === "string" ? learnThisDraft(getChat(card)) : undefined;
	const practice = mode === "practice" && !fromCard;
	const found = findTopic(fromCard ? fromCard.topic : topic);
	const attached = propositionPicks(fromCard ? fromCard.propositions : [attach ?? []].flat());
	return (
		<NewSession
			key={JSON.stringify([mode, topic, draft, attach, card])}
			initialConfigured={slotsConfigured(readSettingsRecord()?.models)}
			mode={practice ? "practice" : "teach"}
			topic={found}
			draft={typeof draft === "string" ? draft : undefined}
			topicSessions={practice && found ? listChats().filter((chat) => chat.topic === found.id).map((chat) => chat.id) : undefined}
			attached={attached}
			fromCard={fromCard && { session: fromCard.session, label: fromCard.label }}
		/>
	);
}
