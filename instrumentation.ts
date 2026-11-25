/** Plugins use the documented per-server initialization hook. A plugin failure
 * must not prevent access to existing learning data or teaching/practice. */
export async function register() {
	if (process.env.NEXT_RUNTIME === "nodejs") {
		// The scripted model (LH_SCRIPTED_MODEL) is read and validated once,
		// here. A refused environment or a bad script stops the server.
		const { scriptedModel, SCRIPTED_MODEL_ENV } = await import("./src/agent/scripted-model.ts");
		try {
			const scripted = scriptedModel();
			if (scripted) console.info(`[scripted-model] ${SCRIPTED_MODEL_ENV}: ${scripted.steps} step(s); every agent run answers from the script`);
		} catch (error) {
			console.error(`[scripted-model] ${(error as Error).message}. The server will not start.`);
			process.exit(1);
		}
		const { initializePlugins } = await import("./src/server/plugins.ts");
		try { await initializePlugins(); }
		catch (error) { console.error("[plugins] Initialization failed; plugin management will report the error:", error); }
	}
}
