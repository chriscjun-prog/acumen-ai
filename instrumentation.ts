/** Plugins use the documented per-server initialization hook. A plugin failure
 * must not prevent access to existing learning data or teaching/practice. */
export async function register() {
	if (process.env.NEXT_RUNTIME === "nodejs") {
		const { installServerStopHook } = await import("./src/server/server-stop.ts");
		installServerStopHook();
		const { initializePlugins } = await import("./src/server/plugins.ts");
		// The scripted model (LH_SCRIPTED_MODEL) loads with the server modules
		// above. A refused environment or a bad script throws there or here,
		// and the throw stops the server before it serves a request.
		const { scriptedModel, SCRIPTED_MODEL_ENV } = await import("./src/agent/scripted-model.ts");
		const scripted = scriptedModel();
		if (scripted) console.info(`[scripted-model] ${SCRIPTED_MODEL_ENV}: ${scripted.steps} step(s); every agent run answers from the script`);
		const contentDirectory = process.env.LH_CONTENT_DIR;
		if (contentDirectory) {
			const { deliverCurriculum } = await import("./src/server/curriculum.ts");
			const { stores } = await import("./src/server/stores.ts");
			try { deliverCurriculum(contentDirectory, stores.graphStore); }
			catch (error) { console.error("[curriculum] The Curriculum Graph was not delivered:", error); }
		}
		try { await initializePlugins(); }
		catch (error) { console.error("[plugins] Initialization failed; plugin management will report the error:", error); }
	}
}
