/** Offline integration contracts at the provider boundary: real shared image
 * processing, faux model streams, synthetic rasters, and fake headless I/O.
 * No real browser, provider, learner data, or ambient credentials are used. */
import assert from "node:assert/strict";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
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
import type { PiEngine } from "../src/agent/models.ts";
import type { ModelImageResizeOptions } from "../src/agent/image-processing/index.ts";
import type { HeadlessApi } from "../src/agent/subagents/headless.ts";

// Install storage/auth seams BEFORE importing the agent composition root.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lh-agent-image-paths-"));
const originalEnv = process.env;
const originalFetch = globalThis.fetch;
fs.mkdirSync(path.join(scratch, "home"));
fs.writeFileSync(path.join(scratch, "auth.json"), "{}");
process.env = {
	...(originalEnv.NODE_TEST_CONTEXT ? { NODE_TEST_CONTEXT: originalEnv.NODE_TEST_CONTEXT } : {}),
	...(originalEnv.NODE_OPTIONS ? { NODE_OPTIONS: originalEnv.NODE_OPTIONS } : {}),
	NODE_ENV: "test",
	HOME: path.join(scratch, "home"),
	LH_DATA_DIR: path.join(scratch, "data"),
	LH_AUTH_FILE: path.join(scratch, "auth.json"),
};
globalThis.fetch = async () => { throw new Error("CLOSED: unexpected network request"); };
after(() => {
	process.env = originalEnv;
	globalThis.fetch = originalFetch;
	fs.rmSync(scratch, { recursive: true, force: true });
});

const { runVisualMaker } = await import("../src/agent/subagents/visual-maker.ts");

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="4800" height="120" viewBox="0 0 4800 120"><rect width="4800" height="120" fill="white"/></svg>';
const CUSTOM_RESIZE = { maxWidth: 320, maxHeight: 200 };

function png(width: number, height: number): Buffer {
	const canvas = createCanvas(width, height);
	const context = canvas.getContext("2d");
	context.fillStyle = "#336699";
	context.fillRect(0, 0, width, height);
	return canvas.toBuffer("image/png");
}

function dimensions(image: ImageContent): { width: number; height: number } {
	const decoded = photon.PhotonImage.new_from_byteslice(Buffer.from(image.data, "base64"));
	try {
		return { width: decoded.get_width(), height: decoded.get_height() };
	} finally { decoded.free(); }
}

function images(context: TranscriptContext): ImageContent[] {
	return context.messages.flatMap((message) => Array.isArray(message.content)
		? message.content.filter((part): part is ImageContent => part.type === "image")
		: []);
}

function text(context: TranscriptContext): string {
	return context.messages.map((message) => typeof message.content === "string"
		? message.content
		: message.content.filter((part) => part.type === "text").map((part) => part.text).join("\n")).join("\n");
}

function scripted(steps: FauxResponseStep[], resize?: ModelImageResizeOptions, vision = true) {
	const faux = createFauxCore({ tokenSize: { min: 64, max: 64 } });
	faux.setResponses(steps);
	const base = faux.getModel();
	const model: PiEngine["model"] = {
		...base,
		input: vision ? ["text", "image"] : ["text"],
		...(resize ? { inputLimits: { ...base.inputLimits, images: { ...base.inputLimits?.images, resize } } } : {}),
	};
	const requests: TranscriptContext[] = [];
	const engine: PiEngine = {
		model,
		streamFn: (model, context, options) => {
			// Snapshot the actual provider-facing context, not mutable agent state.
			requests.push(structuredClone(context));
			return faux.streamSimple(model, context, options);
		},
	};
	return { engine, requests };
}

function fakeHeadless(rendered: Buffer | ((page: number) => Buffer)) {
	const svgCalls: string[] = [];
	const pdfCalls: number[][] = [];
	const headless: HeadlessApi = {
		available: () => true,
		unavailableReason: () => null,
		runDemo: async () => { throw new Error("unexpected browser execution"); },
		renderSvg: async (svg) => {
			svgCalls.push(svg);
			return typeof rendered === "function" ? rendered(1) : rendered;
		},
		renderPdfPages: async (_file, pages) => {
			pdfCalls.push([...pages]);
			return pages.map((page) => ({ page, png: typeof rendered === "function" ? rendered(page) : rendered }));
		},
	};
	return { headless, svgCalls, pdfCalls };
}

