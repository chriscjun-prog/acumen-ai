/**
 * The scripted model (build plan F1): LH_SCRIPTED_MODEL=<script.json>
 * answers every agent run from a script, with no provider key.
 *
 * The seams are set BEFORE any config-loading import (the birth-stamp
 * discipline): an isolated LH_DATA_DIR, a script file, and no ambient key,
 * so the Practice turns below can only have been answered by the script.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "lh-scripted-model-"));
process.env.LH_DATA_DIR = path.join(TMP, "data");
delete process.env.OPENROUTER_API_KEY;

const POSE = {
	statement: "A company records $10 of depreciation. What happens to net income at a 25% tax rate?",
	mode: "recall",
	modelSolution: "Net income falls by $7.50: $10 less the $2.50 tax saving.",
};
const CONCLUDE = { outcome: "solved", verdict: "Correct, with the tax shield.", rung: null, missClass: null, retest: false };
const SCRIPT = {
	steps: [
		{ content: [{ type: "text", text: "One to start." }, { type: "toolCall", name: "problem", arguments: POSE }] },
		{ content: [{ type: "toolCall", name: "conclude", arguments: CONCLUDE }] },
		{ content: [{ type: "text", text: "Recap: you used the tax shield." }] },
	],
};
const writeScript = (name: string, body: string) => {
	const file = path.join(TMP, name);
	fs.writeFileSync(file, body);
	return file;
};
process.env.LH_SCRIPTED_MODEL = writeScript("practice.json", JSON.stringify(SCRIPT));

const { parseModelScript, scriptedModel } = await import("../src/agent/scripted-model.ts");

after(() => fs.rmSync(TMP, { recursive: true, force: true }));

describe("script loader", () => {
	const rejects = (raw: unknown, pattern: RegExp) => assert.throws(() => parseModelScript(raw), pattern);

	it("accepts the documented shape", () => {
		assert.deepEqual(parseModelScript(SCRIPT), SCRIPT);
	});

	it("rejects a malformed script with the path of the problem", () => {
		rejects([], /JSON object/);
		rejects({}, /steps must be a non-empty array/);
		rejects({ steps: [] }, /steps must be a non-empty array/);
		rejects({ steps: [{ content: [] }] }, /steps\[0\]\.content must be a non-empty array/);
		rejects({ steps: [{ content: [{ type: "image" }] }] }, /steps\[0\]\.content\[0\]\.type must be "text" or "toolCall"/);
		rejects({ steps: [{ content: [{ type: "text", text: 3 }] }] }, /steps\[0\]\.content\[0\]\.text must be a string/);
		rejects({ steps: [SCRIPT.steps[0], { content: [{ type: "toolCall", arguments: {} }] }] }, /steps\[1\]\.content\[0\]\.name/);
		rejects({ steps: [{ content: [{ type: "toolCall", name: "problem", arguments: [] }] }] }, /arguments must be an object/);
		rejects({ steps: [{ content: [{ type: "toolCall", name: "problem", args: {} }] }] }, /unknown field\(s\) args/);
		rejects({ steps: SCRIPT.steps, step: [] }, /unknown field\(s\) step/);
	});

	it("names the file when it is unreadable or not JSON", () => {
		const missing = path.join(TMP, "missing.json");
		assert.throws(() => scriptedModel({ LH_SCRIPTED_MODEL: missing }), new RegExp(`cannot read ${missing}`));
		const broken = writeScript("broken.json", "{ steps: ");
		assert.throws(() => scriptedModel({ LH_SCRIPTED_MODEL: broken }), new RegExp(`invalid script ${broken}`));
	});
});

describe("the switch", () => {
	const file = process.env.LH_SCRIPTED_MODEL!;

	it("is refused in hosted mode and in production", () => {
		assert.throws(() => scriptedModel({ LH_SCRIPTED_MODEL: file, LH_HOSTED: "1" }), /refused when LH_HOSTED=1/);
		assert.throws(() => scriptedModel({ LH_SCRIPTED_MODEL: file, NODE_ENV: "production" }), /refused when NODE_ENV=production/);
	});

	it("is off when unset", () => {
		assert.equal(scriptedModel({}), null);
	});
});
