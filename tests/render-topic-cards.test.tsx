import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { it } from "node:test";
import { parseHTML } from "linkedom";
import { renderToStaticMarkup } from "react-dom/server";
import { TopicCards } from "../components/home.tsx";
import { TOPICS } from "../src/core/topics.ts";

const page = (busy = false, questionError: string | null = null) =>
	parseHTML(`<body>${renderToStaticMarkup(<TopicCards busy={busy} onPractice={() => {}} onQuestion={() => {}} questionError={questionError} />)}</body>`).document;

it("shows one card per Topic in content/topics.json order, each with Learn and Practice", () => {
	const doc = page();
	const cards = [...doc.querySelectorAll('[data-testid^="topic-card-"]')];
	assert.equal(cards.length, 9);
	assert.deepEqual(cards.map((c) => c.getAttribute("data-testid")), TOPICS.map((t) => `topic-card-${t.id}`));
	for (const [i, card] of cards.entries()) {
		const topic = TOPICS[i]!;
		assert.ok(card.textContent?.startsWith(topic.label), `card ${topic.id} is labeled ${topic.label}`);
		const learn = card.querySelector(`[data-testid="topic-learn-${topic.id}"]`);
		assert.equal(learn?.getAttribute("href"), `/chat/new?topic=${topic.id}`, "Learn opens the Topic's goal box");
		assert.equal(learn?.getAttribute("aria-label"), `Learn ${topic.label}`);
		assert.equal(card.querySelector(`[data-testid="topic-practice-${topic.id}"]`)?.getAttribute("aria-label"), `Practice ${topic.label}`);
		assert.equal(card.querySelector(`[data-testid="topic-pick-${topic.id}"]`)?.getAttribute("href"), `/chat/new?mode=practice&topic=${topic.id}`, "Pick ideas opens the Topic's Practice draft");
	}
});

it("Mixed review offers Practice only", () => {
	const entry = page().querySelector('[data-testid="mixed-review"]');
	assert.ok(entry?.textContent?.startsWith("Mixed review"));
	assert.equal(entry?.querySelector('[data-testid="mixed-review-practice"]')?.getAttribute("aria-label"), "Practice Mixed review");
	assert.equal(entry?.querySelectorAll("a, button").length, 1);
});

it("Paste your own question has a box and Practice, which waits for a question, and shows why a paste was refused", () => {
	const entry = page().querySelector('[data-testid="paste-question"]');
	assert.equal(entry?.querySelector("textarea")?.getAttribute("aria-label"), "Paste your own question");
	assert.ok(entry?.querySelector('[data-testid="paste-question-practice"]')?.hasAttribute("disabled"), "nothing to practice yet");
	assert.equal(entry?.querySelector('[role="alert"]'), null);
	assert.equal(page(false, "Can't file this.").querySelector('[data-testid="paste-question-error"]')?.textContent, "Can't file this.");
});

it("a start in progress disables every Practice button", () => {
	const buttons = [...page(true).querySelectorAll("button")];
	assert.equal(buttons.length, 11);
	assert.ok(buttons.every((b) => b.hasAttribute("disabled")));
});
