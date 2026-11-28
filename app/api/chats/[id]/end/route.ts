import { isCardSession } from "@/src/core";
import { getChat, isTurnRunning, stores } from "@/src/server";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const chat = getChat(id);
	if (!chat) return Response.json({ error: "Not found" }, { status: 404 });
	if (chat.kind === "practice" && !isCardSession(chat.messages)) return Response.json({ error: "A Practice session ends with its Recap" }, { status: 400 });
	if (!chat.endedAt && isTurnRunning(id)) return Response.json({ error: "A turn is already running for this session" }, { status: 409 });
	return Response.json({ endedAt: stores.chatStore.endChat(id).endedAt });
}
