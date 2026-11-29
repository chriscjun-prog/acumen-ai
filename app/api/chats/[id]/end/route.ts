import { isCardSession } from "@/src/core";
import { endCardSession, getCardHost, getChat, isTurnRunning, stores } from "@/src/server";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const chat = getChat(id);
	if (!chat) return Response.json({ error: "Not found" }, { status: 404 });
	const cards = chat.kind === "practice" && isCardSession(chat.messages);
	if (chat.kind === "practice" && !cards) return Response.json({ error: "End session in a Practice session without cards asks the tutor to wrap up" }, { status: 400 });
	const host = cards ? await getCardHost().catch(() => null) : null;
	if (!chat.endedAt && isTurnRunning(id)) return Response.json({ error: "A turn is already running for this session" }, { status: 409 });
	if (!cards) return Response.json({ endedAt: stores.chatStore.endChat(id).endedAt });
	return Response.json(endCardSession(host ?? { chatStore: stores.chatStore, resolveDeck: () => ({ status: "unavailable" }) }, id));
}
