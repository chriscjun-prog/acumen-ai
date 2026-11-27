/**
 * POST /api/home/opened: Home calls this each time it shows in a window,
 * including a browser Back to Home, where Next reuses the page without a
 * server render.
 */
import { emit } from "@/src/core";

export function POST(): Response {
	emit("home-opened", {});
	return new Response(null, { status: 204 });
}
