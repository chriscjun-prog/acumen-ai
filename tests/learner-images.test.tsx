/**
 * Learner images in the lesson (issue #363) — deterministic, zero network:
 *
 *   The server no longer reads learner images by path (show_image and the
 *   visual tool's `image` input are removed). What remains:
 *   1. the visual maker's placeholder protocol for an in-memory LearnerImage
 *      (fake model + fake headless) and one REAL resvg render of an
 *      embedded raster
 *   2. the job runner ignores an `image` left in an older visual record
 *   3. the cards (old records still render): no invert switch on images,
 *      the ImageCard chrome
 *
 * Cleanup follows tests/demos.test.tsx (created chat/job files removed in
 * after(); overrides reset in finally blocks).
 */

import React from "react";
(globalThis as Record<string, unknown>).React = React; // tsx classic-JSX shim (see render-cards.test.tsx)

import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import * as photon from "@silvia-odwyer/photon-node";
import {
	createFauxCore,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	type FauxResponseStep,
	type ImageContent,
	type TranscriptContext,
} from "@earendil-works/pi-ai";
import { renderToStaticMarkup } from "react-dom/server";
import { PATHS } from "../config.ts";
import { createHash } from "node:crypto";
import type { LearnerImage } from "../src/agent/tools/learner-image.ts";
import { embedLearnerImage } from "../src/core/learner-image-svg.ts";
import { LEARNER_IMAGE_HREF, runVisualMaker } from "../src/agent/subagents/visual-maker.ts";
import { headlessOverride, realHeadless, type HeadlessApi } from "../src/agent/subagents/headless.ts";
import { createJobRunner, visualModelOverride } from "../src/agent/subagents/runner.ts";
import { isSubagentFailure, type JobRecord, type SteerMessage, type VisualResult } from "../src/core/contracts.ts";
import type { PiEngine } from "../src/agent/models.ts";
import { chatStore } from "../src/store/chats.ts";
import { jobStore } from "../src/store/jobs.ts";
import { VisualOutputCard } from "../components/artifacts/visual-card.tsx";
import { ImageCard, ImagePresentation, imageDownloadName, imageSvgDocument } from "../components/artifacts/image-card.tsx";
import { artifactRenderers } from "../components/artifacts/index.ts";

// The key-presence gate (see demos.test.tsx): the runner's model checks
// read env-first truth.
process.env.OPENROUTER_API_KEY ??= "test-key-presence-gate";

const JOBS_DIR = path.join(PATHS.data, "jobs");
const createdChats: string[] = [];
const createdJobs: string[] = [];

after(() => {
	for (const id of createdChats) fs.rmSync(path.join(PATHS.chats, `${id}.json`), { force: true });
	for (const id of createdJobs) fs.rmSync(path.join(JOBS_DIR, `${id}.json`), { force: true });
	headlessOverride.current = undefined;
	visualModelOverride.current = undefined;
});

// ─── fixtures ────────────────────────────────────────────────────────────────

/** Left half yellow, right half blue — enough structure to check placement. */
function raster(width: number, height: number, mime: "image/png" | "image/jpeg" | "image/webp" = "image/png"): Buffer {
	const canvas = createCanvas(width, height);
	const context = canvas.getContext("2d");
	context.fillStyle = "#1144cc";
	context.fillRect(0, 0, width, height);
	context.fillStyle = "#ffcc00";
	context.fillRect(0, 0, Math.ceil(width / 2), height);
	return canvas.toBuffer(mime as "image/png");
}

/** An in-memory learner image (the annotation seam's input type). */
function learnerImage(name: string, bytes: Buffer, width: number, height: number): LearnerImage {
	return {
		path: `/synthetic/${name}`,
		snapshotId: createHash("sha256").update(bytes).digest("hex"),
		mimeType: "image/png",
		data: bytes.toString("base64"),
		width,
		height,
	};
}

function pixel(png: Buffer, x: number, y: number): [number, number, number] {
	const image = photon.PhotonImage.new_from_byteslice(png);
	try {
		const at = (y * image.get_width() + x) * 4;
		const raw = image.get_raw_pixels();
		return [raw[at]!, raw[at + 1]!, raw[at + 2]!];
	} finally {
		image.free();
	}
}

