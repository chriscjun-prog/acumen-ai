import React from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import test from "node:test";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime.js";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime.js";
import { Chat } from "../components/chat.tsx";
import { InteractionLayersProvider } from "../components/interaction-layers.tsx";
import { PluginsProvider } from "../components/plugins.tsx";
import { ServerEventsProvider } from "../components/server-events.tsx";
import type { LhMessage } from "../src/core/native-messages.ts";

const router = { bfcacheId: "fixture", back() {}, forward() {}, refresh() {}, hmrRefresh() {}, push() {}, replace() {}, async prefetch() {} };
const connect = () => ({ close() {}, onOpen() {}, onEvent() {} });
const messages: LhMessage[] = [{ id: "ask", role: "user", content: "Teach me accruals.", timestamp: 1 }];

for (const kind of ["teach", "practice"] as const) test(`a ${kind} session server-renders on a cold /chat/<id> load`, () => {
	const html = renderToString(
		<InteractionLayersProvider><AppRouterContext.Provider value={router}><PathnameContext.Provider value="/chat/one"><ServerEventsProvider connect={connect}><PluginsProvider>
			<Chat chatId="one" title="Accruals" kind={kind} initialMessages={messages} />
		</PluginsProvider></ServerEventsProvider></PathnameContext.Provider></AppRouterContext.Provider></InteractionLayersProvider>,
	);
	assert.match(html, /Accruals/);
});
