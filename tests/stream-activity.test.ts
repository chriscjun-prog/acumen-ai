/**
 * streamingToolActivity (2026-09-19, the "Writing a question…" fix): a
 * tool part stays input-streaming for its WHOLE execution (the bridge
 * defers input-available to tool_execution_end), so the transcript
 * activity line must name the ACTUAL running tool — the old code shimmered
 * "Writing a question…" over minutes-long greps.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LhViewMessage } from "../src/core/view.ts";
import { streamingToolActivity } from "../src/core/pending.ts";

function msg(role: string, parts: unknown[]): LhViewMessage {
	return { id: "m1", role, parts } as unknown as LhViewMessage;
}

function toolPart(tool: string, state: string) {
	return { type: `tool-${tool}`, toolCallId: "c1", state, input: {} };
}

describe("streamingToolActivity (the turn-activity label)", () => {
	it("question tools keep their question shimmer", () => {
		assert.equal(streamingToolActivity([msg("assistant", [toolPart("quiz", "input-streaming")])]), "Writing a question…");
		assert.equal(
			streamingToolActivity([msg("assistant", [toolPart("ask_user_question", "input-streaming")])]),
			"Writing a question…",
		);
	});

	it("local tools name their actual activity", () => {
		assert.equal(streamingToolActivity([msg("assistant", [toolPart("plan_init", "input-streaming")])]), "Drawing up the plan…");
		assert.equal(streamingToolActivity([msg("assistant", [toolPart("probe_done", "input-streaming")])]), "Concluding the assessment…");
	});

	it("job dispatch tools get their own labels; unknown and removed tools stay generic", () => {
		assert.equal(streamingToolActivity([msg("assistant", [toolPart("research", "input-streaming")])]), "Dispatching research…");
		assert.equal(streamingToolActivity([msg("assistant", [toolPart("demo", "input-streaming")])]), "Building a demo…");
		assert.equal(streamingToolActivity([msg("assistant", [toolPart("visual", "input-streaming")])]), "Making a visual…");
		// read/ls/find/grep/pdf are removed (hosted server): an old record's
		// live part falls back to the generic label.
		for (const removed of ["pdf", "read", "grep"]) {
			assert.equal(streamingToolActivity([msg("assistant", [toolPart(removed, "input-streaming")])]), "Working…");
		}
		assert.equal(
			streamingToolActivity([msg("assistant", [toolPart("mystery_tool", "input-streaming")])]),
			"Working…",
		);
	});

	it("no activity once the call settles or the turn ends", () => {
		// output-available = done executing → no shimmer (the transcript
		// shows the settled card instead).
		assert.equal(streamingToolActivity([msg("assistant", [toolPart("research", "output-available")])]), null);
		// the last message being the user's = nothing running.
		assert.equal(streamingToolActivity([msg("user", [{ type: "text", text: "hi" }])]), null);
		assert.equal(streamingToolActivity([]), null);
	});

	it("the SECOND streaming part wins only if the first settles — parts scan forward", () => {
		// A settled call followed by a live one: the live one is the activity.
		const parts = [toolPart("research", "output-available"), toolPart("demo", "input-streaming")];
		assert.equal(streamingToolActivity([msg("assistant", parts)]), "Building a demo…");
	});
});
