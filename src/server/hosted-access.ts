import { hostedMode } from "../core/hosted.ts";

/** API route prefixes a hosted server refuses for every method: bring-your-own
 * keys (including the Deepgram and search keys, which come from server env),
 * subscription sign-in, the custom provider (our proxy is configured
 * server-side, never from the browser) and prompt overrides. Hiding their
 * Settings UI alone would not stop a same-origin request. */
const HOSTED_REFUSED_PREFIXES = [
	"/api/keys",
	"/api/subscriptions",
	"/api/custom-provider",
	"/api/settings/prompts",
] as const;

/** True when a hosted server must answer this API path with 404. Matches a
 * prefix exactly or as a parent segment (`/api/keys/X`), never a lookalike
 * (`/api/keysmith`). */
export function hostedRouteRefused(pathname: string, env: Record<string, string | undefined> = process.env): boolean {
	if (!hostedMode(env)) return false;
	// Normalize the way a router might before matching: percent-decoding,
	// repeated slashes and a trailing slash must not slip past the gate.
	// An undecodable path is refused outright.
	let decoded: string;
	try { decoded = decodeURIComponent(pathname); } catch { return true; }
	const collapsed = decoded.replace(/\/{2,}/g, "/").toLowerCase();
	const path = collapsed.length > 1 ? collapsed.replace(/\/+$/, "") : collapsed;
	return HOSTED_REFUSED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}
