#!/usr/bin/env node
// Drive the Acumen (learnharness) web UI in a normal Chrome via puppeteer-core.
//   node .claude/skills/verify-acumen/scripts/drive.mjs <feature|all> [--port 3010] [--out DIR]
// Features: home settings shortcuts sessions graph, plus hosted (--hosted instance),
// practice-scripted and statement-flow (--script instance) and taught-graph
// (--seed curriculum --script instance), which `all` skips.
// Each feature screenshots the action and the resulting state, asserts an
// observable end state (DOM text, API, and files in the scratch data dir),
// and writes <out>/<feature>/result.json. Exit code 1 if any assertion fails.
// Needs a server from scripts/launch.sh (seed golden for `sessions`, `graph`).
//
// Ad-hoc use from another script:  import { open, W } from "./drive.mjs"
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CURRICULUM_SOURCE, TEACH_CHAT, TAUGHT, UNTAUGHT } from "./seed-curriculum.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = path.resolve(here, "..");
const root = path.resolve(skill, "../../..");
const puppeteer = createRequire(path.join(root, "package.json"))("puppeteer-core");
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

export const W = (ms) => new Promise((r) => setTimeout(r, ms));
// The app's dispatcher accepts Ctrl or Cmd on every platform; Ctrl keeps this portable.
export async function chord(page, key) {
	await page.keyboard.down("Control");
	await page.keyboard.press(key);
	await page.keyboard.up("Control");
}
export const ids = (page) =>
	page.evaluate(() => [...new Set([...document.querySelectorAll("[data-testid]")].map((e) => e.dataset.testid))]);
export const text = (page, sel = "body") => page.evaluate((s) => document.querySelector(s)?.innerText ?? "", sel);
export const rowTitles = (page) =>
	page.evaluate(() => [...document.querySelectorAll('[data-testid^="session-row"]')].map((e) => e.innerText.split("\n")[0]));
// A click via the DOM: the Next dev indicator (bottom-left) can cover the Settings entry
// and swallow real mouse clicks there; keyboard chords and DOM clicks are unaffected.
export const domClick = (page, sel) => page.evaluate((s) => document.querySelector(s).click(), sel);

export async function open({ port = 3010, width = 1400, height = 900 } = {}) {
	const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
	const page = await browser.newPage();
	await page.setViewport({ width, height });
	const consoleErrors = [];
	const badResponses = [];
	page.on("pageerror", (e) => consoleErrors.push(String(e)));
	page.on("response", (r) => r.status() >= 400 && badResponses.push(`${r.status()} ${new URL(r.url()).pathname}`));
	const base = `http://localhost:${port}`;
	const goHome = async () => {
		await page.goto(base + "/", { waitUntil: "networkidle2", timeout: 90000 });
		await page.waitForSelector('[data-testid="new-session"]', { timeout: 60000 });
		await W(800);
	};
	return { browser, page, base, goHome, consoleErrors, badResponses, dataDir: path.join(skill, ".run/instances", String(port), "data") };
}

const api = async (base, p) => (await fetch(base + p)).json();
const chatsOf = async (base) => (await api(base, "/api/chats")).chats;

