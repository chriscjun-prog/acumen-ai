import assert from "node:assert/strict";
import { test } from "node:test";
import keyTerms from "../content/dictation-key-terms.json";
import { deepgramListenUrl, dictationKeyTerms } from "../src/core/dictation.ts";
import { TOPICS, type TopicId } from "../src/core/index.ts";

const lists: [string, readonly string[]][] = [...Object.entries(keyTerms.topics), ["combined", keyTerms.combined]];

test("each Topic gets its own key terms, and a session with no Topic gets the combined list", () => {
	assert.deepEqual(Object.keys(keyTerms.topics), TOPICS.map((t) => t.id));
	for (const topic of TOPICS) {
		assert.deepEqual(dictationKeyTerms(topic.id), keyTerms.topics[topic.id as keyof typeof keyTerms.topics]);
		assert.notDeepEqual(dictationKeyTerms(topic.id), keyTerms.combined, topic.id);
	}
	assert.notDeepEqual(dictationKeyTerms("accounting" as TopicId), dictationKeyTerms("lbo" as TopicId));
	assert.deepEqual(dictationKeyTerms(undefined), keyTerms.combined);
	assert.deepEqual(dictationKeyTerms("retired-topic" as TopicId), keyTerms.combined);
});

test("each list stays under 100 terms and inside Deepgram's 500-token keyterm limit", () => {
	for (const [name, terms] of lists) {
		assert.ok(terms.length > 0 && terms.length < 100, `${name} has ${terms.length} terms`);
		assert.equal(new Set(terms).size, terms.length, `${name} repeats a term`);
		assert.ok(terms.every((term) => /^\S(.*\S)?$/.test(term) && !/[,;]/.test(term)), `${name} has a blank or comma-joined term`);
		// A token covers at least one byte, plus one separator per term.
		const bound = terms.reduce((sum, term) => sum + Buffer.byteLength(term) + 1, 0);
		assert.ok(bound <= 500, `${name} may pass 500 tokens (bound ${bound})`);
	}
});

test("the streaming URL sends every term as its own keyterm, intact", () => {
	const terms = ["PP&E", "D&A", "P/E", "treasury stock method"];
	const url = new URL(deepgramListenUrl("en", terms));
	assert.deepEqual(url.searchParams.getAll("keyterm"), terms);
	assert.equal(url.searchParams.get("language"), "en");
	assert.equal(url.searchParams.get("model"), "nova-3");
});
