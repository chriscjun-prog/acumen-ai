import assert from "node:assert/strict";
import { it } from "node:test";
import type { GraphChain, GraphNode } from "../src/core/contracts.ts";
import { taughtInTopic } from "../src/core/topics.ts";

const node = (id: string, ...chats: string[]): GraphNode => ({ id, name: id, statement: id, aliases: [], createdAt: "", provenance: chats.map((chatId) => ({ chatId, messageId: "" })) });
const chain = (id: string, premises: string[], conclusion: string): GraphChain => ({ id, premises, conclusion, provenance: [], createdAt: "" });

it("Pick ideas lists only what the Topic's own sessions taught, and chains made only of those ideas", () => {
	const graph = {
		propositions: [
			node("n_acc", "chat_accounting"),
			node("n_shared", "src_curriculum", "chat_dcf", "chat_accounting"),
			node("n_dcf", "chat_dcf"),
			node("n_curriculum", "src_curriculum"),
		],
		chains: [chain("arg_in", ["n_acc"], "n_shared"), chain("arg_mixed", ["n_acc", "n_dcf"], "n_shared"), chain("arg_out", ["n_dcf"], "n_curriculum")],
	};
	const shown = taughtInTopic(graph, new Set(["chat_accounting"]));
	assert.deepEqual(shown.propositions.map((n) => n.id), ["n_acc", "n_shared"]);
	assert.deepEqual(shown.chains.map((c) => c.id), ["arg_in"]);
	assert.deepEqual(taughtInTopic(graph, new Set()), { propositions: [], chains: [] });
});
