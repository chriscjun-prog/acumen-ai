import { CardMoveError, getCardHost, getPluginHost, moveCard, pluginProblemAvailabilityOf } from "@/src/server";

/** Next or Skip on a card session's active card: code poses the next card, with no model call. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const body = (await req.json().catch(() => null)) as { move?: unknown } | null;
	const move = body?.move;
	if (move !== "next" && move !== "skip") return Response.json({ error: "move must be next or skip" }, { status: 400 });
	let host, plugins;
	try { [host, plugins] = await Promise.all([getCardHost(), getPluginHost()]); }
	catch { return Response.json({ error: "Cards are unavailable" }, { status: 503 }); }
	try {
		const record = moveCard(host, id, move);
		return Response.json({ messages: record.messages, pluginProblemAvailability: pluginProblemAvailabilityOf(record, plugins.resolveProblemType) });
	} catch (error) {
		if (error instanceof CardMoveError) return Response.json({ error: error.message }, { status: error.status });
		throw error;
	}
}
