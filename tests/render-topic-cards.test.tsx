import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { it } from "node:test";
import { parseHTML } from "linkedom";
import { renderToStaticMarkup } from "react-dom/server";
import { TopicCards } from "../components/home.tsx";
import { LEVELS, TOPICS } from "../src/core/topics.ts";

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

it("links to the knowledge graph page only while a deck's plugin draws one", () => {
	const linked = parseHTML(`<body>${renderToStaticMarkup(<TopicCards busy={false} onPractice={() => {}} onQuestion={() => {}} graphPage="/plugins/ib/graph" />)}</body>`).document;
	assert.equal(linked.querySelector('[data-testid="graph-page-link"]')?.getAttribute("href"), "/plugins/ib/graph");
	assert.ok(linked.querySelector('[data-testid="graph-page-entry"]')?.textContent?.includes("Knowledge graph"));
	assert.equal(page().querySelector('[data-testid="graph-page-link"]'), null);
});

it("a start in progress disables every Practice button", () => {
	const buttons = [...page(true).querySelectorAll("button")];
	assert.equal(buttons.length, 11);
	assert.ok(buttons.every((b) => b.hasAttribute("disabled")));
});

it("a Topic card shows its plugin line, a card with no line shows none, and Mixed review never has one", () => {
	const lines = { accounting: "142 / 380 cards · 12 to revisit", "mixed-review": "never shown" };
	const doc = parseHTML(`<body>${renderToStaticMarkup(<TopicCards busy={false} onPractice={() => {}} onQuestion={() => {}} lines={lines} />)}</body>`).document;
	assert.equal(doc.querySelector('[data-testid="topic-card-accounting"] [data-testid="topic-line-accounting"]')?.textContent, lines.accounting);
	assert.deepEqual([...doc.querySelectorAll('[data-testid^="topic-line-"]')].map((e) => e.getAttribute("data-testid")), ["topic-line-accounting"]);
	const mixed = doc.querySelector('[data-testid="mixed-review"]');
	assert.ok(mixed && !mixed.textContent?.includes("never shown"));
	assert.equal(page().querySelectorAll('[data-testid^="topic-line-"]').length, 0, "no lines given, no line rendered");
});

it("with a deck, each Topic card offers Easy, Medium and Hard, and a start in progress disables them too", () => {
	const levelsPage = (busy: boolean) => parseHTML(`<body>${renderToStaticMarkup(<TopicCards busy={busy} onPractice={() => {}} onQuestion={() => {}} levels={LEVELS} />)}</body>`).document;
	const doc = levelsPage(false);
	for (const topic of TOPICS) {
		const buttons = [...doc.querySelectorAll(`[data-testid^="topic-level-${topic.id}-"]`)];
		assert.deepEqual(buttons.map((b) => b.textContent), ["Easy", "Medium", "Hard"]);
		assert.equal(doc.querySelector(`[data-testid="topic-level-${topic.id}-hard"]`)?.getAttribute("aria-label"), `Practice Hard ${topic.label} cards`);
	}
	assert.equal(doc.querySelector('[data-testid="mixed-review"]')?.querySelectorAll("button").length, 1, "Mixed review takes every Level, so it offers none");
	assert.equal(page().querySelectorAll('[data-testid^="topic-level-"]').length, 0, "no deck, no Levels");
	const busy = [...levelsPage(true).querySelectorAll("button")];
	assert.equal(busy.length, 11 + 9 * 3);
	assert.ok(busy.every((b) => b.hasAttribute("disabled")));
});
