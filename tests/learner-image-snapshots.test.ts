import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { createHash } from "node:crypto";
import { createCanvas } from "@napi-rs/canvas";
import type { LearnerImage } from "../src/agent/tools/learner-image.ts";
import { annotationPlacementProblem } from "../src/agent/subagents/annotation-svg.ts";
import { embedLearnerImage } from "../src/core/learner-image-svg.ts";
import { chatStore } from "../src/store/chats.ts";
import { jobTools } from "../src/agent/tools/jobs.ts";
import { GET } from "../app/api/chats/[id]/images/[snapshotId]/route.ts";
import type { JobRecord } from "../src/core/contracts.ts";
import type { JobStore } from "../src/core/ports.ts";

const chats: string[] = [];
after(() => {
	for (const id of chats) chatStore.deleteChat(id);
});
function picture(width = 40, height = 30): Buffer {
	const canvas = createCanvas(width, height);
	canvas.getContext("2d").fillRect(0, 0, width, height);
	return canvas.toBuffer("image/png");
}
/** A synthetic in-memory snapshot (the server no longer loads images by path). */
function learnerImage(width = 40, height = 30): LearnerImage {
	const bytes = picture(width, height);
	return {
		path: `synthetic-${width}x${height}.png`,
		snapshotId: createHash("sha256").update(bytes).digest("hex"),
		mimeType: "image/png",
		data: bytes.toString("base64"),
		width,
		height,
	};
}
function newChat() { const chat = chatStore.createChat("Synthetic snapshot regression"); chats.push(chat.id); return chat; }
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><image href="learner-image" width="40" height="30"/><circle cx="5" cy="5" r="2"/></svg>';

describe("session-local learner image snapshots", () => {
	it("stores snapshots by content identity without reordering the sidebar, survives message writes, and serves them per chat", async () => {
		const chat = newChat();
		const a = learnerImage();
		const b = learnerImage(41, 30);
		chatStore.saveImageSnapshot(chat.id, a.snapshotId, a);
		chatStore.saveImageSnapshot(chat.id, a.snapshotId, a);
		chatStore.saveImageSnapshot(chat.id, b.snapshotId, b);
		assert.throws(() => chatStore.saveImageSnapshot(chat.id, "0".repeat(64), a), /Invalid image snapshot identity/);
		assert.equal(chatStore.getChat(chat.id)!.updatedAt, chat.updatedAt, "snapshot writes do not reorder the sidebar");
		chatStore.saveMessages(chat.id, []);
		const record = chatStore.getChat(chat.id)!;
		assert.equal(Object.keys(record.imageSnapshots!).length, 2);
		assert.equal(record.imageSnapshots![a.snapshotId]!.width, 40);
		assert.equal(record.imageSnapshots![b.snapshotId]!.width, 41);
		assert.ok(!("imageSnapshots" in chatStore.listChats().find((item) => item.id === chat.id)!));
		const response = await GET(new Request("http://localhost/snapshot"), { params: Promise.resolve({ id: chat.id, snapshotId: a.snapshotId }) });
		assert.equal(response.status, 200);
		assert.equal(response.headers.get("cache-control"), "private, no-store");
		assert.deepEqual(await response.json(), record.imageSnapshots![a.snapshotId]);
		const other = newChat();
		assert.equal((await GET(new Request("http://localhost/snapshot"), { params: Promise.resolve({ id: other.id, snapshotId: a.snapshotId }) })).status, 404);
		assert.equal((await GET(new Request("http://localhost/snapshot"), { params: Promise.resolve({ id: chat.id, snapshotId: "../file" }) })).status, 404);
	});

	it("stores annotation marks without duplicating the base and exports self-contained SVGs", () => {
		const chat = newChat();
		const image = learnerImage();
		chatStore.saveImageSnapshot(chat.id, image.snapshotId, image);
		chatStore.saveImageSnapshot(chat.id, image.snapshotId, image);
		const one = { svg, image: { path: image.path, snapshotId: image.snapshotId } };
		const two = { ...one, svg: svg.replace('r="2"', 'r="3"') };
		assert.equal(Object.keys(chatStore.getChat(chat.id)!.imageSnapshots!).length, 1);
		assert.ok(!JSON.stringify([one, two]).includes(image.data));
		const exported = embedLearnerImage(one.svg, chatStore.getChat(chat.id)!.imageSnapshots![one.image.snapshotId]!);
		assert.ok(exported.includes(`data:${image.mimeType};base64,${image.data}`));
		assert.ok(!exported.includes('href="learner-image"'));
		assert.equal(embedLearnerImage("<svg><circle/></svg>", image), "<svg><circle/></svg>");
	});
});

