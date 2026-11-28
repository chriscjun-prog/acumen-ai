/**
 * THE CARD SCREEN — SSR render pins: what each phase of a card shows
 * (BUILD-PLAN D2). Interaction is proven live by the practice-cards feature.
 */

import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderWithInteractionLayers as renderToStaticMarkup } from "./interaction-layer-render.tsx";
import { PracticeCardScreen } from "../components/practice-card.tsx";
import type { Dictation } from "../components/dictation.tsx";
import { newCardDraft } from "../components/session-core.ts";
import type { PracticeCardPhase, PracticeCardView } from "../src/core/native-messages.ts";
import type { PracticeRoundSummary } from "../src/core/practice-cards.ts";

const dictation = { phase: "idle", active: false, error: null, blocked: false, toggle() {}, cancel() {}, stop() {}, finish: async () => {} } as unknown as Dictation;
const card = (phase: PracticeCardPhase, answers: string[] = [], chat: PracticeCardView["chat"] = []): PracticeCardView => ({
	occurrence: { messageId: "m1", contentIndex: 0, toolCallId: "call_card_p1", toolName: "pose_card" },
	snapshot: {
		protocolVersion: 1, problemId: "p1", pluginId: "ib", typeId: "card", label: "Card", contractVersion: 1,
		input: { statement: "Depreciation rises by $10 at a 25% tax rate. How does net income change?", mode: "recall", modelSolution: "Net income falls by $7.50: the $10 expense less a $2.50 tax saving.", payload: {} },
		problemSchema: {}, submissionSchema: {}, requiresSubmissionRefinement: true, requiresProcessing: false,
	} as PracticeCardView["snapshot"],
	face: { tags: ["Easy", "From the bank · Accounting"], progress: { done: 142, total: 380 }, learn: { topic: "accounting", propositions: ["da-tax-shield"], label: "Accounting · Taxes" } },
	phase, flips: "flip" in phase ? [phase.flip] : [], answers, chat,
});
const render = (view: PracticeCardView | null, more: { ended?: boolean; summary?: PracticeRoundSummary } = {}) => renderToStaticMarkup(
	<PracticeCardScreen card={view} draft={view && newCardDraft()} busy={false} ended={more.ended ?? false} available dictation={dictation} send={async () => true} move={async () => null} learnThis={() => {}} summary={more.summary} learnRevisit={() => {}} />,
);
const summary: PracticeRoundSummary = {
	improved: ["Accounting · Working capital"],
	revisit: [{ topic: "accounting", propositions: ["dt-origin", "dt-reversal"], label: "Accounting · Deferred taxes" }],
};
const has = (html: string, testid: string) => html.includes(`data-testid="${testid}"`);

