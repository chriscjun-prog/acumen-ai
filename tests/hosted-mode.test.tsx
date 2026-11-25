/**
 * Acumen hosted mode (LH_HOSTED=1): the learner cannot bring keys, sign in
 * with a subscription, configure a custom provider or override prompts.
 * The server refuses those routes; the UI hides them. Unset = unchanged.
 */
import React from "react";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup as renderStatic } from "react-dom/server";
import { NextRequest } from "next/server";
import { proxy } from "../proxy.ts";
import { hostedMode, HOSTED_UNAVAILABLE_NOTICE } from "../src/core/hosted.ts";
import { hostedRouteRefused } from "../src/server/hosted-access.ts";
import { HostedProvider } from "../components/hosted.tsx";
import { InteractionLayersProvider } from "../components/interaction-layers.tsx";
import { SettingsDialogBody } from "../components/settings/settings-dialog.tsx";
import { AgentSection } from "../components/settings/agent-section.tsx";
import { ZeroKeysPill } from "../components/setup-cta.tsx";

function withEnv<T>(values: Record<string, string | undefined>, run: () => T): T {
	const saved = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
	for (const [key, value] of Object.entries(values)) {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
	try { return run(); } finally {
		for (const [key, value] of Object.entries(saved)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
	}
}

const render = (hosted: boolean, node: React.ReactNode) =>
	renderStatic(<HostedProvider hosted={hosted}><InteractionLayersProvider>{node}</InteractionLayersProvider></HostedProvider>);

describe("hostedMode", () => {
	it("is on only for exactly LH_HOSTED=1", () => {
		assert.equal(hostedMode({ LH_HOSTED: "1" }), true);
		for (const value of [undefined, "", "0", "true", "yes", " 1"]) assert.equal(hostedMode({ LH_HOSTED: value }), false, String(value));
		assert.match(HOSTED_UNAVAILABLE_NOTICE, /isn't available right now/);
	});
});

describe("hostedRouteRefused", () => {
	const hosted = { LH_HOSTED: "1" };
	it("refuses key, subscription, custom-provider and prompt routes, including subpaths", () => {
		for (const path of [
			"/api/keys", "/api/keys/", "/api/keys/OPENAI_API_KEY", "/api/keys/DEEPGRAM_API_KEY",
			"/api/subscriptions", "/api/subscriptions/browser",
			"/api/custom-provider",
			"/api/settings/prompts", "/api/settings/prompts/teacher/05-method.md",
		]) assert.equal(hostedRouteRefused(path, hosted), true, path);
	});
	it("normalizes encoded, doubled-slash and mixed-case paths before matching", () => {
		for (const path of ["/api/%6Beys", "/api/k%65ys/OPENAI_API_KEY", "//api//keys", "/api/settings//prompts/", "/API/Keys", "/api/subscriptions%2Fbrowser", "/api/%E0%A4%A"]) {
			assert.equal(hostedRouteRefused(path, hosted), true, path);
		}
	});
	it("leaves every other route alone, including lookalikes", () => {
		for (const path of ["/api/chats", "/api/models", "/api/settings", "/api/settings/agent", "/api/settings/models", "/api/stt/token", "/api/keysmith", "/api/settings/promptsx", "/api/plugins"]) {
			assert.equal(hostedRouteRefused(path, hosted), false, path);
		}
	});
	it("refuses nothing when hosted mode is off", () => {
		assert.equal(hostedRouteRefused("/api/keys", {}), false);
		assert.equal(hostedRouteRefused("/api/settings/prompts", { LH_HOSTED: "0" }), false);
	});
});

describe("proxy in hosted mode", () => {
	const browser = { LH_DESKTOP_SERVER: undefined, LH_DESKTOP_API_SECRET: undefined };
	it("answers a same-origin key write, a subscription status read and a prompt override with 404", () => {
		withEnv({ ...browser, LH_HOSTED: "1" }, () => {
			const sameOrigin = { origin: "http://localhost:3000", "sec-fetch-site": "same-origin", "content-type": "application/json" };
			for (const request of [
				new NextRequest("http://localhost:3000/api/keys/OPENAI_API_KEY", { method: "PUT", headers: sameOrigin, body: "{}" }),
				new NextRequest("http://localhost:3000/api/subscriptions", { headers: { "x-learnharness-subscriptions": "1" } }),
				new NextRequest("http://localhost:3000/api/custom-provider", { method: "POST", headers: sameOrigin, body: "{}" }),
				new NextRequest("http://localhost:3000/api/settings/prompts/teacher/05-method.md", { method: "PUT", headers: sameOrigin, body: "{}" }),
			]) assert.equal(proxy(request).status, 404, request.nextUrl.pathname);
			assert.equal(proxy(new NextRequest("http://localhost:3000/api/chats")).headers.get("x-middleware-next"), "1");
		});
	});
	it("passes the same requests through when hosted mode is off", () => {
		withEnv({ ...browser, LH_HOSTED: undefined }, () => {
			assert.equal(proxy(new NextRequest("http://localhost:3000/api/keys")).headers.get("x-middleware-next"), "1");
		});
	});
});

describe("hosted UI", () => {
	it("Settings has no Providers tab and opens on Agent, even when asked for keys", () => {
		const hosted = render(true, <SettingsDialogBody onClose={() => {}} initialSection="keys" />);
		assert.equal(hosted.includes('data-testid="settings-nav-keys"'), false);
		assert.ok(hosted.includes('data-testid="settings-nav-agent"'));
		assert.match(hosted, /data-testid="settings-nav-agent"[^>]*aria-current="true"|aria-current="true"[^>]*data-testid="settings-nav-agent"/);
		const local = render(false, <SettingsDialogBody onClose={() => {}} />);
		assert.ok(local.includes('data-testid="settings-nav-keys"'), "local development keeps Providers");
	});
	it("the Agent section drops System prompts in hosted mode only", () => {
		const props = { agent: undefined, models: undefined, graph: undefined, compaction: undefined, onSectionChange: () => true, onModelsChange: () => {}, onCompactionChange: () => true };
		assert.equal(render(true, <AgentSection {...props} />).includes('data-testid="group-prompts"'), false);
		assert.ok(render(false, <AgentSection {...props} />).includes('data-testid="group-prompts"'));
	});
	it("the Add a provider key pill renders nothing in hosted mode", () => {
		assert.equal(render(true, <ZeroKeysPill onOpen={() => {}} />).includes("setup-cta-keys"), false);
		assert.ok(render(false, <ZeroKeysPill onOpen={() => {}} />).includes('data-testid="setup-cta-keys"'));
	});
});
