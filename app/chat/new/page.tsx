import { NewSession } from "@/components/new-session";
import { listChats, readSettingsRecord } from "@/src/server";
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
 *
 * A Topic's Practice draft is Pick ideas: its picker lists only what that
 * Topic's sessions taught, so the page passes their ids.
 */
export default async function NewSessionPage({
	searchParams,
}: {
	searchParams: Promise<{ mode?: string; topic?: string; draft?: string }>;
}) {
	const { mode, topic, draft } = await searchParams;
	const practice = mode === "practice";
	const found = findTopic(topic);
	return (
		<NewSession
			initialConfigured={slotsConfigured(readSettingsRecord()?.models)}
			mode={practice ? "practice" : "teach"}
			topic={found}
			draft={typeof draft === "string" ? draft : undefined}
			topicSessions={practice && found ? listChats().filter((chat) => chat.topic === found.id).map((chat) => chat.id) : undefined}
		/>
	);
}
