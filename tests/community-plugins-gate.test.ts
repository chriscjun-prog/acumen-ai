import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";

// Isolate storage before importing the production composition (it reads PATHS).
const root = fs.mkdtempSync(path.join(os.tmpdir(), "lh-community-gate-"));
process.env.LH_DATA_DIR = path.join(root, "data");
process.env.LH_AUTH_FILE = path.join(root, "auth.json");
after(() => fs.rmSync(root, { recursive: true, force: true }));
const { communityPluginsForSmokeTest } = await import("../src/server/plugins.ts");

test("importing the plugin composition does not load plugins or create the community directory", () => {
	assert.equal((globalThis as { __lhPlugins?: unknown }).__lhPlugins, undefined);
	assert.equal(fs.existsSync(path.join(root, "data", "plugins")), false);
});

const env = (value?: string): NodeJS.ProcessEnv => ({ NODE_ENV: "test", ...(value === undefined ? {} : { LH_SMOKE_COMMUNITY_PLUGINS: value }) });

test("community plugins load only when the smoke-test gate is exactly \"1\"", () => {
	assert.equal(communityPluginsForSmokeTest(env("1")), true);
	assert.equal(communityPluginsForSmokeTest({ ...env("1"), LH_HOSTED: "1" }), false, "hosted mode always wins");
	for (const value of [undefined, "", "0", "true", "yes", " 1", "1 ", "01"]) {
		assert.equal(communityPluginsForSmokeTest(env(value)), false, String(value));
	}
	const previous = process.env.LH_SMOKE_COMMUNITY_PLUGINS;
	try {
		delete process.env.LH_SMOKE_COMMUNITY_PLUGINS;
		assert.equal(communityPluginsForSmokeTest(), false, "the default reads process.env and is off");
		process.env.LH_SMOKE_COMMUNITY_PLUGINS = "1";
		assert.equal(communityPluginsForSmokeTest(), true);
	} finally {
		if (previous === undefined) delete process.env.LH_SMOKE_COMMUNITY_PLUGINS; else process.env.LH_SMOKE_COMMUNITY_PLUGINS = previous;
	}
});
