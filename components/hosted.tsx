"use client";

import { createContext, useContext } from "react";

/** Acumen hosted mode, decided on the server (LH_HOSTED=1) and passed down by
 * the root layout. Default false: tests and local development render every
 * bring-your-own-key, subscription, custom-provider and prompt control. */
const HostedContext = createContext(false);

export function HostedProvider({ hosted, children }: { hosted: boolean; children: React.ReactNode }) {
	return <HostedContext.Provider value={hosted}>{children}</HostedContext.Provider>;
}

/** True on a hosted per-student server: hide what the learner may not configure. */
export function useHosted(): boolean {
	return useContext(HostedContext);
}