describe("the card screen", () => {
	it("shows the front: the tags, the question as plain text, Type, Speak and Skip, and the progress", () => {
		const html = render(card({ kind: "front" }));
		assert.ok(html.includes("Easy") && html.includes("From the bank · Accounting"));
		assert.ok(html.includes("Depreciation rises by $10 at a 25% tax rate."), "dollar amounts stay text, never math");
		assert.ok(!html.includes("katex"));
		for (const testid of ["card-type", "card-speak", "card-skip", "card-progress"]) assert.ok(has(html, testid), testid);
		assert.ok(html.includes("142 / 380 cards"));
		assert.ok(!html.includes("$7.50") && !has(html, "card-next"), "the front never shows the answer or Next");
	});

	it("shows the first hint and Another hint on a retry", () => {
		const html = render(card({ kind: "retry", flip: { state: "retry", line: "The tax saving is missing.", hints: ["Look at tax.", "Tax is 25%.", "Example: $8 saves $2."] } }, ["-10"]));
		assert.ok(html.includes("The tax saving is missing.") && html.includes("Look at tax.") && !html.includes("Tax is 25%."));
		assert.ok(has(html, "card-another-hint") && has(html, "card-skip") && !has(html, "card-next"));
		assert.ok(has(html, "card-your-answer") && html.includes("-10"));
	});

	it("shows the model answer saved at pose time and the misconception when wrong again, then Next", () => {
		const html = render(card({ kind: "wrong-again", flip: { state: "wrong-again", line: "Still no tax.", misconception: "Depreciation saves no tax." } }, ["-10", "-12"]));
		assert.ok(html.includes("Net income falls by $7.50: the $10 expense less a $2.50 tax saving.") && !html.includes("katex"));
		assert.ok(html.includes("Depreciation saves no tax.") && has(html, "card-next") && !has(html, "card-skip"));
	});

	it("shows the check and Next when right", () => {
		const html = render(card({ kind: "right", flip: { state: "right", line: "Right: the tax saving is in." } }, ["-7.5"]));
		assert.ok(has(html, "card-flip-right") && html.includes("Right: the tax saving is in.") && has(html, "card-next"));
	});

	it("shows the round summary in place of the card after Done for now: what improved, and what to revisit with Learn this", () => {
		const html = render(card({ kind: "front" }), { ended: true, summary });
		assert.ok(has(html, "round-summary") && has(html, "session-ended") && !has(html, "practice-card"));
		assert.ok(html.includes("Improved") && html.includes("Accounting · Working capital"));
		assert.ok(html.includes("To revisit") && html.includes("Accounting · Deferred taxes"));
		assert.equal(html.match(/data-testid="round-summary-learn"/g)?.length, 1, "Learn this on each Subtopic to revisit only");
		assert.ok(html.includes('aria-label="Learn Accounting · Deferred taxes"'));
		assert.ok(!html.includes("dt-origin"), "students never see an Idea");
	});

	it("shows a left-open session's summary above its card, and the card stays answerable", () => {
		const html = render(card({ kind: "front" }), { summary });
		assert.ok(has(html, "round-summary") && has(html, "practice-card") && has(html, "card-type") && !has(html, "session-ended"));
		assert.ok(html.indexOf('data-testid="round-summary"') < html.indexOf('data-testid="practice-card"'));
	});

	it("offers Learn this and the chat only once the card has flipped, and never shows what Learn this attaches", () => {
		const front = render(card({ kind: "front" }));
		assert.ok(!has(front, "card-learn-this") && !has(front, "card-chat"), "the front has neither");
		const flips: PracticeCardPhase[] = [
			{ kind: "retry", flip: { state: "retry", line: "The tax saving is missing.", hints: ["Look at tax.", "Tax is 25%.", "Example: $8 saves $2."] } },
			{ kind: "wrong-again", flip: { state: "wrong-again", line: "Still no tax.", misconception: null } },
			{ kind: "right", flip: { state: "right", line: "Right." } },
		];
		for (const phase of flips) {
			const html = render(card(phase, ["-10"], [{ id: "u1", from: "learner", text: "Why does tax fall?" }, { id: "t1", from: "tutor", text: "Depreciation is deductible." }]));
			for (const testid of ["card-learn-this", "card-chat", "card-chat-input", "card-chat-send"]) assert.ok(has(html, testid), `${phase.kind}: ${testid}`);
			assert.ok(html.includes("Why does tax fall?") && html.includes("Depreciation is deductible."), `${phase.kind}: the chat so far`);
			assert.ok(!html.includes("da-tax-shield"), `${phase.kind}: no Idea on the card`);
		}
		const ended = render(card(flips[1]!, ["-10", "-12"], [{ id: "u1", from: "learner", text: "Why does tax fall?" }]), { ended: true });
		assert.ok(!has(ended, "card-learn-this") && !has(ended, "card-chat-input") && ended.includes("Why does tax fall?"), "an ended session keeps its chat but takes no message and has no Learn this");
	});

	it("offers no move once the session has ended", () => {
		const html = render(card({ kind: "front" }), { ended: true });
		assert.ok(has(html, "session-ended") && !has(html, "card-skip") && !has(html, "card-type"));
		assert.ok(has(render(null), "card-deck-empty"));
	});
});