const features = {
	// Home screen with no provider key: composer, Teach/Practice switch, setup gate.
	async home(ctx, t) {
		const { page, base } = ctx;
		await ctx.goHome();
		const before = (await chatsOf(base)).length;
		await t.shot("1-home");
		const have = await ids(page);
		for (const id of ["new-session", "new-session-practice", "session-search", "settings-entry", "home-mode-teach", "home-mode-practice", "setup-cta-keys"])
			t.ok(have.includes(id), `testid ${id} present`);
		// Security cleanup: no file attachment anywhere (no paperclip, no path drop).
		t.ok(!(await page.$('[aria-label="Attach files"]')), "no Attach files button");
		await domClick(page, '[data-testid="home-mode-practice"]');
		await W(300);
		await domClick(page, '[data-testid="home-mode-teach"]');
		await page.click('div[aria-label="What do you want to learn?"]');
		await page.keyboard.type("verify: what is a derivative?");
		await page.keyboard.press("Enter");
		await page.waitForFunction(() => document.body.innerText.includes("Set up your models"), { timeout: 15000 });
		await t.shot("2-submit-without-key");
		t.ok(true, "submitting with no key opens the 'Set up your models' gate");
		await W(1000);
		const after = (await chatsOf(base)).length;
		t.ok(after === before, `no session was created (chats ${before} -> ${after})`);
		t.ok(page.url() === base + "/", "stayed on /");
	},

	// Hosted mode (launch.sh --hosted, LH_HOSTED=1): no keys, sign-in, custom
	// provider or prompt overrides anywhere; their routes answer 404.
	async hosted(ctx, t) {
		const { page, base, dataDir } = ctx;
		const marked = fs.existsSync(path.join(dataDir, "..", "hosted"));
		t.ok(marked, "instance was launched with --hosted");
		if (!marked) return;
		for (const [method, route] of [["GET", "/api/keys"], ["PUT", "/api/keys/OPENAI_API_KEY"], ["GET", "/api/subscriptions"], ["POST", "/api/custom-provider"], ["GET", "/api/settings/prompts"]]) {
			const res = await fetch(base + route, { method, headers: { "content-type": "application/json", "x-learnharness-subscriptions": "1" }, body: method === "GET" ? undefined : "{}" });
			t.ok(res.status === 404, `${method} ${route} -> 404 (${res.status})`);
		}
		t.ok((await fetch(base + "/api/chats")).status === 200, "GET /api/chats still 200");
		await ctx.goHome();
		const before = (await chatsOf(base)).length;
		await t.shot("1-hosted-home");
		t.ok(!(await ids(page)).includes("setup-cta-keys"), "no Add a provider key pill");
		await page.click('div[aria-label="What do you want to learn?"]');
		await page.keyboard.type("verify: what is enterprise value?");
		await page.keyboard.press("Enter");
		await page.waitForSelector('[data-testid="setup-hosted-unavailable"]', { timeout: 15000 });
		await t.shot("2-hosted-submit-without-model");
		const notice = await text(page, '[data-testid="setup-hosted-unavailable"]');
		t.ok(notice.includes("The tutor isn't available right now. Please try again later."), `unavailable notice shown (${notice})`);
		const dialog = await text(page, '[data-testid="setup-dialog"]');
		t.ok(dialog.includes("Tutor unavailable") && !/provider key|API key|Subscriptions/i.test(dialog), "dialog offers no key entry or sign-in");
		t.ok(!(await page.$('[data-testid="setup-key-input"]')), "no key input");
		await page.keyboard.press("Escape");
		await W(500);
		t.ok((await chatsOf(base)).length === before, "no session was created");
		await chord(page, ",");
		await page.waitForSelector('[data-testid="settings-dialog"]', { timeout: 15000 });
		await W(800);
		await t.shot("3-hosted-settings");
		const have = await ids(page);
		t.ok(!have.includes("settings-nav-keys"), "no Providers tab");
		t.ok(have.includes("section-agent"), "settings opens on Agent");
		t.ok(!have.includes("group-prompts"), "no System prompts (prompt overrides)");
		await page.keyboard.press("Escape");
	},

	// Practice on the scripted model (launch.sh --script model-scripts/practice-basic.json):
	// the script's problem renders, a typed answer goes through the real dock,
	// and the script's conclude and recap come back. No provider key exists.
	// It uses up the script, so relaunch before repeating it.
	async "practice-scripted"(ctx, t) {
		const { page, base, dataDir } = ctx;
		const scriptFile = path.join(dataDir, "..", "script.json");
		t.ok(fs.existsSync(scriptFile), "instance was launched with --script");
		if (!fs.existsSync(scriptFile)) return;
		const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps;
		const block = (i, pred) => steps[i]?.content.find(pred);
		const opener = block(0, (b) => b.type === "text")?.text;
		const pose = block(0, (b) => b.type === "toolCall" && b.name === "problem")?.arguments;
		const conclude = block(1, (b) => b.type === "toolCall" && b.name === "conclude")?.arguments;
		const recap = block(2, (b) => b.type === "text")?.text;
		t.ok(opener && pose && conclude && recap, "script has the practice-basic shape (opener + problem, conclude, recap)");
		if (!(opener && pose && conclude && recap)) return;
		const serverLog = fs.readFileSync(path.join(dataDir, "..", "server.log"), "utf8");
		t.ok(serverLog.includes(`[scripted-model] LH_SCRIPTED_MODEL: ${steps.length} step(s)`), "server log confirms the script loaded at startup");
		const keyed = (await api(base, "/api/models")).providers.filter((p) => p.keyPresent).map((p) => p.id);
		t.ok(keyed.length === 1 && keyed[0] === "scripted", `GET /api/models: the scripted model is the only keyed provider (${keyed.join(", ")})`);

		await ctx.goHome();
		const before = await chatsOf(base);
		await t.shot("1-home-scripted");
		const have = await ids(page);
		t.ok(!have.includes("setup-cta-keys") && !have.includes("setup-cta"), "no setup or Add a provider key pill on the composer");
		await domClick(page, '[data-testid="home-mode-practice"]');
		await page.waitForSelector('div[aria-label="What do you want to practice?"]', { timeout: 5000 });
		await page.click('div[aria-label="What do you want to practice?"]');
		await page.keyboard.type("verify: practice depreciation");
		await page.keyboard.press("Enter");
		await page.waitForFunction(() => location.pathname.startsWith("/chat/"), { timeout: 90000 });
		const chatId = new URL(page.url()).pathname.split("/").pop();
		await page.waitForFunction((s) => document.querySelector('[data-testid="practice-dock"]')?.innerText.includes(s) || document.body.innerText.includes("Scripted model error"), { timeout: 90000 }, pose.statement);
		const unused = !(await text(page)).includes("Scripted model error");
		t.ok(unused, "the script still has its steps (it is used up after one run; relaunch to replay it)");
		if (!unused) return;
		const settled = async () => {
			for (let i = 0; i < 60 && (await api(base, `/api/chats/${chatId}`)).turnInFlight; i++) await W(500);
			await W(800);
		};
		await settled();
		await t.shot("2-problem-posed");
		let body = await text(page);
		t.ok(body.includes(opener), "the scripted opener renders");
		t.ok((await text(page, '[data-testid="problem-card"]')).includes(pose.statement), "the problem card shows the scripted statement");
		t.ok(!body.includes(pose.modelSolution), "the model solution stays hidden until conclude");
		const after = await chatsOf(base);
		const created = after.find((c) => c.id === chatId);
		t.ok(after.length === before.length + 1 && created?.kind === "practice", `GET /api/chats lists one new practice session (${before.length} -> ${after.length})`);
		const file = path.join(dataDir, "chats", `${chatId}.json`);
		let record = JSON.parse(fs.readFileSync(file, "utf8"));
		const servedModel = (await api(base, `/api/chats/${chatId}`)).settings?.model;
		t.ok(servedModel?.provider === "scripted" && servedModel.id === "script", `GET /api/chats/:id serves the scripted model (${JSON.stringify(servedModel)})`);
		t.ok(record.settings?.model === undefined, `chats/${chatId}.json saves no model (${JSON.stringify(record.settings?.model)})`);
		const calls = (r, name) => r.messages.flatMap((m) => (m.role === "assistant" ? m.content : [])).filter((c) => c.type === "toolCall" && c.name === name);
		t.ok(calls(record, "problem")[0]?.arguments.statement === pose.statement, "the chat file holds the problem call");
		t.ok(record.messages.some((m) => m.role === "toolResult" && m.toolName === "problem" && !m.isError), "the problem pose was accepted");

		const answer = "verify answer: net income falls by 7.50 dollars after the tax shield";
		await page.click('[data-testid="practice-thinking-field"] [contenteditable]');
		await page.keyboard.type(answer);
		await W(300);
		await t.shot("3-answer-typed");
		await page.click('[data-testid="practice-send"]');
		await page.waitForFunction((s) => document.body.innerText.includes(s), { timeout: 60000 }, recap);
		await page.waitForSelector('[data-testid="conclude-card"]', { timeout: 10000 });
		await settled();
		await t.shot("4-concluded");
		body = await text(page);
		const card = await text(page, '[data-testid="conclude-card"]');
		t.ok(card.includes(conclude.verdict), "the conclude card shows the scripted verdict");
		t.ok(card.includes(pose.modelSolution), "the conclude card reveals the committed solution");
		t.ok(/solved/i.test(card), "the conclude card shows the Solved outcome");
		t.ok(body.includes(recap), "the scripted recap renders");
		t.ok(body.includes(answer), "the submitted answer shows in the transcript");
		t.ok(!(await ids(page)).includes("practice-thinking-field"), "the problem dock closed");
		t.ok(!body.includes("Scripted model error"), "the script did not run out (no unplanned model call)");

		const served = await api(base, `/api/chats/${chatId}`);
		t.ok(served.turnInFlight === false && calls(served, "conclude").length === 1, "GET /api/chats/:id: turn settled, one conclude call");
		record = JSON.parse(fs.readFileSync(file, "utf8"));
		t.ok(JSON.stringify(record.messages).includes(answer), "the chat file holds the submitted answer");
		t.ok(calls(record, "conclude")[0]?.arguments.verdict === conclude.verdict, "the chat file holds the conclude call");
		t.ok(record.messages.some((m) => m.role === "assistant" && m.content.some((c) => c.type === "text" && c.text === recap)), "the chat file holds the recap text");

		// One call past the end of the script: the model answers with its error text, never hangs.
		await domClick(page, '[data-testid="next-problem-button"]');
		await page.waitForFunction(() => document.body.innerText.includes("Scripted model error"), { timeout: 30000 });
		await settled();
		await t.shot("5-script-exhausted");
		t.ok((await api(base, `/api/chats/${chatId}`)).turnInFlight === false, "past the end of the script the error text renders and the turn ends");
	},

	async "statement-flow"(ctx, t) {
		const { page, base, dataDir } = ctx;
		const scriptFile = path.join(dataDir, "..", "script.json");
		t.ok(fs.existsSync(scriptFile), "instance was launched with --script");
		if (!fs.existsSync(scriptFile)) return;
		const texts = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps.map((s) => s.content.find((b) => b.type === "text")?.text ?? "");
		const fence = /```statement-flow\n([\s\S]*?)\n```/;
		const lessons = texts.filter((s) => fence.test(s));
		const checks = lessons.map((s) => s.split("```").at(-1).trim());
		const wrapUp = texts.at(-1);
		t.ok(lessons.length === 2 && JSON.parse(lessons[1].match(fence)[1]).events.length === 2, "script has the statement-flow shape (two lesson steps, the second a two-event Scenario)");
		if (lessons.length !== 2) return;

		const catalog = await api(base, "/api/plugins");
		const info = catalog.plugins.find((p) => p.id === "ib-charts");
		t.ok(info?.origin === "core" && info.enabled === true && info.status === "active", `GET /api/plugins: ib-charts is a core plugin, enabled and active (${info?.status})`);
		await ctx.goHome();
		await chord(page, ",");
		await page.waitForSelector('[data-testid="settings-dialog"]', { timeout: 15000 });
		await domClick(page, '[data-testid="settings-nav-core-plugins"]');
		await page.waitForSelector('[data-testid="plugin-ib-charts"]', { timeout: 10000 });
		await page.evaluate(() => document.querySelector('[data-testid="plugin-ib-charts"]').scrollIntoView({ block: "center" }));
		await W(500);
		await t.shot("1-core-plugins-ib-charts");
		const row = await text(page, '[data-testid="plugin-ib-charts"]');
		t.ok(/IB charts/.test(row) && /\bEnabled\b/.test(row), `Core plugins lists "IB charts ... Enabled" (${JSON.stringify(row.split("\n").slice(0, 2))})`);
		await page.keyboard.press("Escape");
		await page.waitForFunction(() => !document.querySelector('[data-testid="settings-dialog"]'), { timeout: 5000 });

		const flows = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="statement-flow"]')].map((root) => ({
			step: root.querySelector('[data-testid="statement-flow-step"]')?.textContent,
			event: root.querySelector('[data-testid="statement-flow-event"]')?.textContent,
			balance: root.querySelector('[data-testid="statement-flow-balance"]')?.textContent,
			buttons: [...root.querySelectorAll("button")].map((b) => b.textContent + (b.disabled ? " (disabled)" : "")),
			rows: [...root.querySelectorAll("tr[data-line]")].map((tr) => [tr.dataset.line, ...[...tr.querySelectorAll("td")].map((td) => td.textContent + ("changed" in td.dataset ? "*" : ""))].join(" ")),
		})));
		const show = async (i) => {
			await page.evaluate((n) => document.querySelectorAll('[data-testid="statement-flow"]')[n].scrollIntoView({ block: "start" }), i);
			await W(400);
		};
		const click = (i, testid) => page.evaluate((n, id) => document.querySelectorAll('[data-testid="statement-flow"]')[n].querySelector(`[data-testid="${id}"]`).click(), i, testid);
		const waitFor = (s) => page.waitForFunction((x) => document.body.innerText.includes(x) || document.body.innerText.includes("Scripted model error"), { timeout: 90000 }, s);
		const alerts = () => page.evaluate(() => [...document.querySelectorAll('[role="alert"]')].map((a) => a.textContent).filter((a) => a.includes("statement-flow")));

		const before = await chatsOf(base);
		await domClick(page, '[data-testid="home-mode-teach"]');
		await page.click('div[aria-label="What do you want to learn?"]');
		await page.keyboard.type("verify: debt-funded capex through the three statements");
		await page.keyboard.press("Enter");
		await page.waitForFunction(() => location.pathname.startsWith("/chat/"), { timeout: 90000 });
		const chatId = new URL(page.url()).pathname.split("/").pop();
		const settled = async () => {
			for (let i = 0; i < 60 && (await api(base, `/api/chats/${chatId}`)).turnInFlight; i++) await W(500);
			await W(800);
		};
		await waitFor(checks[0]);
		await settled();
		const unused = !(await text(page)).includes("Scripted model error");
		t.ok(unused, "the script still has its steps (it is used up after one run; relaunch to replay it)");
		if (!unused) return;
		const after = await chatsOf(base);
		t.ok(after.length === before.length + 1 && after.find((c) => c.id === chatId)?.kind !== "practice", `GET /api/chats lists one new Learn session (${before.length} -> ${after.length})`);
		await show(0);
		await t.shot("2-step-1-of-1");
		let [first, second] = await flows();
		t.ok(first?.step === "Statement Flow · Step 1 of 1 · Tax rate 25%" && first.event === "Debt issued: 100 in year 1", `the teacher's first reply opens the Statement Flow on its one event (${first?.step} / ${first?.event})`);
		t.ok(!second, "one Statement Flow before the first check");
		t.ok(JSON.stringify(first.rows) === JSON.stringify(["income.net-income 0", "cashFlow.debt-issued +100*", "cashFlow.financing +100*", "cashFlow.net-change-in-cash +100*", "balance.cash +100*", "balance.total-assets +100*", "balance.debt +100*", "balance.total-liabilities +100*", "balance.total-liabilities-and-equity +100*"]), `only changed lines and key totals show, changed ones marked (${first.rows.join(", ")})`);
		t.ok(/^The balance sheet balances/.test(first.balance), "the balance sheet visibly balances");
		t.ok(JSON.stringify(first.buttons) === JSON.stringify(["Show all lines"]), `a one-event Scenario has no step buttons (${first.buttons.join(", ")})`);
		t.ok((await text(page)).includes(checks[0]), "the check question follows the Statement Flow");

		await page.click('[data-testid="composer"] [contenteditable]');
		await page.keyboard.type("verify answer: cash and debt both rise by 100");
		await page.keyboard.press("Enter");
		await waitFor(checks[1]);
		await settled();
		await show(1);
		await t.shot("3-step-2-of-2");
		[first, second] = await flows();
		t.ok(first?.step === "Statement Flow · Step 1 of 1 · Tax rate 25%", "the first Statement Flow still shows only its one event");
		t.ok(second?.step === "Statement Flow · Step 2 of 2 · Tax rate 25%" && second.event === "Capex: 100 in year 1", `after the answer, the next reply adds one event and opens on it (${second?.step} / ${second?.event})`);
		t.ok(JSON.stringify(second.rows) === JSON.stringify(["income.net-income 0", "cashFlow.capex -100*", "cashFlow.investing -100*", "cashFlow.net-change-in-cash 0*", "balance.cash 0*", "balance.ppe +100*", "balance.total-assets +100", "balance.total-liabilities-and-equity +100"]), `unchanged lines hide; unchanged key totals show unmarked (${second.rows.join(", ")})`);
		t.ok(JSON.stringify(second.buttons) === JSON.stringify(["Previous", "Next (disabled)", "Show all lines"]), `Previous is on, Next is off at the last event (${second.buttons.join(", ")})`);

		await click(1, "statement-flow-previous");
		await W(300);
		await show(1);
		await t.shot("4-step-1-of-2");
		second = (await flows())[1];
		t.ok(second.step === "Statement Flow · Step 1 of 2 · Tax rate 25%" && second.event === "Debt issued: 100 in year 1", `Previous steps back one event (${second.step} / ${second.event})`);
		t.ok(!second.rows.some((r) => r.startsWith("cashFlow.capex")), "a later event's lines do not show before its step");
		await click(1, "statement-flow-next");
		await click(1, "statement-flow-show-all");
		await W(300);
		await show(1);
		await t.shot("5-show-all-lines");
		second = (await flows())[1];
		t.ok(second.step === "Statement Flow · Step 2 of 2 · Tax rate 25%" && second.rows.length === 33, `Next returns to the last event, and Show all lines shows all 33 lines (${second.rows.length})`);
		t.ok(second.rows.includes("balance.debt +100") && second.rows.includes("income.revenue 0"), "Show all lines reveals unchanged lines, unmarked");
		t.ok(!(await alerts()).length, "no Statement Flow fell back to its raw source");

		await page.click('[data-testid="composer"] [contenteditable]');
		await page.keyboard.type("verify answer: cash went down and PP&E went up by the same 100");
		await page.keyboard.press("Enter");
		await waitFor(wrapUp);
		await settled();
		await page.evaluate((s) => [...document.querySelectorAll("p")].find((p) => p.textContent.includes(s))?.scrollIntoView({ block: "center" }), wrapUp);
		await W(400);
		await t.shot("6-wrap-up");
		t.ok(!(await text(page)).includes("Scripted model error"), "the script did not run out (no unplanned model call)");
		const record = JSON.parse(fs.readFileSync(path.join(dataDir, "chats", `${chatId}.json`), "utf8"));
		const served = (await api(base, `/api/chats/${chatId}`)).settings?.model;
		t.ok(served?.provider === "scripted" && record.settings?.model === undefined, `GET /api/chats/:id serves the scripted model and chats/${chatId}.json saves none (${JSON.stringify(served)})`);
		const handoff = record.messages.findIndex((m) => m.role === "toolResult" && m.toolName === "probe_done" && !m.isError);
		const opened = record.messages.flatMap((m, i) => (m.role === "assistant" ? m.content.filter((c) => c.type === "text" && fence.test(c.text)).map((c) => ({ i, events: JSON.parse(c.text.match(fence)[1]).events.length })) : []));
		t.ok(handoff >= 0 && opened.length === 2 && opened.every((o) => o.i > handoff), "both Statement Flows come from the teacher, after the probe hands off");
		t.ok(JSON.stringify(opened.map((o) => o.events)) === "[1,2]", "each reply adds one Accounting Event to the Scenario so far");
	},

	async "taught-graph"(ctx, t) {
		const { page, base, dataDir } = ctx;
		const scriptFile = path.join(dataDir, "..", "script.json");
		const sources = JSON.parse(fs.readFileSync(path.join(dataDir, "graph", "sources.json"), "utf8"));
		t.ok(fs.existsSync(scriptFile) && sources[CURRICULUM_SOURCE], "instance was launched with --seed curriculum --script taught-graph.json");
		if (!fs.existsSync(scriptFile) || !sources[CURRICULUM_SOURCE]) return;
		const pose = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps[1]?.content.find((b) => b.name === "problem")?.arguments;
		t.ok(pose, "script has the taught-graph shape (map reads, then a problem)");
		if (!pose) return;

		await ctx.goHome();
		await W(2000);
		await t.shot("1-graph-with-curriculum");
		const shown = new Set((await api(base, "/api/graph")).propositions.map((p) => p.id));
		const seeded = [...UNTAUGHT, ...TAUGHT];
		t.ok(seeded.every((p) => shown.has(p.id)), `GET /api/graph: the graph view shows all ${seeded.length} curriculum propositions, untaught ones included`);

		await domClick(page, '[data-testid="home-mode-practice"]');
		await page.waitForSelector('div[aria-label="What do you want to practice?"]', { timeout: 5000 });
		await page.click('div[aria-label="What do you want to practice?"]');
		await page.keyboard.type("verify: practice what I was taught");
		await page.keyboard.press("Enter");
		await page.waitForFunction(() => location.pathname.startsWith("/chat/"), { timeout: 90000 });
		const chatId = new URL(page.url()).pathname.split("/").pop();
		await page.waitForFunction((s) => document.querySelector('[data-testid="practice-dock"]')?.innerText.includes(s) || document.body.innerText.includes("Scripted model error"), { timeout: 90000 }, pose.statement);
		for (let i = 0; i < 60 && (await api(base, `/api/chats/${chatId}`)).turnInFlight; i++) await W(500);
		await W(800);
		await t.shot("2-practice-after-map-reads");
		t.ok(!(await text(page)).includes("Scripted model error"), "the script still had its steps (relaunch to replay it)");

		const record = JSON.parse(fs.readFileSync(path.join(dataDir, "chats", `${chatId}.json`), "utf8"));
		const results = (name) => record.messages.filter((m) => m.role === "toolResult" && m.toolName === name && !m.isError).map((m) => m.content.map((c) => c.text ?? "").join(""));
		const [sessions] = results("list_sessions");
		const [taught, curriculum] = results("list_propositions");
		t.ok(sessions && taught && curriculum, "the chat file holds the three map reads (list_sessions, list_propositions x2)");
		if (!(sessions && taught && curriculum)) return;
		t.ok(/^10 session\(s\)/.test(sessions), `list_sessions: the golden seed's 9 sessions plus the teach session (${sessions.split("\n")[0]})`);
		t.ok(!sessions.includes(CURRICULUM_SOURCE) && !sessions.includes("IB curriculum"), "list_sessions: the Curriculum Graph is not a session");
		t.ok(new RegExp(`\\(chat, ${TAUGHT.length} propositions, .*\\) — id: ${TEACH_CHAT}`).test(sessions), `list_sessions: the teach session lists the ${TAUGHT.length} propositions it touched`);
		t.ok(taught === `${TAUGHT.length} proposition(s) covered in this session:\n${TAUGHT.map((p) => `- ${p.name}`).join("\n")}`, "list_propositions(teach session): exactly the touched curriculum propositions");
		t.ok(curriculum.startsWith(`No propositions born in session "${CURRICULUM_SOURCE}"`), "list_propositions(src_curriculum): nothing, the curriculum alone teaches nothing");
		const leaked = UNTAUGHT.filter((p) => [sessions, taught, curriculum].some((out) => out.includes(p.name)));
		t.ok(leaked.length === 0, `no untaught curriculum proposition reaches the Practitioner (${leaked.map((p) => p.name).join(", ") || "none"})`);
		t.ok(record.messages.some((m) => m.role === "toolResult" && m.toolName === "problem" && !m.isError), "the turn went on to pose its problem");

		await page.$$eval('[data-testid="tool-call-card"] > summary', (summaries) => summaries.forEach((s) => s.click()));
		await W(800);
		await t.shot("3-map-reads-expanded");
		const cards = await page.$$eval('[data-testid="tool-call-card"]', (els) => els.map((e) => e.innerText).join("\n"));
		t.ok(TAUGHT.every((p) => cards.includes(p.name)) && !UNTAUGHT.some((p) => cards.includes(p.name)), "the expanded tool cards show the taught propositions and no untaught one");
	},

	// Settings dialog via Mod+, ; every nav tab renders content.
	async settings(ctx, t) {
		const { page } = ctx;
		await ctx.goHome();
		await chord(page, ",");
		await page.waitForSelector('[data-testid="settings-dialog"]', { timeout: 15000 });
		await t.shot("1-settings-open");
		const tabs = ["keys", "agent", "appearance", "graph", "keyboard", "general", "core-plugins"];
		// Security cleanup: no Community plugins tab; Core plugins lists only Drawing Pad, IB technicals and Rich Code Blocks.
		t.ok(!(await ids(page)).includes("settings-nav-plugins"), "no Community plugins tab");
		for (const tab of tabs) {
			await domClick(page, `[data-testid="settings-nav-${tab}"]`);
			await W(500);
			const body = (await text(page, '[data-testid="settings-content"]')).trim();
			t.ok(body.length > 20 && !/Loading/.test(body.slice(0, 40)), `tab ${tab} rendered (${body.length} chars)`);
			if (tab === "core-plugins") {
				const have = await ids(page);
				for (const id of ["plugin-drawing-pad", "plugin-ib", "plugin-rich-code-blocks"]) t.ok(have.includes(id), `core plugin ${id} listed`);
				for (const id of ["plugin-flashcards", "plugin-coding-questions", "plugin-directory", "download-plugin-authoring"]) t.ok(!have.includes(id), `no ${id}`);
				const catalog = await (await fetch(ctx.base + "/api/plugins")).json();
				t.ok(!("directory" in catalog) && catalog.plugins.every((p) => p.origin === "core"), "GET /api/plugins: core only, no server directory");
				// F2: the IB plugin is bundled and enabled by default (fresh data dir, no saved choice).
				const ib = await page.evaluate(() => {
					const row = document.querySelector('[data-testid="plugin-ib"]');
					return { text: row?.innerText ?? "", checked: row?.querySelector('[role="switch"]')?.getAttribute("aria-checked") };
				});
				t.ok(/IB technicals/.test(ib.text) && /\bEnabled\b/.test(ib.text), `IB row reads "IB technicals ... Enabled" (${JSON.stringify(ib.text.split("\n").slice(0, 2))})`);
				t.ok(ib.checked === "true", "IB enable switch is on");
				const ibInfo = catalog.plugins.find((p) => p.id === "ib");
				t.ok(ibInfo?.enabled === true && ibInfo.status === "active", `GET /api/plugins: ib enabled and active (${ibInfo?.status})`);
				await page.evaluate(() => document.querySelector('[data-testid="plugin-ib"]')?.scrollIntoView({ block: "center" }));
				await t.shot("2-tab-core-plugins-ib");
				t.ok((await fetch(ctx.base + "/api/plugins", { method: "POST", headers: { "content-type": "application/json" }, body: "{\"action\":\"refresh\"}" })).status === 405, "POST /api/plugins (refresh) is gone");
			}
			if (tab === "keys") t.ok(!(await ids(page)).includes("group-external-cli"), "providers tab has no External CLI (Claude Code) group");
			if (tab === "agent") {
				const have = await ids(page);
				for (const gone of ["file-access-row", "tool-row-pdf"]) t.ok(!have.includes(gone), `agent tab has no ${gone}`);
				t.ok(have.includes("tool-row-research"), "agent tab still has tool-row-research");
			}
			await t.shot(`2-tab-${tab}`);
		}
		await page.keyboard.press("Escape");
		await page.waitForFunction(() => !document.querySelector('[data-testid="settings-dialog"]'), { timeout: 5000 });
		t.ok(true, "Esc closes the settings dialog");
	},

	// "?" cheat sheet; Esc closes it. Also proves Mod+B toggles the sidebar.
	async shortcuts(ctx, t) {
		const { page } = ctx;
		await ctx.goHome();
		await page.evaluate(() => document.activeElement?.blur()); // composer autofocus swallows a bare "?"
		await page.keyboard.press("?");
		await page.waitForSelector('[data-testid="cheat-sheet"]', { timeout: 10000 });
		await t.shot("1-cheat-sheet");
		const body = await text(page, '[data-testid="cheat-sheet"]');
		for (const label of ["Open settings", "Graph view", "New session", "Search sessions", "Shortcut cheat sheet"])
			t.ok(body.includes(label), `cheat sheet lists "${label}"`);
		await page.keyboard.press("Escape");
		await page.waitForFunction(() => !document.querySelector('[data-testid="cheat-sheet"]'), { timeout: 5000 });
		t.ok(true, "Esc closes the cheat sheet");
		// Collapsed state = the "Open sidebar" button stops being aria-hidden (the sidebar slides away, so geometry is not a signal).
		const hidden = () => page.evaluate(() => document.querySelector('[aria-label="Open sidebar"]').getAttribute("aria-hidden"));
		const h0 = await hidden();
		await chord(page, "b");
		await W(700);
		const h1 = await hidden();
		await t.shot("2-sidebar-collapsed");
		t.ok(h0 === "true" && h1 === "false", `Mod+B collapses the sidebar (Open-sidebar aria-hidden ${h0} -> ${h1})`);
		await chord(page, "b");
		await W(700);
		t.ok((await hidden()) === "true", "Mod+B again re-opens it");
	},

	// Seeded sessions: list, search, kind filter, open, rename (checked on disk).
	async sessions(ctx, t) {
		const { page, base, dataDir } = ctx;
		await ctx.goHome();
		const list = await chatsOf(base);
		t.ok(list.length >= 2, `seed provides >=2 sessions (API says ${list.length}); launch with --seed golden`);
		let rows = await rowTitles(page);
		t.ok(rows.length === list.length, `sidebar shows every session (${rows.length})`);
		await t.shot("1-sidebar");

		const needle = "no probing"; // the unrenamed seed title; the rename step below mutates the other row
		await page.type('input[aria-label="Search sessions"]', needle);
		await W(1200);
		rows = await rowTitles(page);
		t.ok(rows.length === 1 && rows[0].includes(needle), `search narrows to 1 row: ${JSON.stringify(rows)}`);
		await t.shot("2-search");
		await page.evaluate(() => { const i = document.querySelector('input[aria-label="Search sessions"]'); i.focus(); i.select(); });
		await page.keyboard.press("Backspace");
		await W(800);

		await domClick(page, '[data-testid="kind-filter-practice"]');
		await W(500);
		const practiceOnly = await rowTitles(page);
		await domClick(page, '[data-testid="kind-filter-all"]');
		await W(500);
		t.ok(practiceOnly.length === list.filter((c) => c.kind === "practice").length && practiceOnly.length < list.length, `Practice filter shows the practice session(s): ${JSON.stringify(practiceOnly)}`);

		await page.click('[data-testid="session-row"]');
		await page.waitForFunction(() => location.pathname.startsWith("/chat/"), { timeout: 90000 });
		await W(2500);
		const chatId = new URL(page.url()).pathname.split("/").pop();
		await t.shot("3-session-open");
		const have = await ids(page);
		t.ok(have.includes("problem-card") || have.includes("user-message"), "saved session renders its messages");
		const file = path.join(dataDir, "chats", `${chatId}.json`);
		t.ok(fs.existsSync(file), `chat file exists on disk: chats/${chatId}.json`);

		// Rename through the context menu (user path), then confirm UI, API and disk agree.
		await ctx.goHome();
		const newTitle = `verified rename ${Date.now()}`;
		const target = `[data-testid="session-row"]`;
		const box = await (await page.$(target)).boundingBox();
		await page.mouse.click(box.x + 20, box.y + 10, { button: "right" });
		await page.waitForSelector('[data-testid="ctx-rename"]', { timeout: 5000 });
		await t.shot("4-context-menu");
		await page.click('[data-testid="ctx-rename"]');
		await page.waitForSelector('[data-testid="session-rename-input"]', { timeout: 5000 });
		await page.evaluate(() => document.querySelector('[data-testid="session-rename-input"]').select());
		await page.keyboard.type(newTitle);
		await page.keyboard.press("Enter");
		await W(1500);
		await t.shot("5-after-rename");
		t.ok((await rowTitles(page)).some((r) => r.startsWith(newTitle)), "sidebar shows the new title");
		const apiTitles = (await chatsOf(base)).map((c) => c.title);
		t.ok(apiTitles.includes(newTitle), "API lists the new title");
		const onDisk = fs.readdirSync(path.join(dataDir, "chats")).some((f) => fs.readFileSync(path.join(dataDir, "chats", f), "utf8").includes(newTitle));
		t.ok(onDisk, "new title was written to a chat file in the scratch data dir");
	},

	// Seeded knowledge graph on Home, Chains table, search, Mod+G from a session.
	async graph(ctx, t) {
		const { page, base } = ctx;
		await ctx.goHome();
		await W(2500);
		await t.shot("1-graph-home");
		// Security cleanup: notes import is gone (no button, no route).
		t.ok(!(await ids(page)).includes("import-notes"), "no Extract files (notes import) control");
		// JSON, not multipart: Next treats a multipart POST to a missing route as a Server Action (409).
		const importRoute = await fetch(base + "/api/graph/import", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
		t.ok(importRoute.status === 404, `POST /api/graph/import is gone (${importRoute.status})`);
		const g = await api(base, "/api/graph");
		const nodeCount = (g.nodes ?? []).length;
		t.ok(nodeCount > 100, `graph API returns the seeded nodes (${nodeCount})`);
		t.ok(await page.evaluate(() => !!document.querySelector("canvas, svg")), "graph canvas/svg is mounted");
		await domClick(page, '[data-testid="open-chain-table"]');
		await page.waitForSelector('[data-testid="chain-table"]', { timeout: 10000 });
		await W(800);
		const head = await text(page, '[data-testid="chain-table-overlay"]');
		await t.shot("2-chains-table");
		t.ok(/\d+ chains · \d+ nodes/.test(head), `chains header shows counts: ${head.match(/\d+ chains · \d+ nodes/)?.[0]}`);
		t.ok(/learn database/.test(head), "table lists the 'learn database' source");
		await page.type('[data-testid="chain-table-search"] input, input[data-testid="chain-table-search"]', "database");
		await W(900);
		await t.shot("3-chains-search");
		const filtered = await text(page, '[data-testid="chain-table-overlay"]');
		t.ok(!/learning libertarianism/.test(filtered) && /learn database/.test(filtered), "search narrows the table to matching sources");
		await domClick(page, '[data-testid="chain-table-close"]');
		await W(500);
		// From inside a session, Mod+G returns to the graph.
		await page.click('[data-testid="session-row"]');
		await page.waitForFunction(() => location.pathname.startsWith("/chat/"), { timeout: 90000 });
		await W(1500);
		await chord(page, "g");
		await page.waitForFunction(() => location.pathname === "/", { timeout: 10000 });
		await t.shot("4-back-on-graph");
		t.ok(true, "Mod+G from a session returns to the graph at /");
	},
};