/** A faux engine that snapshots every provider-facing context. */
function scripted(steps: FauxResponseStep[]) {
	const faux = createFauxCore({ tokenSize: { min: 64, max: 64 } });
	faux.setResponses(steps);
	const base = faux.getModel();
	const requests: TranscriptContext[] = [];
	const engine: PiEngine = {
		model: { ...base, input: ["text", "image"] },
		streamFn: (model, context, options) => {
			requests.push(structuredClone(context));
			return faux.streamSimple(model, context, options);
		},
	};
	return { engine, requests };
}

function images(context: TranscriptContext): ImageContent[] {
	return context.messages.flatMap((message) =>
		Array.isArray(message.content) ? message.content.filter((part): part is ImageContent => part.type === "image") : [],
	);
}

function text(context: TranscriptContext): string {
	return context.messages
		.map((message) =>
			typeof message.content === "string"
				? message.content
				: message.content
						.filter((part) => part.type === "text")
						.map((part) => (part as { text: string }).text)
						.join("\n"),
		)
		.join("\n");
}

function fakeHeadless(): HeadlessApi & { svgCalls: string[] } {
	const svgCalls: string[] = [];
	return {
		svgCalls,
		available: () => true,
		unavailableReason: () => null,
		runDemo: async () => {
			throw new Error("unexpected demo run");
		},
		renderSvg: async (svg) => {
			svgCalls.push(svg);
			return raster(4, 3);
		},
		renderPdfPages: async () => {
			throw new Error("unexpected pdf render");
		},
	};
}

const MARKED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30" viewBox="0 0 40 30"><image href="${LEARNER_IMAGE_HREF}" x="0" y="0" width="40" height="30"/><circle cx="10" cy="15" r="6" fill="none" stroke="red" stroke-width="2"/></svg>`;
const UNPLACED_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><circle cx="10" cy="15" r="6"/></svg>';

// ─── 1. the visual maker with an in-memory image ────────────────────────────