function assertProcessedImage(context: TranscriptContext, expected: { width: number; height: number }, raw: Buffer): void {
	const parts = images(context);
	assert.equal(parts.length, 1, "exactly one successful image reaches the faux provider");
	assert.deepEqual(dimensions(parts[0]!), expected);
	assert.ok(Buffer.byteLength(parts[0]!.data, "utf8") < 4.5 * 1024 * 1024);
	assert.notEqual(parts[0]!.data, raw.toString("base64"), "the oversized raw raster is never sent");
	assert.match(text(context), /\[Image: original \d+x\d+, displayed at \d+x\d+\. Multiply coordinates by/);
}

for (const [label, resize, expected] of [
	["native defaults", undefined, { width: 2000, height: 50 }],
	["active-model overrides", CUSTOM_RESIZE, { width: 320, height: 8 }],
] as const) {
	for (const forced of [false, true]) {
		test(`visual maker ${forced ? "forced-final" : "explicit render_svg"} path processes images using ${label}`, async () => {
			const bytes = png(4800, 120);
			const { headless, svgCalls } = fakeHeadless(bytes);
			const steps: FauxResponseStep[] = forced ? [
				fauxAssistantMessage([fauxToolCall("write_svg", { svg: SVG }, { id: "write-1" })], { stopReason: "toolUse" }),
				fauxAssistantMessage([fauxText("Premature notes without inspection.")]),
				fauxAssistantMessage([fauxText("Confirmed after inspecting the final render.")]),
			] : [
				fauxAssistantMessage([
					fauxToolCall("write_svg", { svg: SVG }, { id: "write-1" }),
					fauxToolCall("render_svg", {}, { id: "render-1" }),
				], { stopReason: "toolUse" }),
				fauxAssistantMessage([fauxText("Confirmed after inspecting the render.")]),
			];
			const { engine, requests } = scripted(steps, resize);
			const result = await runVisualMaker({ brief: "One precise synthetic figure." }, { engine, headless });
			assert.equal(requests.length, forced ? 3 : 2);
			assert.deepEqual(svgCalls, [SVG]);
			assertProcessedImage(requests.at(-1)!, expected, bytes);
			assert.equal(result.svg, SVG);
			assert.match(result.notes!, /^Confirmed after inspecting/);
			assert.equal(requests.at(-1)!.messages.at(-1)!.role, "user");
			if (forced) {
				assert.deepEqual(images(requests[1]!), [], "premature finish did not see an image yet");
				assert.match(text(requests[2]!), /You finished without looking at a render of your final SVG/);
			} else {
				assert.match(text(requests[1]!), /Here is the current render of your SVG/);
				assert.equal(requests[1]!.messages.at(-2)!.role, "toolResult");
			}
		});
	}
}

for (const forced of [false, true]) {
	test(`visual maker ${forced ? "forced-final" : "explicit render_svg"} processing failure never verifies or delivers the SVG`, async () => {
		const { headless, svgCalls } = fakeHeadless(Buffer.from("corrupt render"));
		const steps: FauxResponseStep[] = [
			fauxAssistantMessage([
				fauxToolCall("write_svg", { svg: SVG }, { id: "write-1" }),
				...(!forced ? [fauxToolCall("render_svg", {}, { id: "render-1" })] : []),
			], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("Unverified claim that the picture is correct.")]),
		];
		const { engine, requests } = scripted(steps);
		const activity: string[] = [];
		const result = await runVisualMaker({ brief: "One synthetic figure." }, { engine, headless, onActivity: (line) => activity.push(line) });
		assert.equal(requests.length, 2);
		assert.ok(requests.every((request) => images(request).length === 0));
		assert.equal(result.svg, "");
		assert.match(result.notes!, /^FAILED: inspecting the final SVG failed/);
		assert.match(result.notes!, /Image omitted:/);
		assert.ok(!activity.some((line) => line.includes("inspecting")), "a failed image is never marked inspected");
		assert.equal(svgCalls.length, forced ? 1 : 2, "an explicit processing failure leaves the final-SVG gate unsatisfied");
		if (!forced) assert.match(text(requests[1]!), /RENDER ERROR.*Image omitted:/);
	});
}
