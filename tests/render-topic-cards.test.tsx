import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { it } from "node:test";
import { parseHTML } from "linkedom";
import { renderToStaticMarkup } from "react-dom/server";
import { TopicCards } from "../components/home.tsx";
import { TOPICS } from "../src/core/topics.ts";

const page = (busy = false) => parseHTML(`<body>${renderToStaticMarkup(<TopicCards busy={busy} onPractice={() => {}} />)}</body>`).document;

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

it("Free for all offers Practice only", () => {
	const entry = page().querySelector('[data-testid="free-for-all"]');
	assert.ok(entry?.textContent?.includes("Free for all"));
	assert.ok(entry?.querySelector('[data-testid="free-for-all-practice"]'));
	assert.equal(entry?.querySelectorAll("a, button").length, 1);
});

it("a start in progress disables every Practice button", () => {
	const buttons = [...page(true).querySelectorAll("button")];
	assert.equal(buttons.length, 10);
	assert.ok(buttons.every((b) => b.hasAttribute("disabled")));
});