describe("visual maker with a learner image (fake model + fake headless)", () => {
	it("shows the maker the picture and swaps the placeholder in for render and delivery", async () => {
		const image = learnerImage("maker.png", raster(40, 30), 40, 30);
		const headless = fakeHeadless();
		const { engine, requests } = scripted([
			fauxAssistantMessage([fauxToolCall("write_svg", { svg: UNPLACED_SVG }, { id: "w0" })], { stopReason: "toolUse" }),
			fauxAssistantMessage(
				[fauxToolCall("write_svg", { svg: MARKED_SVG }, { id: "w1" }), fauxToolCall("render_svg", {}, { id: "r1" })],
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage([fauxText("Circled the yellow half.")]),
		]);
		const result = await runVisualMaker({ brief: "Circle the yellow half.", image }, { engine, headless });

		assert.match(text(requests[0]!), /ANNOTATING THE LEARNER'S IMAGE/, "the image doctrine joins the system prompt");
		assert.match(text(requests[0]!), /The learner's image follows: 40×30 px/);
		assert.equal(images(requests[0]!).length, 1, "the maker sees the picture up front");
		assert.match(text(requests[1]!), /must place the learner's image exactly once .*\(found 0\)/, "an unplaced SVG is refused");

		const dataUri = `data:image/png;base64,${image.data}`;
		assert.equal(headless.svgCalls.length, 1);
		assert.ok(headless.svgCalls[0]!.includes(`href="${dataUri}"`), "the render carries the real picture");
		assert.ok(!headless.svgCalls[0]!.includes(`href="${LEARNER_IMAGE_HREF}"`));
		assert.equal(result.svg, MARKED_SVG, "saved SVG references the session snapshot, without repeating its bytes");
		assert.equal(embedLearnerImage(result.svg, image), MARKED_SVG.replace(`href="${LEARNER_IMAGE_HREF}"`, `href="${dataUri}"`));
		assert.deepEqual(result.image, { path: image.path, snapshotId: image.snapshotId });
		assert.equal(result.notes, "Circled the yellow half.");
		assert.ok(!requests.some((request) => text(request).includes(image.data)), "the base64 never enters the model's text");
	});

	it("refuses an edit that drops the placement and keeps the SVG unchanged", async () => {
		const image = learnerImage("edit.png", raster(40, 30), 40, 30);
		const headless = fakeHeadless();
		const { engine, requests } = scripted([
			fauxAssistantMessage(
				[fauxToolCall("write_svg", { svg: MARKED_SVG }, { id: "w1" }), fauxToolCall("render_svg", {}, { id: "r1" })],
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage(
				[fauxToolCall("edit_svg", { old_text: `href="${LEARNER_IMAGE_HREF}"`, new_text: 'href="photo.png"' }, { id: "e1" })],
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage([fauxText("Kept the original placement.")]),
		]);
		const result = await runVisualMaker({ brief: "b", image }, { engine, headless });
		assert.match(text(requests[2]!), /ERROR: edit not applied — the image must use exactly one href/);
		assert.equal(result.svg, MARKED_SVG, "the delivered SVG still references the picture");
		assert.equal(headless.svgCalls.length, 1, "no re-render: the SVG never changed");
	});

	it("without an image the result carries no image field", async () => {
		const { engine } = scripted([
			fauxAssistantMessage(
				[fauxToolCall("write_svg", { svg: UNPLACED_SVG }, { id: "w1" }), fauxToolCall("render_svg", {}, { id: "r1" })],
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage([fauxText("Done.")]),
		]);
		const result = await runVisualMaker({ brief: "b" }, { engine, headless: fakeHeadless() });
		assert.equal(result.svg, UNPLACED_SVG);
		assert.ok(!("image" in result));
	});
});

describe("native render of an embedded learner image (real resvg)", () => {
	it("native-only annotation rendering refuses malformed SVG without a browser fallback", async () => {
		await assert.rejects(realHeadless.renderSvg("<svg><unclosed>", { nativeOnly: true }));
	});
	it("draws the picture under the marks", async () => {
		const image = learnerImage("resvg.png", raster(40, 30), 40, 30);
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><image href="data:${image.mimeType};base64,${image.data}" x="0" y="0" width="40" height="30"/></svg>`;
		const png = await realHeadless.renderSvg(svg, { nativeOnly: true });
		const [lr, lg, lb] = pixel(png, 5, 15);
		const [rr, rg, rb] = pixel(png, 35, 15);
		assert.ok(lr > 200 && lg > 150 && lb < 80, `left half is the picture's yellow (got ${lr},${lg},${lb})`);
		assert.ok(rr < 80 && rb > 150, `right half is the picture's blue (got ${rr},${rg},${rb})`);
	});
});

describe("visual job runner with an old image record", () => {
	function testRunner() {
		const steers: SteerMessage[] = [];
		const runner = createJobRunner({
			chatStore,
			jobStore,
			deliver: async (steer) => {
				steers.push(steer);
				const jobId = (steer.details as { jobId: string }).jobId;
				const job = jobStore.getJob(jobId);
				if (job && job.status === "running") {
					const failed = job.result ? isSubagentFailure(job.kind, job.result as never) : true;
					jobStore.updateJob(jobId, { status: failed ? "error" : "done", activity: failed ? "failed" : "delivered" });
				}
			},
		});
		return { steers, runner };
	}

	function visualChat(title: string, input: { brief: string; image: string }) {
		const chat = chatStore.createChat(title);
		createdChats.push(chat.id);
		chatStore.saveMessages(chat.id, [
			{ id: "u1", role: "user", content: "mark my photo", timestamp: 1 } as never,
			{
				id: "a1",
				role: "assistant",
				content: [{ type: "toolCall", id: "call-vi", name: "visual", arguments: input as never }],
				api: "openai-completions",
				provider: "openrouter",
				model: "test",
				usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				stopReason: "stop",
				timestamp: 1,
			} as never,
			{
				id: "r1",
				role: "toolResult",
				toolCallId: "call-vi",
				toolName: "visual",
				content: [{ type: "text", text: "Dispatched." }],
				details: "Dispatched.",
				isError: false,
				timestamp: 1,
			} as never,
		]);
		const job = jobStore.createJob({ kind: "visual", chatId: chat.id, toolCallId: "call-vi", input });
		createdJobs.push(job.id);
		return job;
	}

	it("ignores an image path left in an older record: draws from scratch and reads no file", async () => {
		const job = visualChat("Test: old annotate record", { brief: "Circle the yellow half.", image: "/synthetic/never-read.png" });
		headlessOverride.current = fakeHeadless();
		const { engine, requests } = scripted([
			fauxAssistantMessage(
				[fauxToolCall("write_svg", { svg: UNPLACED_SVG }, { id: "w1" }), fauxToolCall("render_svg", {}, { id: "r1" })],
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage([fauxText("Drew it.")]),
		]);
		visualModelOverride.current = engine;
		const { steers, runner } = testRunner();
		try {
			await runner.runJob(job.id);
		} finally {
			headlessOverride.current = undefined;
			visualModelOverride.current = undefined;
		}
		const result = jobStore.getJob(job.id)!.result as VisualResult;
		assert.equal(result.svg, UNPLACED_SVG);
		assert.ok(!("image" in result), "no annotation without a loaded image");
		assert.ok(!text(requests[0]!).includes("ANNOTATING THE LEARNER'S IMAGE"), "the maker gets no image doctrine");
		assert.equal(images(requests[0]!).length, 0, "no picture reaches the maker");
		assert.equal(chatStore.getChat(job.chatId)?.imageSnapshots, undefined, "no snapshot is stored");
		assert.equal(steers.length, 1);
		assert.equal(jobStore.getJob(job.id)!.status, "done");
	});
});

// ─── 3. the cards ────────────────────────────────────────────────────────────

describe("image cards", () => {
	const details = {
		path: "/Users/learner/Photos/IMG_0042.HEIC.jpeg",
		caption: "Your breadboard",
		mimeType: "image/png" as const,
		data: raster(40, 30).toString("base64"),
		width: 40,
		height: 30,
	};

	it("an annotated image shows no invert switch and never inverts", () => {
		const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><circle cx="50" cy="50" r="20"/></svg>';
		const html = renderToStaticMarkup(<VisualOutputCard output={{ svg, image: { path: "/a.png", snapshotId: "0".repeat(64) } }} initialInverted />);
		assert.ok(!html.includes("toggle-invert-figure-brightness"), "no invert switch");
		assert.ok(!html.includes("hue-rotate"), "a pinned inversion is ignored for photos");
		assert.match(html, /Image snapshot could not be loaded/);
	});

	it("show_image renders the picture with its caption, download, and no invert switch", () => {
		const html = renderToStaticMarkup(
			<ImagePresentation image={details} />,
		);
		assert.ok(html.includes(`src="data:image/png;base64,${details.data}"`));
		assert.match(html, /alt="Your breadboard"/);
		assert.match(html, /width="40" height="30"/);
		assert.match(html, />Image</);
		assert.match(html, /data-testid="image-caption">Your breadboard</);
		assert.match(html, /data-testid="image-download"/);
		assert.ok(!html.includes("invert"), "no invert switch");
		assert.ok(!html.includes('data-testid="image-open"'), "fullscreen needs the session overlay context");
	});

	for (const [width, height] of [[600, 1600], [1600, 400], [40, 30]] as const) {
		it(`inline ${width}×${height}: caps height with automatic aspect-preserving sizing, without rewriting natural dimensions`, () => {
			const html = renderToStaticMarkup(<ImagePresentation image={{ ...details, width, height }} />);
			assert.ok(html.includes('class="block h-auto w-auto max-h-[60vh] max-w-full"'));
			assert.ok(html.includes(`width="${width}" height="${height}"`));
			assert.ok(html.includes(`src="data:image/png;base64,${details.data}"`));
			assert.ok(!html.includes('object-cover'), 'never crop');
		});
	}

	it("a failed call keeps the quiet tool-call card with the path; a malformed output falls back", () => {
		const failed = renderToStaticMarkup(
			<ImageCard part={{ type: "tool-show_image", state: "output-error", toolCallId: "c2", input: { path: "~/gone.png" } }} />,
		);
		assert.match(failed, /data-testid="tool-call-card"/);
		assert.match(failed, /~\/gone\.png/);
		const malformed = renderToStaticMarkup(
			<ImageCard part={{ type: "tool-show_image", state: "output-available", toolCallId: "c3", output: { path: "x" } }} />,
		);
		assert.match(malformed, /Image shown, but it could not be displayed/);
	});

	it("download names keep the stem with the stored format; the fullscreen document is a sized SVG", () => {
		assert.equal(imageDownloadName(details), "IMG_0042.HEIC.png");
		assert.equal(imageDownloadName({ path: "C:\\scans\\page 3.bmp", mimeType: "image/jpeg" }), "page 3.jpg");
		assert.equal(imageDownloadName({ path: "/tmp/noext", mimeType: "image/png" }), "noext.png");
		const doc = imageSvgDocument(details);
		assert.match(doc, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="40" height="30" viewBox="0 0 40 30">/);
		assert.ok(doc.includes(`href="data:image/png;base64,${details.data}"`));
		assert.ok(!doc.includes('60vh'), 'fullscreen document does not inherit inline sizing');
	});

	it("the registry renders show_image parts with the image card", () => {
		assert.equal(artifactRenderers.show_image, ImageCard);
	});
});
