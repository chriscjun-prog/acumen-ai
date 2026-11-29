import { MAX_OWN_QUESTION, chainsForSelection, emit, findLevel, findTopic, formatChainLine, readDeckSubtopics } from "@/src/core";
import { newGraphContextMessage, type GraphContextPick } from "@/src/core";
import { UNPLACED_QUESTION, cardLearnDraft, compactionInFlight, createChat, getCardHost, isTurnRunning, listChats, openCardSession, propositionPicks, questionTopic, readSettingsRecord, startCardSession, stores, titleFromPrompt } from "@/src/server";
import type { ChatListItem } from "@/src/core";

/** The session picker's list: record-derived summaries (phase, pending
 *  question) + live liveness — a running turn marks the session busy
 *  (contracts.ts ChatListItem; the store can't see liveness, the route is
 *  the merge point). Owner, minimal-color round: background jobs NO LONGER
 *  count — the sidebar's Background agents section is their channel now
 *  (a running spinner per row would double-signal them), so busy means
 *  exactly "a teach turn is in flight". */
export async function GET() {
	const chats: ChatListItem[] = listChats().map((c) => ({
		...c,
		busy: isTurnRunning(c.id),
		compacting: compactionInFlight(c.id),
	}));
	return Response.json({ chats });
}

const MAX_LABEL = 200;

export async function POST(req: Request) {
	const body = (await req.json().catch(() => ({}))) as { title?: unknown; kind?: unknown; deck?: unknown; question?: unknown; topic?: unknown; level?: unknown; graphContext?: unknown; cardSession?: unknown; revisit?: unknown; subtopics?: unknown; label?: unknown };
	const title = typeof body.title === "string" ? body.title : "";
	// Practice sessions (owner, 2026-10-04): kind "practice" marks the
	// record — the practice agent + its tools from turn 1, no extraction.
	const kind = body.kind === "practice" ? ("practice" as const) : undefined;
	const topic = findTopic(body.topic);
	if (body.topic !== undefined && !topic) return Response.json({ error: "Unknown topic" }, { status: 400 });
	const deck = kind === "practice" && body.deck === true && body.graphContext === undefined;
	const question = deck && typeof body.question === "string" && body.question.trim() ? body.question.trim() : undefined;
	const level = findLevel(body.level);
	if (body.level !== undefined && !(level && topic && kind === "practice" && !question)) return Response.json({ error: "A Level narrows a Topic's Practice session" }, { status: 400 });
	const subtopics = body.subtopics === undefined ? undefined : readDeckSubtopics(body.subtopics) ?? null;
	if (subtopics === null || (subtopics && (!deck || level || question))) return Response.json({ error: "Subtopics narrow a Practice session's deck" }, { status: 400 });
	const fromCard = await cardLearnDraft(body.cardSession, body.revisit);
	if (body.cardSession !== undefined && (!fromCard || kind)) return Response.json({ error: "That card is no longer open to learn from." }, { status: 400 });
	const label = typeof body.label === "string" && body.label.trim().length <= MAX_LABEL ? body.label.trim() : "";
	if (body.label !== undefined && (!label || kind || fromCard)) return Response.json({ error: "A label names a Learn session's attached ideas" }, { status: 400 });
	const cardPicks = fromCard && propositionPicks(fromCard.propositions);
	if (cardPicks && !cardPicks.length) return Response.json({ error: "That card's ideas are not in your knowledge graph yet." }, { status: 400 });
	let topicId = (fromCard ? findTopic(fromCard.topic) : topic)?.id;
	if (question && question.length > MAX_OWN_QUESTION) return Response.json({ error: "Paste a question of 4,000 characters or fewer." }, { status: 400 });
	if (question) {
		try {
			const filing = questionTopic(await getCardHost(), question);
			if (filing.status === "unplaced") return Response.json({ error: UNPLACED_QUESTION }, { status: 422 });
			if (filing.status === "filed") topicId = filing.topic;
		} catch (error) { console.error("[chats] could not file the learner's question:", error); }
	} else if (deck) {
		try {
			const open = openCardSession(await getCardHost(), topic?.id, level?.id, subtopics);
			if (open) return Response.json({ id: open.id, title: open.title });
		} catch (error) { console.error("[chats] could not look for an open card session:", error); }
	}
	const chat = createChat(titleFromPrompt(title || "Untitled session"), kind, topicId, level?.id, subtopics);
	// PER-SESSION MODELS (owner, 2026-09-28): a session owns its model +
	// thinking level from birth — stamped verbatim from the STRONG slot,
	// the new-session default. From here the strong slot never reaches
	// this session again: in-session picks write the session's own record
	// (PUT /api/chats/:id/settings). No strong slot configured (fresh BYOK
	// boot) → no stamp; the turn gate's 503 models_not_configured envelope
	// refuses honestly until the setup flow fills the slot.
	const strong = readSettingsRecord()?.models?.strong;
	if (strong?.model) {
		stores.chatStore.saveSettings(chat.id, {
			model: { provider: strong.model.provider, id: strong.model.id },
			thinkingLevel: strong.thinkingLevel,
		});
	}
	// The session's map context (owner, 2026-10-04): the picked
	// propositions ride the CREATION — message[0] is a graph-context
	// marker (a separate custom message BEFORE the learner's first user
	// message), carrying the picks plus the reasoning chains among them.
	// The picks carry their own name/statement (what the learner saw at
	// pick time); the chains derive from the CURRENT graph snapshot.
	const rawPicks = (body.graphContext as { propositions?: unknown } | undefined)?.propositions;
	const picks: GraphContextPick[] = cardPicks || (Array.isArray(rawPicks)
		? rawPicks
				.filter(
						(p): p is GraphContextPick =>
							typeof p === "object" &&
							p !== null &&
							typeof (p as GraphContextPick).id === "string" &&
							typeof (p as GraphContextPick).name === "string" &&
							typeof (p as GraphContextPick).statement === "string",
					)
					.slice(0, 64)
			: []);
	if (picks.length > 0) {
		const byId = new Map(stores.graphStore.readNodes().map((n) => [n.id, n]));
		const pickedNodes = picks.map((p) => byId.get(p.id)).filter((n) => n !== undefined);
		const chainLines = chainsForSelection(pickedNodes, stores.graphStore.readChains()).map((c) =>
			formatChainLine(c, Object.fromEntries(byId)),
		);
		stores.chatStore.saveMessages(chat.id, [newGraphContextMessage(picks, chainLines, kind, fromCard ? { session: fromCard.session, label: fromCard.label } : label ? { label } : undefined)]);
	}
	if (deck && picks.length === 0) {
		try { startCardSession(await getCardHost(), chat.id, question); }
		catch (error) { console.error(`[chat ${chat.id}] could not pose the first card:`, error); }
	}
	emit("chat-created", { chatId: chat.id });
	return Response.json({ id: chat.id, title: chat.title });
}
