import { Home } from "@/components/home";
import { getPracticeDeckHome, getTopicLines, readSettingsRecord } from "@/src/server";
import { LEVELS, TOPICS, slotsConfigured } from "@/src/core";

// Dynamic: the configured state is server-rendered into the page (the
// setup CTA's truth on the first frame), and every navigation re-reads
// the record (dynamic routes aren't cached client-side).
export const dynamic = "force-dynamic";

export default async function HomePage() {
	// First-run gate (model-slots wave): chats cannot start until the user
	// has picked all three slots — the dock shows the CTA while the raw
	// record's models section lacks any slot pin.
	const record = readSettingsRecord();
	const [topicLines, deck] = await Promise.all([getTopicLines(TOPICS.map((t) => t.id)), getPracticeDeckHome()]);
	return (
		<Home initialConfigured={slotsConfigured(record?.models)} topicLines={topicLines} levels={deck ? LEVELS : []} graphPage={deck?.graphPage} />
	);
}