async function main() {
	const argv = process.argv.slice(2);
	const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
	const name = argv.find((a) => !a.startsWith("--") && argv[argv.indexOf(a) - 1] !== "--port" && argv[argv.indexOf(a) - 1] !== "--out");
	const port = Number(opt("--port", 3010));
	if (!name || (name !== "all" && !features[name])) {
		console.error(`usage: drive.mjs <${["all", ...Object.keys(features)].join("|")}> [--port N] [--out DIR]`);
		process.exit(2);
	}
	const stamp = new Date().toISOString().replace(/[:.]/g, "-");
	const outRoot = path.resolve(opt("--out", path.join(skill, ".run/evidence", stamp)));
	let failed = 0;
	const ownInstance = ["hosted", "practice-scripted", "taught-graph", "statement-flow"];
	for (const f of name === "all" ? Object.keys(features).filter((f) => !ownInstance.includes(f)) : [name]) {
		const dir = path.join(outRoot, f);
		fs.mkdirSync(dir, { recursive: true });
		const checks = [];
		const ctx = await open({ port });
		const t = {
			ok(cond, msg) { checks.push({ pass: !!cond, msg }); console.log(`${cond ? "PASS" : "FAIL"}  [${f}] ${msg}`); },
			shot: (n) => ctx.page.screenshot({ path: path.join(dir, `${n}.png`) }),
		};
		try {
			await features[f](ctx, t);
		} catch (e) {
			t.ok(false, `exception: ${e.message}`);
			await t.shot("zz-failure").catch(() => {});
		}
		const bad = ctx.badResponses.filter((r) => !/favicon|api\/stt\/token/.test(r));
		checks.push({ pass: true, msg: `ignored expected noise: favicon 404, /api/stt/token 503 (no Deepgram key)` });
		if (bad.length) console.log(`NOTE  [${f}] unexpected HTTP errors: ${bad.join(", ")}`);
		fs.writeFileSync(path.join(dir, "result.json"), JSON.stringify({ feature: f, port, checks, unexpectedHttp: bad, pageErrors: ctx.consoleErrors }, null, 2));
		failed += checks.filter((c) => !c.pass).length;
		await ctx.browser.close();
	}
	console.log(`\nevidence: ${outRoot}\n${failed ? `FAILED (${failed} check(s))` : "ALL PASSED"}`);
	process.exit(failed ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
