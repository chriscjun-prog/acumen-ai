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
	const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
	return HOSTED_REFUSED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}