describe("visual dispatch", () => {
	it("is idempotent per tool call", async () => {
		let job: JobRecord | undefined;
		let spawned = 0;
		const store = { findJobByToolCallId: () => job, createJob: (input: object) => job = { ...input, id: "job_same" } as JobRecord } as unknown as JobStore;
		const tools = jobTools({ chatId: "x", jobStore: store, spawn: () => spawned++ });
		const a = await tools.visual!.execute("same", { brief: "mark it" });
		assert.deepEqual(await tools.visual!.execute("same", { brief: "mark it" }), a);
		assert.equal(spawned, 1);
	});
});

describe("annotation placement protocol", () => {
	it("counts actual image elements, not comments, CDATA, text, or lookalike attributes", () => {
		assert.equal(annotationPlacementProblem(svg, 40, 30), null);
		for (const impostor of ['<!-- <image href="learner-image"/> -->', '<text><![CDATA[<image href="learner-image"/>]]></text>', '<g data-href="learner-image"/>']) {
			assert.match(annotationPlacementProblem(`<svg>${impostor}</svg>`, 40, 30)!, /exactly once/);
		}
		assert.match(annotationPlacementProblem(svg.replace('</svg>', '<image href="learner-image"/></svg>'), 40, 30)!, /found 2/);
		assert.match(annotationPlacementProblem(svg.replace('width="40" height="30"/>', 'width="20" height="30"/>'), 40, 30)!, /natural/);
		assert.match(annotationPlacementProblem(svg.replace('href="learner-image"', 'href="learner&#45;image"'), 40, 30)!, /literal/);
		const spoofed = svg.replace('href="learner-image"', `href="learner&#45;image" data-note=' href="learner-image"'`);
		assert.match(annotationPlacementProblem(spoofed, 40, 30)!, /literal/);
	});

	it("refuses executable markup and additional file/URL references", () => {
		for (const markup of ['<script>alert(1)</script>', '<foreignObject/>', '<use href="file:///private.png"/>', '<path style="fill:url(https://example.invalid/image)"/>', '<g onclick="alert(1)"/>', '<set attributeName="href" to="file:///private.png"/>', '<g xml:base="file:///private/"/>', '<path style="fill:u\\\\72l(file:///private.png)"/>']) {
			assert.ok(annotationPlacementProblem(svg.replace('</svg>', `${markup}</svg>`), 40, 30));
		}
		assert.ok(annotationPlacementProblem('<!DOCTYPE svg><svg/>', 40, 30));
		assert.ok(annotationPlacementProblem('<?xml-stylesheet type="text/xsl" href="https://example.invalid/style.xsl"?>' + svg, 40, 30));
	});

	it("rejects qualified element and attribute aliases and namespace rebinding", () => {
		for (const markup of [
			'<s:script xmlns:s="http://www.w3.org/2000/svg">alert(1)</s:script>',
			'<s:foreignObject xmlns:s="http://www.w3.org/2000/svg"/>',
			'<s:animate xmlns:s="http://www.w3.org/2000/svg" attributeName="href" to="https://example.invalid"/>',
			'<use xmlns:l="http://www.w3.org/1999/xlink" l:href="https://example.invalid"/>',
			'<use l:href="https://example.invalid"/>',
			'<g xmlns="http://www.w3.org/1999/xhtml"><script>alert(1)</script></g>',
			'<g xmlns:xlink="https://example.invalid/namespace"/>',
		]) assert.ok(annotationPlacementProblem(svg.replace('</svg>', `${markup}</svg>`), 40, 30), markup);
		assert.ok(annotationPlacementProblem(svg.replace('<svg', '<svg xmlns:s="http://www.w3.org/2000/svg"'), 40, 30));
		assert.ok(annotationPlacementProblem(svg.replace('href="learner-image"', 'xlink:href="learner-image"'), 40, 30));
		const standardXlink = svg.replace('<svg', '<svg xmlns:xlink="http://www.w3.org/1999/xlink"').replace('href="learner-image"', 'xlink:href="learner-image"');
		assert.equal(annotationPlacementProblem(standardXlink, 40, 30), null);
	});

	it("embedding preserves comments and replaces only the actual picture", () => {
		const withComment = svg.replace('<image', '<!-- <image href="learner-image"/> --><image');
		const result = embedLearnerImage(withComment, { mimeType: "image/png", data: "AAAA", width: 40, height: 30 });
		assert.ok(result.includes('<!-- <image href="learner-image"/> -->'));
		assert.equal(result.split('data:image/png;base64,AAAA').length, 2);
	});
});
