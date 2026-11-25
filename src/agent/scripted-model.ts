/**
 * THE SCRIPTED MODEL (build plan F1): `LH_SCRIPTED_MODEL=<script.json>`
 * makes every agent run in this server process answer from a script, so
 * the dev server can drive real Learn and Practice turns with no key, for
 * free and the same way every time. Development and verification only:
 * refused under hosted mode and in production.
 *
 * A script is `{ "steps": Step[] }`. Each Step is ONE model call's
 * assistant reply, `{ "content": Block[] }`, where a Block is
 * `{ "type": "text", "text" }` or `{ "type": "toolCall", "name", "arguments" }`.
 * Calls take steps in order across every agent in the process. When the
 * steps run out, each further call replies with EXHAUSTED_TEXT, so a turn
 * always ends.
 *
 * The replies come from pi-ai's own faux core (the fake the tests already
 * script), registered as an ordinary provider so settings, the catalog
 * and every engine resolve it like any keyed provider.
 */

import fs from "node:fs";
import {
	createFauxCore,
	createProvider,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	type Provider,
	type ToolCall,
} from "@earendil-works/pi-ai";
import { hostedMode, HOSTED_ENV } from "../core/hosted.ts";

export const SCRIPTED_MODEL_ENV = "LH_SCRIPTED_MODEL";
/** The one model the script answers as, in every slot. */
export const SCRIPTED_MODEL = Object.freeze({ provider: "scripted", id: "script" });

export type ScriptBlock =
	| { type: "text"; text: string }
	| { type: "toolCall"; name: string; arguments: ToolCall["arguments"] };
export interface ScriptStep {
	content: ScriptBlock[];
}
export interface ModelScript {
	steps: ScriptStep[];
}

export const EXHAUSTED_TEXT = "Scripted model error: the script has no steps left. Restart the server to replay it.";

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

function onlyKeys(value: Record<string, unknown>, allowed: readonly string[], at: string): void {
	const extra = Object.keys(value).filter((key) => !allowed.includes(key));
	if (extra.length) throw new Error(`${at} has unknown field(s) ${extra.join(", ")}; allowed: ${allowed.join(", ")}`);
}

function parseBlock(raw: unknown, at: string): ScriptBlock {
	if (!isRecord(raw)) throw new Error(`${at} must be an object`);
	if (raw.type === "text") {
		onlyKeys(raw, ["type", "text"], at);
		if (typeof raw.text !== "string") throw new Error(`${at}.text must be a string`);
		return { type: "text", text: raw.text };
	}
	if (raw.type === "toolCall") {
		onlyKeys(raw, ["type", "name", "arguments"], at);
		if (typeof raw.name !== "string" || raw.name === "") throw new Error(`${at}.name must be a non-empty string`);
		if (!isRecord(raw.arguments)) throw new Error(`${at}.arguments must be an object`);
		// The script reaches here from JSON.parse, so its arguments are JSON.
		return { type: "toolCall", name: raw.name, arguments: raw.arguments as ToolCall["arguments"] };
	}
	throw new Error(`${at}.type must be "text" or "toolCall"`);
}

/** Parse a script at the boundary. Throws with the path of the first problem. */
export function parseModelScript(raw: unknown): ModelScript {
	if (!isRecord(raw)) throw new Error("the script must be a JSON object { \"steps\": [...] }");
	onlyKeys(raw, ["steps"], "the script");
	if (!Array.isArray(raw.steps) || raw.steps.length === 0) throw new Error("steps must be a non-empty array");
	return {
		steps: raw.steps.map((step, i) => {
			const at = `steps[${i}]`;
			if (!isRecord(step)) throw new Error(`${at} must be an object`);
			onlyKeys(step, ["content"], at);
			if (!Array.isArray(step.content) || step.content.length === 0) throw new Error(`${at}.content must be a non-empty array`);
			return { content: step.content.map((block, j) => parseBlock(block, `${at}.content[${j}]`)) };
		}),
	};
}

/** One pi-ai provider over the script. Each model call takes the next step. */
export function scriptedProvider(script: ModelScript): Provider {
	const core = createFauxCore({
		provider: SCRIPTED_MODEL.provider,
		models: [{ id: SCRIPTED_MODEL.id, name: "Scripted model", reasoning: false }],
	});
	// Build each reply when its call arrives, so timestamps are real. Tool
	// call ids are stable per step; the turn's id minting keeps them unique
	// within a chat.
	core.setResponses(script.steps.map((step, i) => () => {
		const content = step.content.map((block, j) =>
			block.type === "text" ? fauxText(block.text) : fauxToolCall(block.name, block.arguments, { id: `script-${i}-${j}` }));
		return fauxAssistantMessage(content, { stopReason: content.some((block) => block.type === "toolCall") ? "toolUse" : "stop" });
	}));
	const next = () => {
		if (core.getPendingResponseCount() === 0) core.appendResponses([() => fauxAssistantMessage(EXHAUSTED_TEXT)]);
	};
	return createProvider({
		id: SCRIPTED_MODEL.provider,
		name: "Scripted model",
		auth: { apiKey: { name: "Scripted model", resolve: async () => ({ auth: {} }) } },
		models: core.models,
		api: {
			stream: (model, context, options) => { next(); return core.stream(model, context, options); },
			streamSimple: (model, context, options) => { next(); return core.streamSimple(model, context, options); },
		},
	});
}

/** Why this environment may not run a script, or null when it may. */
export function scriptedModelRefusal(env: Record<string, string | undefined>): string | null {
	if (hostedMode(env)) return `${SCRIPTED_MODEL_ENV} is refused when ${HOSTED_ENV}=1`;
	if (env.NODE_ENV === "production") return `${SCRIPTED_MODEL_ENV} is refused when NODE_ENV=production`;
	return null;
}

/** True when the environment asks for the scripted model. */
export function scriptedModelRequested(env: Record<string, string | undefined> = process.env): boolean {
	return !!env[SCRIPTED_MODEL_ENV];
}

type ScriptedGlobal = { __lhScriptedModel?: { path: string; provider: Provider; steps: number } };

/**
 * The process-wide scripted provider, or null when LH_SCRIPTED_MODEL is
 * unset. Loads and validates the file once per path; the one provider
 * (and its step queue) lives on globalThis, so every server module
 * instance shares it. Throws on a refused environment or a bad file. The
 * first call runs in the startup hook (instrumentation.ts), so the throw
 * stops the server before it serves a request.
 */
export function scriptedModel(env: Record<string, string | undefined> = process.env): { provider: Provider; steps: number } | null {
	const file = env[SCRIPTED_MODEL_ENV];
	if (!file) return null;
	const refusal = scriptedModelRefusal(env);
	if (refusal) throw new Error(refusal);
	const global = globalThis as typeof globalThis & ScriptedGlobal;
	if (global.__lhScriptedModel?.path === file) return global.__lhScriptedModel;
	let text: string;
	try { text = fs.readFileSync(file, "utf8"); }
	catch (err) { throw new Error(`${SCRIPTED_MODEL_ENV}: cannot read ${file}: ${(err as Error).message}`); }
	let script: ModelScript;
	try { script = parseModelScript(JSON.parse(text)); }
	catch (err) { throw new Error(`${SCRIPTED_MODEL_ENV}: invalid script ${file}: ${(err as Error).message}`); }
	global.__lhScriptedModel = { path: file, provider: scriptedProvider(script), steps: script.steps.length };
	return global.__lhScriptedModel;
}
