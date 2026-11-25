/** Acumen hosted mode (security cleanup, 2026-11-24).
 *
 * `LH_HOSTED=1` marks a per-student server run by us. The learner may not
 * bring their own API keys, sign in with a subscription, configure a custom
 * provider or override the agents' prompts: inference goes through our
 * proxy, configured server-side. Unset (local development) keeps every one
 * of those features, unchanged.
 *
 * Read on the server only. The browser learns the mode from the root layout
 * (components/hosted.tsx), never from its own environment. */
export const HOSTED_ENV = "LH_HOSTED";

export function hostedMode(env: Record<string, string | undefined> = process.env): boolean {
	return env[HOSTED_ENV] === "1";
}

/** The user-facing line when a hosted server has no usable model. */
export const HOSTED_UNAVAILABLE_NOTICE = "The tutor isn't available right now. Please try again later.";
