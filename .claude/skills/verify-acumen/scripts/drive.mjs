#!/usr/bin/env node
// Drive the Acumen (learnharness) web UI in a normal Chrome via puppeteer-core.
//   node .claude/skills/verify-acumen/scripts/drive.mjs <feature|all> [--port 3010] [--out DIR]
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
import { isDeepStrictEqual } from "node:util";
import { CURRICULUM_SOURCE, TEACH_CHAT, TAUGHT, UNTAUGHT } from "./seed-curriculum.mjs";
import { CARDS as DECK_CARDS, answerLine, localDay } from "./seed-deck.mjs";
import { CARDS as PRACTICE_CARDS, SUBTOPICS as CARD_SUBTOPICS } from "./seed-cards.mjs";
import { CARDS as PROGRESS_CARDS, SEEDED_LINES } from "./seed-progress.mjs";
import { CARDS as WAYS_CARDS, IDEAS as WAYS_IDEAS, PASTE_NEAR_DCF_9301, UNPLACEABLE } from "./seed-ways-in.mjs";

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
const roundSummaryOn = (page) => page.evaluate(() => {
	const el = document.querySelector('[data-testid="round-summary"]');
	const labels = (list) => [...(el?.querySelectorAll(`[data-testid="${list}"] [data-testid="round-summary-label"]`) ?? [])].map((label) => label.innerText.trim());
	return el && { improved: labels("round-summary-improved"), revisit: labels("round-summary-revisit"), learn: el.querySelectorAll('[data-testid="round-summary-learn"]').length };
});
const [SYNTHETIC_TAXES, SYNTHETIC_CASH, SYNTHETIC_DEFERRED] = CARD_SUBTOPICS.map((subtopic) => `Accounting · ${subtopic.label}`);
const SUMMARY_AFTER_ONE_OF_EACH = { improved: [SYNTHETIC_CASH], revisit: [SYNTHETIC_TAXES], learn: 1 };
const chatsOf = async (base) => (await api(base, "/api/chats")).chats;

const features = {
	async home(ctx, t) {
		const { page, base } = ctx;
		await ctx.goHome();
		const before = (await chatsOf(base)).length;
		await t.shot("1-home");
		const have = await ids(page);
		for (const id of ["new-session", "new-session-practice", "session-search", "settings-entry", "topic-cards", "topic-learn-accounting", "topic-practice-accounting", "mixed-review-practice", "setup-cta-keys"])
			t.ok(have.includes(id), `testid ${id} present`);
		// Security cleanup: no file attachment anywhere (no paperclip, no path drop).
		t.ok(!(await page.$('[aria-label="Attach files"]')), "no Attach files button");
		t.ok(!(await page.$('div[aria-label="What do you want to learn?"]')), "no free-form goal box on Home (Topics replace it)");
		await page.click('[data-testid="topic-practice-accounting"]');
		await page.waitForFunction(() => document.body.innerText.includes("Set up your models"), { timeout: 15000 });
		await t.shot("2-submit-without-key");
		t.ok(true, "Practice with no key opens the 'Set up your models' gate");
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
		await page.click('[data-testid="topic-practice-ev-equity"]');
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
		t.ok(!have.includes("setup-cta-keys") && !have.includes("setup-cta"), "no setup or Add a provider key pill on Home");
		await page.click('[data-testid="topic-practice-accounting"]');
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

	async "busy-submit"(ctx, t) {
		const { page, base, dataDir } = ctx;
		const scriptFile = path.join(dataDir, "..", "script.json");
		t.ok(fs.existsSync(scriptFile), "instance was launched with --script");
		if (!fs.existsSync(scriptFile)) return;
		const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps;
		const pose = steps[0]?.content.find((b) => b.type === "toolCall" && b.name === "problem")?.arguments;
		const verdict = steps[1]?.content.find((b) => b.type === "toolCall" && b.name === "conclude")?.arguments.verdict;
		t.ok(pose && verdict, "script has the practice-basic shape (problem, then conclude)");
		if (!(pose && verdict)) return;
		const held = [];
		let released = false;
		const posts = [];
		await page.setRequestInterception(true);
		page.on("request", (r) => {
			if (r.isInterceptResolutionHandled()) return;
			const url = new URL(r.url());
			if (r.method() === "POST" && url.pathname === "/api/chat") posts.push(Date.now());
			if (!released && r.method() === "GET" && /^\/api\/chats\/chat_[^/]+\/stream$/.test(url.pathname)) held.push(r);
			else r.continue().catch(() => {});
		});
		const release = () => { released = true; for (const r of held.splice(0)) r.continue().catch(() => {}); };
		const field = '[data-testid="practice-thinking-field"] [contenteditable]';
		const dock = () => page.evaluate(() => {
			const button = document.querySelector('[data-testid="practice-send"]');
			return { disabled: button?.disabled, hint: document.querySelector('[data-testid="practice-thinking-field"] span[aria-hidden]')?.innerText, field: document.querySelector('[data-testid="practice-thinking-field"] [contenteditable]')?.innerText.trim() };
		});

		await ctx.goHome();
		await page.click('[data-testid="topic-practice-accounting"]');
		await page.waitForFunction(() => location.pathname.startsWith("/chat/chat_"), { timeout: 90000 });
		const chatId = new URL(page.url()).pathname.split("/").pop();
		await page.waitForFunction((s) => document.querySelector('[data-testid="practice-dock"]')?.innerText.includes(s), { timeout: 90000 }, pose.statement);
		const answer = "verify answer: net income falls by 7.50 dollars";
		await page.click(field);
		await page.keyboard.type(answer);
		await W(300);
		const busy = await dock();
		await t.shot("1-busy-dock");
		t.ok(held.length > 0, `the page's attach to the turn's stream is held, so the turn is still settling (${held.length} request(s))`);
		t.ok(busy.disabled === true, "Submit thinking is disabled while the turn settles");
		t.ok(busy.hint === "tutor is replying…", `the hint row says the tutor is replying (${JSON.stringify(busy.hint)})`);
		const sent = posts.length;
		await page.click('[data-testid="practice-send"]');
		await page.keyboard.press("Enter");
		await W(1000);
		t.ok(posts.length === sent, "neither a click nor Enter sends anything mid-turn");
		t.ok((await dock()).field === answer, "the typed work stays in the field");

		release();
		await page.waitForFunction(() => document.querySelector('[data-testid="practice-send"]')?.disabled === false, { timeout: 30000 });
		const ready = await dock();
		await t.shot("2-dock-ready");
		t.ok(ready.hint === "↵ submits · ⇧↵ newline", `once the turn settles the hint row is back (${JSON.stringify(ready.hint)})`);
		await page.click('[data-testid="practice-send"]');
		await page.waitForSelector('[data-testid="conclude-card"]', { timeout: 60000 });
		await t.shot("3-concluded");
		t.ok(posts.length === sent + 1, "the same Submit sends once the turn has settled");
		t.ok((await text(page, '[data-testid="conclude-card"]')).includes(verdict), "the scripted conclude answers it");
		t.ok(JSON.stringify((await api(base, `/api/chats/${chatId}`)).messages).includes(answer), "GET /api/chats/:id holds the submitted answer");
	},

	async "back-to-session"(ctx, t) {
		const { page, base, dataDir } = ctx;
		const scriptFile = path.join(dataDir, "..", "script.json");
		t.ok(fs.existsSync(scriptFile), "instance was launched with --script");
		if (!fs.existsSync(scriptFile)) return;
		const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps;
		const pose = steps[0]?.content.find((b) => b.type === "toolCall" && b.name === "problem")?.arguments;
		const verdict = steps[1]?.content.find((b) => b.type === "toolCall" && b.name === "conclude")?.arguments.verdict;
		t.ok(pose && verdict, "script has the practice-basic shape (problem, then conclude)");
		if (!(pose && verdict)) return;
		const settled = async (id) => {
			for (let i = 0; i < 60 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(500);
			await W(800);
		};
		const view = () => page.evaluate(() => ({
			path: location.pathname,
			empty: document.body.innerText.includes("The teacher will open by probing"),
			dock: document.querySelector('[data-testid="practice-dock"]')?.innerText ?? "",
			field: !!document.querySelector('[data-testid="practice-thinking-field"]'),
			conclude: document.querySelector('[data-testid="conclude-card"]')?.innerText ?? "",
		}));
		const leaveAndGoBack = async (chatId) => {
			await page.click('[data-testid="new-session"]');
			await page.waitForFunction(() => location.pathname === "/chat/new", { timeout: 30000 });
			await W(800);
			await page.goBack();
			await page.waitForFunction((id) => location.pathname === `/chat/${id}`, { timeout: 30000 }, chatId);
			await W(2500);
			return view();
		};

		await ctx.goHome();
		await page.click('[data-testid="topic-practice-accounting"]');
		await page.waitForFunction(() => location.pathname.startsWith("/chat/chat_"), { timeout: 90000 });
		const chatId = new URL(page.url()).pathname.split("/").pop();
		await page.waitForFunction((s) => document.querySelector('[data-testid="practice-dock"]')?.innerText.includes(s), { timeout: 90000 }, pose.statement);
		await settled(chatId);
		await t.shot("1-problem-posed");

		let back = await leaveAndGoBack(chatId);
		await t.shot("2-back-from-teaching");
		t.ok(back.path === `/chat/${chatId}`, `Back returns to the Practice session (${back.path})`);
		t.ok(!back.empty, "Back does not show the empty New session state");
		t.ok(back.dock.includes(pose.statement) && back.field, "Back shows the posed problem with YOUR THINKING open");

		await page.click('[data-testid="new-session"]');
		await page.waitForFunction(() => location.pathname === "/chat/new", { timeout: 30000 });
		await page.evaluate(() => [...document.querySelectorAll('[data-testid="session-row"]')].find((row) => row.innerText.split("\n")[0] === "Accounting").click());
		await page.waitForFunction((id) => location.pathname === `/chat/${id}`, { timeout: 30000 }, chatId);
		await page.waitForSelector('[data-testid="practice-thinking-field"] [contenteditable]', { timeout: 30000 });
		const answer = "verify answer: net income falls by 7.50 dollars";
		await page.click('[data-testid="practice-thinking-field"] [contenteditable]');
		await page.keyboard.type(answer);
		await page.click('[data-testid="practice-send"]');
		await page.waitForSelector('[data-testid="conclude-card"]', { timeout: 60000 });
		await settled(chatId);
		await t.shot("3-concluded");

		back = await leaveAndGoBack(chatId);
		await t.shot("4-back-after-answering");
		t.ok(back.conclude.includes(verdict), "Back after answering shows the conclude card");
		t.ok(!back.field, "Back after answering does not reopen the answered problem's dock");
		const served = await api(base, `/api/chats/${chatId}`);
		t.ok(served.turnInFlight === false && JSON.stringify(served.messages).includes(answer), "GET /api/chats/:id holds the answer and no turn runs");

		const header = () => text(page, "button[data-plugin-chrome-title]");
		const savedTitle = async () => (await api(base, `/api/chats/${chatId}`)).title;
		const headerTitle = `Renamed in header ${Date.now()}`;
		await page.click("button[data-plugin-chrome-title]");
		await page.waitForSelector('input[aria-label="Session title"]', { timeout: 5000 });
		await page.keyboard.type(headerTitle);
		await page.keyboard.press("Enter");
		await page.waitForFunction((title) => document.querySelector("button[data-plugin-chrome-title]")?.innerText === title, { timeout: 10000 }, headerTitle);
		await leaveAndGoBack(chatId);
		await t.shot("5-back-after-header-rename");
		t.ok((await header()) === headerTitle && (await savedTitle()) === headerTitle, `Back after a header rename shows the new title (header ${JSON.stringify(await header())})`);

		const sidebarTitle = `Renamed in sidebar ${Date.now()}`;
		await page.click('[data-testid="new-session"]');
		await page.waitForFunction(() => location.pathname === "/chat/new", { timeout: 30000 });
		await W(800);
		const row = await page.evaluateHandle((title) => [...document.querySelectorAll('[data-testid="session-row"]')].find((r) => r.innerText.split("\n")[0] === title), headerTitle);
		const box = await row.asElement().boundingBox();
		await page.mouse.click(box.x + 20, box.y + 10, { button: "right" });
		await page.waitForSelector('[data-testid="ctx-rename"]', { timeout: 5000 });
		await page.click('[data-testid="ctx-rename"]');
		await page.waitForSelector('[data-testid="session-rename-input"]', { timeout: 5000 });
		await page.evaluate(() => document.querySelector('[data-testid="session-rename-input"]').select());
		await page.keyboard.type(sidebarTitle);
		await page.keyboard.press("Enter");
		for (let i = 0; i < 20 && (await savedTitle()) !== sidebarTitle; i++) await W(250);
		await page.goBack();
		await page.waitForFunction((id) => location.pathname === `/chat/${id}`, { timeout: 30000 }, chatId);
		await W(2500);
		await t.shot("6-back-after-sidebar-rename");
		t.ok((await header()) === sidebarTitle && (await savedTitle()) === sidebarTitle, `Back after a sidebar rename made while away shows the new title (header ${JSON.stringify(await header())})`);
	},

	async "load-continuation"(ctx, t) {
		const { page, base, dataDir } = ctx;
		const instance = path.join(dataDir, "..");
		const scriptFile = path.join(instance, "script.json");
		const seeded = fs.existsSync(scriptFile) && fs.existsSync(path.join(instance, "content", "bank", "accounting.jsonl"));
		t.ok(seeded, "instance was launched with --seed cards --script load-continuation.json");
		if (!seeded) return;
		const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps;
		const [refused, cut, owed] = [0, 1, 2].map((i) => steps[i]?.content.find((b) => b.type === "toolCall" && b.name === "grade_card")?.arguments);
		const reaction = steps[3]?.content.find((b) => b.type === "text")?.text;
		t.ok(steps.length === 4 && refused?.verdict === "right" && cut?.verdict === "wrong" && owed?.verdict === "wrong" && reaction, "script has the load-continuation shape (a refused right claim, the grade the drive cuts, the continuation's grade, the Learn reaction)");
		if (!(refused && cut && owed && reaction)) return;
		const chatFile = (id) => path.join(dataDir, "chats", `${id}.json`);
		const settled = async (id) => { for (let i = 0; i < 100 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(300); await W(600); };
		// Typing the address or a reload: the events channel connects after the
		// scripted turn has settled, so only the view's own attach can show it.
		const openCold = async (id, shows, arg) => {
			const from = Date.now();
			await page.goto(`${base}/chat/${id}`, { waitUntil: "domcontentloaded", timeout: 90000 });
			const ok = await page.waitForFunction(shows, { timeout: 20000, polling: 100 }, arg).then(() => true, () => false);
			return { ok, ms: Date.now() - from };
		};
		const grades = (messages) => messages.filter((m) => m.role === "assistant" && m.content.some((b) => b.type === "toolCall" && b.name === "grade_card"));

		await ctx.goHome();
		await page.click('[data-testid="topic-practice-accounting"]');
		await page.waitForFunction(() => location.pathname.startsWith("/chat/chat_"), { timeout: 90000 });
		const cardChat = new URL(page.url()).pathname.split("/").pop();
		await page.waitForSelector('[data-testid="practice-card"][data-phase="front"]', { timeout: 90000 });
		await page.click('[data-testid="card-type"]');
		await page.waitForSelector('[data-testid="card-answer"]');
		await page.click('[data-testid="card-answer"]');
		await page.keyboard.type("net income falls by $10");
		await page.click('[data-testid="card-submit"]');
		await page.waitForFunction((line) => document.querySelector('[data-testid="card-flip-line"]')?.innerText.includes(line), { timeout: 60000 }, cut.line);
		await settled(cardChat);
		await ctx.goHome();
		// A server stop between the two grading calls leaves the record on the
		// refused grade, owing the next one.
		const record = JSON.parse(fs.readFileSync(chatFile(cardChat), "utf8"));
		record.messages = record.messages.slice(0, record.messages.indexOf(grades(record.messages).at(-1)));
		fs.writeFileSync(chatFile(cardChat), JSON.stringify(record, null, "\t"));
		let served = await api(base, `/api/chats/${cardChat}`);
		const tail = served.messages.at(-1);
		t.ok(tail?.role === "toolResult" && tail.toolName === "grade_card" && tail.isError && !served.turnInFlight, `the card's record ends on the refused grade and no turn runs (${tail?.role} ${tail?.toolName})`);
		const cardBefore = grades(served.messages).length;

		const card = await openCold(cardChat, (line) => {
			const el = document.querySelector('[data-testid="practice-card"]');
			return el?.dataset.phase === "retry" && el.querySelector('[data-testid="card-flip-line"]')?.innerText.includes(line) &&
				el.querySelector('[data-testid="card-skip"]')?.disabled === false && !!el.querySelector('[data-testid="card-type"], [data-testid="card-answer"]') && !el.querySelector('[data-testid="card-checking"]');
		}, owed.line);
		await t.shot("1-card-continued-on-open");
		const shownCard = await page.evaluate(() => { const el = document.querySelector('[data-testid="practice-card"]'); return { phase: el?.dataset.phase, line: el?.querySelector('[data-testid="card-flip-line"]')?.innerText ?? null, checking: !!el?.querySelector('[data-testid="card-checking"]'), skip: el?.querySelector('[data-testid="card-skip"]')?.disabled === false }; });
		t.ok(card.ok, `opened cold, the card shows the continuation's retry flip with Skip enabled and an answer box, no "Checking your answer…", and no reload (${card.ok ? `${card.ms} ms after open` : `still ${JSON.stringify(shownCard)} after 20 s`})`);
		await settled(cardChat);
		served = await api(base, `/api/chats/${cardChat}`);
		t.ok(grades(served.messages).length === cardBefore + 1 && served.messages.at(-1)?.details?.cardFlip?.line === owed.line, `the record holds exactly one more grade, the continuation's retry (${grades(served.messages).length - cardBefore} more)`);

		const golden = JSON.parse(fs.readFileSync(chatFile("chat_mv27rrra_feff23b6"), "utf8"));
		const replied = golden.messages.findIndex((m, i) => m.role === "toolResult" && m.toolName === "ask_user_question" && golden.messages[i + 1]?.role === "assistant");
		const learnChat = "chat_owedreply_0b7c0a01";
		fs.writeFileSync(chatFile(learnChat), JSON.stringify({ id: learnChat, title: "Owed reply", createdAt: golden.createdAt, updatedAt: golden.updatedAt, messages: golden.messages.slice(0, replied + 1) }, null, "\t"));
		served = await api(base, `/api/chats/${learnChat}`);
		t.ok(served.messages.at(-1)?.toolName === "ask_user_question" && !served.turnInFlight, `the Learn record ends on an answered question the tutor has not replied to (${served.messages.length} messages)`);
		const learnBefore = served.messages.length;

		const learn = await openCold(learnChat, (words) => document.body.innerText.includes(words), reaction);
		await t.shot("2-learn-continued-on-open");
		t.ok(learn.ok, `opened cold, the Learn session shows the continuation's reply with no reload (${learn.ok ? `${learn.ms} ms after open` : "not after 20 s"})`);
		await settled(learnChat);
		served = await api(base, `/api/chats/${learnChat}`);
		t.ok(served.messages.length === learnBefore + 1 && JSON.stringify(served.messages.at(-1)?.content).includes(reaction), `the record holds exactly the one reply (${served.messages.length - learnBefore} new message(s))`);
		t.ok(ctx.consoleErrors.length === 0, `no page errors (${ctx.consoleErrors.join(" | ")})`);
	},

	async "bank-practice"(ctx, t) {
		const { page, base, dataDir } = ctx;
		const instance = path.join(dataDir, "..");
		const scriptFile = path.join(instance, "script.json");
		t.ok(fs.existsSync(scriptFile) && fs.existsSync(path.join(instance, "content", "bank")), "instance was launched with --seed bank --script bank-practice.json");
		if (!fs.existsSync(scriptFile) || !fs.existsSync(path.join(instance, "content", "bank"))) return;
		const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps;
		const unused = steps[0]?.content[0]?.text;
		t.ok(steps.length === 1 && unused, "script has the bank-practice shape: one step, which no call should take");
		if (!unused) return;
		t.ok(/\[ib\] Question Bank: 4 items, 0 rejected/.test(fs.readFileSync(path.join(instance, "server.log"), "utf8")), "server log: the IB plugin loaded the seeded bank, every item tagged with a seeded curriculum Idea");
		const recordOf = (id) => JSON.parse(fs.readFileSync(path.join(dataDir, "chats", `${id}.json`), "utf8"));

		await ctx.goHome();
		await t.shot("1-home");
		await page.click('[data-testid="topic-practice-accounting"]');
		await page.waitForFunction(() => location.pathname.startsWith("/chat/"), { timeout: 90000 });
		const chatId = new URL(page.url()).pathname.split("/").pop();
		await page.waitForSelector('[data-testid="practice-card"][data-phase="front"]', { timeout: 60000 });
		await W(500);
		await t.shot("2-due-card");
		const tags = await page.$$eval('[data-testid="card-tag"]', (els) => els.map((e) => e.innerText.trim()));
		const question = await text(page, '[data-testid="card-question"]');
		const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
		const weekday = yesterday.toLocaleDateString("en-US", { weekday: "short" });
		t.ok(question.includes("Depreciation rises by $10") && JSON.stringify(tags) === JSON.stringify(["Easy", `You missed this on ${weekday}`]), `the due Idea's card comes first, tagged with yesterday's miss (${JSON.stringify(tags)})`);
		const record = recordOf(chatId);
		const pose = record.messages.find((m) => m.role === "toolResult" && m.details?.card);
		t.ok(record.topic === "accounting" && pose?.details?.pluginProblem?.input?.modelSolution?.startsWith("Net income falls by $7.50"), "the card's pose carries the bank's model answer for the tutor");
		t.ok(!record.messages.some((m) => m.role === "assistant" && m.provider !== "synthetic"), "no model call posed it");
		const shown = (await text(page)).match(/7\.5|2\.50|tax saving|model answer/gi) ?? [];
		t.ok(!shown.length, `nowhere on the page is the answer shown before the learner gives it (${shown.join(", ") || "none"})`);

		await ctx.goHome();
		await page.waitForSelector('[data-testid="topic-practice-accounting"]', { timeout: 30000 });
		t.ok(!(await page.$('[data-testid^="topic-pick-"]')) && !recordOf(chatId).messages.some((m) => m.role === "assistant" && m.provider !== "synthetic"), "Home offers no Pick ideas, and the session made no model call");
	},

	async recap(ctx, t) {
		const { page, base, dataDir } = ctx;
		const scriptFile = path.join(dataDir, "..", "script.json");
		t.ok(fs.existsSync(scriptFile), "instance was launched with --script");
		if (!fs.existsSync(scriptFile)) return;
		const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps;
		const said = (i) => steps[i]?.content.find((b) => b.type === "text")?.text;
		const pose = steps[0]?.content.find((b) => b.type === "toolCall" && b.name === "problem")?.arguments;
		const written = steps[3]?.content.find((b) => b.type === "toolCall" && b.name === "write_recap")?.arguments;
		const [afterConclude, closing, prober] = [said(2), said(4), said(5)];
		t.ok(pose && written && afterConclude && closing && prober, "script has the recap shape (pose, conclude, closing words, write_recap, closing line, Prober reply)");
		if (!(pose && written && afterConclude && closing && prober)) return;
		const recordFile = path.join(dataDir, "core-plugin-data", "ib", "practice-record.json");
		t.ok(!fs.existsSync(recordFile), "the Practice Record starts empty (no core-plugin-data/ib/practice-record.json)");
		const chatFile = (id) => JSON.parse(fs.readFileSync(path.join(dataDir, "chats", `${id}.json`), "utf8"));
		const settled = async (id) => {
			for (let i = 0; i < 60 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(500);
			await W(1200);
		};
		const opened = async () => {
			await page.waitForFunction(() => location.pathname.startsWith("/chat/chat_"), { timeout: 90000 });
			return new URL(page.url()).pathname.split("/").pop();
		};
		const shows = (s) => page.waitForFunction((s) => document.body.innerText.includes(s) || document.body.innerText.includes("Scripted model error"), { timeout: 90000 }, s);
		const scriptHeld = async () => t.ok(!(await text(page)).includes("Scripted model error"), "the script did not run out (no unplanned model call)");
		const post = (chatId, input) => fetch(base + "/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chatId, input }) });
		const composerGone = async () => !(await page.$('button[aria-label="Send"], button[aria-label="Stop"], [data-testid="practice-thinking-field"]'));
		const plusDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
		const d = new Date();
		const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

		await ctx.goHome();
		await page.click('[data-testid="topic-practice-accounting"]');
		const practiceId = await opened();
		await shows(pose.statement);
		await settled(practiceId);
		await scriptHeld();
		t.ok((await ids(page)).includes("end-session"), "a Practice session has End session in its header");
		await page.click('[data-testid="practice-thinking-field"] [contenteditable]');
		await page.keyboard.type("verify answer: net income falls by 7.50 dollars");
		await page.click('[data-testid="practice-send"]');
		await shows(afterConclude);
		await page.waitForSelector('[data-testid="conclude-card"]', { timeout: 10000 });
		await settled(practiceId);
		await t.shot("1-practice-concluded");

		await page.click('[data-testid="end-session"]');
		await page.waitForSelector('[data-testid="recap"]', { timeout: 60000 });
		await shows(closing);
		await settled(practiceId);
		await page.waitForSelector('[data-testid="session-ended"]', { timeout: 15000 });
		await page.evaluate(() => document.querySelector('[data-testid="recap"]')?.scrollIntoView({ block: "center" }));
		await t.shot("2-recap");
		await scriptHeld();
		t.ok((await text(page, '[data-testid="practice-end-line"]')).trim().toLowerCase() === "end session", "the transcript shows the End session line where the student pressed it");
		const sections = await page.$$eval('[data-testid="recap"] .ib-recap-section', (els) => els.map((s) => [s.dataset.testid, s.querySelector("h4").textContent, [...s.querySelectorAll("li")].map((li) => li.textContent)]));
		const expected = [["recap-solid", "Solid", ["Relational model (Information Principle)"]], ["recap-learn-next", "Learn next", ["Tax shield on D&A"]], ["recap-careless", "Careless", ["Sign of the change in cash"]]];
		t.ok(JSON.stringify(sections) === JSON.stringify(expected), `the Recap shows Solid, Learn next and Careless in that order, the proposition by its graph name (${JSON.stringify(sections)})`);
		const card = await text(page, '[data-testid="recap"]');
		t.ok(!card.includes("Arithmetic on the tax rate") && card.includes("1 other idea will come back in Practice."), "the execution slip is not listed for Learn; the Recap says one other idea comes back in Practice");
		t.ok((await text(page)).includes(closing), "the Practitioner's closing line follows the Recap");
		const have = await ids(page);
		t.ok(!have.includes("end-session"), "End session is gone once the session has ended");
		t.ok((await text(page, '[data-testid="session-ended"]')).includes("This session has ended.") && (await composerGone()), "the composer gives way to 'This session has ended.'");

		const record = JSON.parse(fs.readFileSync(recordFile, "utf8"));
		const recap = record.recaps?.[0];
		t.ok(record.version === 1 && record.recaps.length === 1 && recap.session === practiceId && recap.at === today, `practice-record.json holds one Recap, for ${practiceId}, dated today (${recap?.session}, ${recap?.at})`);
		const entries = recap.entries.map((e) => [e.idea.kind === "proposition" ? e.idea.id : e.idea.text, e.topic, e.outcome, e.nextReturn, e.learnNext === true]);
		const want = [
			["n_465398b5356a", "accounting", "solid", plusDays(today, 3), false],
			["Tax shield on D&A", "accounting", "missed", plusDays(today, 1), true],
			["Sign of the change in cash", "accounting", "careless", plusDays(today, 3), false],
			["Arithmetic on the tax rate", "accounting", "missed", plusDays(today, 1), false],
		];
		t.ok(JSON.stringify(entries) === JSON.stringify(want), `one entry per Idea with its outcome and next return: solid and careless in 3 days, misses in 1 (${JSON.stringify(entries)})`);
		t.ok(typeof chatFile(practiceId).endedAt === "string", `chats/${practiceId}.json has endedAt`);
		const recordBytes = fs.readFileSync(recordFile, "utf8");
		const again = await post(practiceId, { type: "end" });
		t.ok(again.status === 403 && (await again.json()).error === "This session has ended.", `a second End session is refused with 403 (${again.status})`);
		t.ok(fs.readFileSync(recordFile, "utf8") === recordBytes, "the second end wrote nothing: the record is byte-identical");
		await page.reload({ waitUntil: "networkidle2" });
		await page.waitForSelector('[data-testid="recap"]', { timeout: 60000 });
		await W(800);
		t.ok((await ids(page)).includes("session-ended") && !(await ids(page)).includes("end-session") && (await composerGone()), "after a reload the session still shows the Recap and that it ended");

		await ctx.goHome();
		await page.click('[data-testid="topic-learn-accounting"]');
		await page.waitForSelector('div[aria-label="What do you want to learn?"]', { timeout: 60000 });
		await page.click('div[aria-label="What do you want to learn?"]');
		await page.keyboard.press("Enter");
		const learnId = await opened();
		await shows(prober);
		await settled(learnId);
		await scriptHeld();
		await t.shot("3-learn");
		t.ok((await ids(page)).includes("end-session"), "a Learn session has End session in its header");
		const messages = chatFile(learnId).messages.length;
		await page.click('[data-testid="end-session"]');
		await page.waitForSelector('[data-testid="session-ended"]', { timeout: 15000 });
		await W(800);
		await t.shot("4-learn-ended");
		t.ok(!(await ids(page)).includes("end-session") && !(await ids(page)).includes("recap") && (await composerGone()), "Learn ends at once with no Recap; the composer gives way to the ended notice");
		const learn = chatFile(learnId);
		t.ok(typeof learn.endedAt === "string" && !("kind" in learn) && learn.messages.length === messages, `chats/${learnId}.json: endedAt set, a Learn session, no new messages (no turn ran)`);
		t.ok(fs.readFileSync(recordFile, "utf8") === recordBytes, "Learn's End session writes nothing to the Practice Record");
		const refused = await post(learnId, { type: "text", text: "one more question" });
		t.ok(refused.status === 403, `the ended Learn session refuses new input with 403 (${refused.status})`);
	},

	async "auto-recap"(ctx, t) {
		const { page, base, dataDir, browser } = ctx;
		const run = path.join(dataDir, "..");
		const scriptFile = path.join(run, "script.json");
		t.ok(fs.existsSync(scriptFile), "instance was launched with --script");
		if (!fs.existsSync(scriptFile)) return;
		const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps;
		const said = (i) => steps[i]?.content.find((b) => b.type === "text")?.text;
		const call = (i, name) => steps[i]?.content.find((b) => b.type === "toolCall" && b.name === name)?.arguments;
		const [prober, pose, closing, next, endedIdeas, endedLine, posePending, closingPending, proberNext] = [said(0), call(1, "problem"), said(4), call(6, "problem"), call(8, "write_recap"), said(9), call(10, "problem"), said(12), said(14)];
		const shaped = prober && pose && call(2, "write_recap") && call(3, "conclude") && closing && call(5, "write_recap") && next && call(7, "write_recap") && endedIdeas && endedLine && posePending && call(11, "conclude") && closingPending && call(13, "write_recap") && proberNext;
		t.ok(shaped, "script has the auto-recap shape (Prober reply; a problem, a Recap, conclude and closing words, a Recap, the next problem, a Recap, End session's Recap and closing line; a second problem with its conclude, closing words and Recap; a second Prober reply)");
		if (!shaped) return;
		const log = () => fs.readFileSync(path.join(run, "server.log"), "utf8");
		const recordFile = path.join(dataDir, "core-plugin-data", "ib", "practice-record.json");
		t.ok(!fs.existsSync(recordFile), "the Practice Record starts empty (no core-plugin-data/ib/practice-record.json)");
		const recaps = () => (fs.existsSync(recordFile) ? JSON.parse(fs.readFileSync(recordFile, "utf8")).recaps : []);
		const recapOf = (id) => recaps().find((r) => r.session === id);
		const bytes = () => fs.readFileSync(recordFile, "utf8");
		const chatFile = (id) => JSON.parse(fs.readFileSync(path.join(dataDir, "chats", `${id}.json`), "utf8"));
		const lastReply = (id) => chatFile(id).messages.findLast((m) => m.role === "assistant" && ["stop", "length", "toolUse"].includes(m.stopReason))?.id;
		const settled = async (id) => {
			for (let i = 0; i < 60 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(500);
			await W(1200);
		};
		const opened = async (except) => {
			await page.waitForFunction((except) => location.pathname.startsWith("/chat/chat_") && !location.pathname.endsWith(`/${except}`), { timeout: 90000 }, except ?? "");
			return new URL(page.url()).pathname.split("/").pop();
		};
		const shows = (s) => page.waitForFunction((s) => document.body.innerText.includes(s) || document.body.innerText.includes("Scripted model error"), { timeout: 90000 }, s);
		const scriptHeld = async () => t.ok(!(await text(page)).includes("Scripted model error"), "the script did not run out (no unplanned model call)");
		const until = async (check) => { for (let i = 0; i < 120 && !check(); i++) await W(250); return check(); };
		const quiet = () => W(4000);
		const field = '[data-testid="practice-thinking-field"] [contenteditable]';
		const thinking = (on) => on.evaluate((s) => document.querySelector(s)?.innerText.trim() ?? null, field);
		const stillOpen = async (on) => {
			const have = await ids(on);
			return have.includes("end-session") && !have.includes("session-ended") && (have.includes("practice-thinking-field") || !!(await on.$('[data-testid="composer"]')));
		};
		const homeShown = async () => { await page.waitForFunction(() => location.pathname === "/", { timeout: 30000 }); await page.waitForSelector('[data-testid="topic-cards"]', { timeout: 30000 }); };
		const backToSession = async (id) => {
			await page.evaluate(() => [...document.querySelectorAll('[data-testid^="session-row"]')].find((row) => row.innerText.startsWith("Accounting"))?.click());
			await page.waitForFunction((id) => location.pathname === `/chat/${id}`, { timeout: 30000 }, id);
			await page.waitForSelector('[data-testid="end-session"]', { timeout: 30000 });
			await W(1500);
		};
		const plusDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
		const d = new Date();
		const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
		const entriesOf = (recap) => recap?.entries.map((e) => [e.idea.kind === "proposition" ? e.idea.id : e.idea.text, e.outcome, e.nextReturn, e.learnNext === true]);
		const leftEntries = [["n_465398b5356a", "missed", plusDays(today, 1), false], ["Sign of the change in cash", "careless", plusDays(today, 3), false]];

		await ctx.goHome();
		await page.click('[data-testid="topic-learn-accounting"]');
		await page.waitForSelector('div[aria-label="What do you want to learn?"]', { timeout: 60000 });
		await page.click('div[aria-label="What do you want to learn?"]');
		await page.keyboard.press("Enter");
		const learnId = await opened();
		await shows(prober);
		await settled(learnId);
		t.ok((await text(page)).includes(prober), "opening Home touched no model step: the Learn session gets the script's first reply");
		const learnMessages = chatFile(learnId).messages.length;

		await ctx.goHome();
		await page.click('[data-testid="topic-practice-accounting"]');
		const leftId = await opened();
		await shows(pose.statement);
		await settled(leftId);
		const half = "verify half answer: net income falls by";
		await page.click(field);
		await page.keyboard.type(half);
		await t.shot("1-mid-problem-half-typed");
		await quiet();
		t.ok(recaps().length === 0 && chatFile(leftId).endedAt === undefined, "with no timer, nothing is written while the learner stays in the session");

		const second = await browser.newPage();
		await second.setViewport({ width: 1400, height: 900 });
		await second.goto(base + "/", { waitUntil: "networkidle2", timeout: 90000 });
		t.ok(await until(() => recapOf(leftId)), "Home opened in a second window writes the Recap of the session open in the first");
		const first = recapOf(leftId);
		t.ok(first.at === today && first.leftOpenThrough === lastReply(leftId) && first.entries.length === 0, `it covers the session through its last reply ${first.leftOpenThrough}, with no Idea tested yet (${JSON.stringify(first)})`);
		t.ok(log().includes(`[ib] auto-Recap for ${leftId} written through ${first.leftOpenThrough}. The session stays open.`), "the server log shows the Recap written with the session left open");
		await quiet();
		await page.bringToFront();
		await t.shot("2-first-window-after-second-opened-home");
		t.ok(chatFile(leftId).endedAt === undefined, `chats/${leftId}.json has no endedAt: only End session ends a Practice session`);
		t.ok((await stillOpen(page)) && (await thinking(page)) === half, `the first window keeps End session, Your thinking and the half-typed answer (${JSON.stringify(await thinking(page))})`);
		const once = bytes();
		await second.reload({ waitUntil: "networkidle2", timeout: 90000 });
		await quiet();
		t.ok(bytes() === once, "a second Home open with nothing more answered rewrites nothing: the record is byte-identical");
		await second.close();

		await page.click(field);
		await page.keyboard.type(" 7.50 dollars");
		await page.click('[data-testid="practice-send"]');
		await shows(closing);
		await page.waitForSelector('[data-testid="conclude-card"]', { timeout: 10000 });
		await settled(leftId);
		await scriptHeld();

		await page.goBack({ waitUntil: "networkidle2", timeout: 90000 });
		await homeShown();
		t.ok(await until(() => recapOf(leftId)?.leftOpenThrough === lastReply(leftId)), "browser Back to Home rewrites the Recap after the answer (Next reuses the page, so Home posts the open itself)");
		await t.shot("3-back-to-home");
		const answered = recapOf(leftId);
		t.ok(recaps().length === 1 && answered.leftOpenThrough !== first.leftOpenThrough && JSON.stringify(entriesOf(answered)) === JSON.stringify(leftEntries), `one Recap for the session, rewritten: the execution slip whose retest never happened is missed, back in 1 day (${JSON.stringify(entriesOf(answered))})`);
		t.ok(chatFile(leftId).endedAt === undefined, "the session is still open");

		await backToSession(leftId);
		t.ok(await stillOpen(page), "back in the session from the sidebar, it is open: End session and the composer are there, no ended notice");
		await domClick(page, '[data-testid="next-problem-button"]');
		await shows(next.statement);
		await settled(leftId);
		await page.waitForSelector(field, { timeout: 30000 });
		await page.click(field);
		await page.keyboard.type(half);
		await chord(page, "g");
		await homeShown();
		t.ok(await until(() => recapOf(leftId)?.leftOpenThrough === lastReply(leftId)), "Mod+G mid-problem rewrites the Recap through the new problem");
		await t.shot("4-home-after-mod-g");
		const rewritten = bytes();
		t.ok(recaps().length === 1 && chatFile(leftId).endedAt === undefined, "still one Recap for the session, and the session is open");
		await page.reload({ waitUntil: "networkidle2", timeout: 90000 });
		await homeShown();
		await quiet();
		t.ok(bytes() === rewritten, "Home opened again with nothing more answered: the record is byte-identical, so the rewrite happened once");

		await backToSession(leftId);
		t.ok(await stillOpen(page), "back in the session, it is open with the next problem's Your thinking");
		const draft = await thinking(page);
		console.log(`NOTE  [auto-recap] single-window return to the session: Your thinking holds ${JSON.stringify(draft)}; the draft lives in the session view, which unmounts when the learner leaves it`);
		await t.shot("5-back-in-session");
		await page.click('[data-testid="end-session"]');
		await page.waitForSelector('[data-testid="recap"]', { timeout: 60000 });
		await shows(endedLine);
		await settled(leftId);
		await page.waitForSelector('[data-testid="session-ended"]', { timeout: 15000 });
		await t.shot("6-end-session");
		const final = recapOf(leftId);
		const wantEnded = [["n_465398b5356a", "missed", plusDays(today, 1), false], ["Tax saving on the expense", "missed", plusDays(today, 1), true]];
		t.ok(recaps().length === 1 && final.leftOpenThrough === undefined && JSON.stringify(entriesOf(final)) === JSON.stringify(wantEnded), `End session writes its own Recap over the left-open one (${JSON.stringify(final)})`);
		t.ok(typeof chatFile(leftId).endedAt === "string" && !(await ids(page)).includes("end-session"), `End session ends it: chats/${leftId}.json has endedAt and End session is gone`);
		const ended = bytes();
		await chord(page, "g");
		await homeShown();
		await quiet();
		t.ok(bytes() === ended, "Home after End session leaves the final Recap byte-identical");
		const learn = chatFile(learnId);
		t.ok(learn.endedAt === undefined && learn.messages.length === learnMessages && !recapOf(learnId), `the Learn session, also left open, is still open with no Recap (${learnId})`);

		await ctx.goHome();
		await page.click('[data-testid="topic-practice-accounting"]');
		const pendingId = await opened();
		await shows(posePending.statement);
		await settled(pendingId);
		await page.click(field);
		await page.keyboard.type("verify answer: timing");
		await page.click('[data-testid="practice-send"]');
		await shows(closingPending);
		await settled(pendingId);
		await scriptHeld();
		await t.shot("7-second-practice-left-open");
		t.ok(!recapOf(pendingId) && chatFile(pendingId).endedAt === undefined, "the second Practice session is open with no Recap yet");
		await page.click('[data-testid="new-session"]');
		await page.waitForSelector('div[aria-label="What do you want to learn?"]', { timeout: 60000 });
		await page.click('div[aria-label="What do you want to learn?"]');
		await page.keyboard.type("verify: deferred tax");
		await page.keyboard.press("Enter");
		const nextId = await opened(pendingId);
		t.ok(await until(() => recapOf(pendingId)), "starting a Learn session from the sidebar writes the left session's Recap");
		await shows(proberNext);
		await settled(nextId);
		await t.shot("8-new-session-started");
		const pending = recapOf(pendingId);
		t.ok(pending.leftOpenThrough === lastReply(pendingId) && JSON.stringify(entriesOf(pending)) === JSON.stringify([["Deferred tax liability", "missed", plusDays(today, 1), true]]), `the second session's Recap is written (${JSON.stringify(entriesOf(pending))})`);
		t.ok(recaps().length === 2 && isDeepStrictEqual(recapOf(leftId), final), "the record keeps End session's Recap as it was and gains one");
		t.ok(chatFile(pendingId).endedAt === undefined && chatFile(nextId).endedAt === undefined, `both ${pendingId} and the new session ${nextId} stay open`);
		t.ok((await text(page)).includes(proberNext), "the new Learn session gets the script's last reply");
		await scriptHeld();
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
		await ctx.goHome();
		await page.click('[data-testid="topic-learn-accounting"]');
		await page.waitForSelector('div[aria-label="What do you want to learn?"]', { timeout: 60000 });
		await page.click('div[aria-label="What do you want to learn?"]');
		await page.keyboard.type("verify: debt-funded capex through the three statements");
		await page.keyboard.press("Enter");
		await page.waitForFunction(() => location.pathname.startsWith("/chat/chat_"), { timeout: 90000 });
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
		t.ok(after.length === before.length + 1 && after.some((c) => c.id === chatId && c.kind !== "practice"), `GET /api/chats lists one new Learn session (${before.length} -> ${after.length})`);
		await show(0);
		await t.shot("2-step-1-of-1");
		let [first, second] = await flows();
		t.ok(first?.step === "Statement Flow · Step 1 of 1 · Tax rate 25%" && first.event === "Debt issued: 100 in year 1", `the teacher's first reply opens the Statement Flow on its one event (${first?.step} / ${first?.event})`);
		t.ok(!second, "one Statement Flow before the first check");
		t.ok(JSON.stringify(first.rows) === JSON.stringify(["income.pretax-income 0", "income.net-income 0", "cashFlow.operating 0", "cashFlow.investing 0", "cashFlow.debt-issued +100*", "cashFlow.financing +100*", "balance.cash +100*", "balance.total-assets +100*", "balance.debt +100*", "balance.total-liabilities +100*", "balance.total-equity 0"]), `only changed lines show, each section closes on its subtotal, changed ones marked (${first.rows.join(", ")})`);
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
		t.ok(JSON.stringify(second.rows) === JSON.stringify(["income.pretax-income 0", "income.net-income 0", "cashFlow.operating 0", "cashFlow.capex -100*", "cashFlow.investing -100*", "cashFlow.financing +100", "balance.cash 0*", "balance.ppe +100*", "balance.total-assets +100", "balance.total-liabilities +100", "balance.total-equity 0"]), `unchanged lines hide; unchanged subtotals show unmarked (${second.rows.join(", ")})`);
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
		t.ok(second.step === "Statement Flow · Step 2 of 2 · Tax rate 25%" && second.rows.length === 30, `Next returns to the last event, and Show all lines shows all 30 lines (${second.rows.length})`);
		const offSection = ["income.operating-income", "cashFlow.net-change-in-cash", "balance.total-liabilities-and-equity"];
		t.ok(!second.rows.some((r) => offSection.includes(r.split(" ")[0])), "even with every line shown, totals show only at section ends (no Operating income, Net change in cash, or Total liabilities and equity)");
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
		const instance = path.join(dataDir, "..");
		const scriptFile = path.join(instance, "script.json"), contentDirFile = path.join(instance, "content-dir");
		t.ok(fs.existsSync(scriptFile) && fs.existsSync(contentDirFile), "instance was launched with --seed content --script taught-graph.json");
		if (!fs.existsSync(scriptFile) || !fs.existsSync(contentDirFile)) return;
		const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps;
		const pose = steps[1]?.content.find((b) => b.name === "problem")?.arguments;
		const hint = steps[3]?.content.find((b) => b.type === "text")?.text;
		t.ok(steps.length === 4 && pose && hint, "script has the taught-graph shape (map reads, a problem, map reads again, a hint)");
		if (!(pose && hint)) return;
		const contentDir = fs.readFileSync(contentDirFile, "utf8").trim();
		const { ideas } = JSON.parse(fs.readFileSync(path.join(contentDir, "curriculum", "curriculum.json"), "utf8"));
		const lesson = ideas.slice(0, 3), untaught = ideas.slice(3);
		const settled = async (id) => {
			for (let i = 0; i < 60 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(500);
			await W(800);
		};
		const listed = (out) => out.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2));
		const leakedFrom = (outs) => untaught.filter((i) => outs.some((out) => listed(out).includes(i.name))).map((i) => i.name);

		const log = fs.readFileSync(path.join(instance, "server.log"), "utf8");
		const delivered = log.match(/\[curriculum\] (\d+) Ideas in (.+): (\d+) added to the Knowledge Graph in (\d+) ms/);
		// A launch whose first `next dev` exits on its upgrade notice starts twice, so the logged start can be the rerun that adds nothing.
		t.ok(delivered && Number(delivered[1]) === ideas.length && delivered[2] === contentDir && [0, ideas.length].includes(Number(delivered[3])), `server start delivered the content checkout's ${ideas.length} Ideas (${delivered?.[0] ?? "no [curriculum] line"})`);
		const loaded = log.match(/\[ib\] Question Bank: (\d+) items, (\d+) rejected\. Curriculum and bank loaded in (\d+) ms/);
		t.ok(loaded && Number(loaded[1]) > 0 && loaded[2] === "0", `the IB plugin loaded the bank with no rejects (${loaded?.[0] ?? "no [ib] Question Bank line"})`);
		const startMs = Number(delivered?.[4]) + Number(loaded?.[3]);
		t.ok(startMs < 500, `server start spent ${startMs} ms delivering the curriculum and loading the curriculum and bank (bound 500 ms)`);
		const sources = JSON.parse(fs.readFileSync(path.join(dataDir, "graph", "sources.json"), "utf8"));
		const ideaIds = new Set(ideas.map((i) => i.id));
		const nodesFile = path.join(dataDir, "graph", "nodes.jsonl");
		const ideaLines = fs.readFileSync(nodesFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((n) => ideaIds.has(n.id));
		t.ok(sources[CURRICULUM_SOURCE] && ideaLines.length === ideas.length && ideaLines.every((n) => n.provenance.length === 1 && n.provenance[0].chatId === CURRICULUM_SOURCE), `nodes.jsonl: exactly one line per Idea, keyed by its Idea id, with ${CURRICULUM_SOURCE} as its only source (${ideaLines.length} lines)`);

		await ctx.goHome();
		await W(2000);
		await t.shot("1-home-with-curriculum");
		const shown = new Set((await api(base, "/api/graph")).propositions.map((p) => p.id));
		t.ok(ideas.every((i) => shown.has(i.id)), `GET /api/graph lists all ${ideas.length} Ideas, untaught ones included`);

		await chord(page, ",");
		await page.waitForSelector('[data-testid="settings-dialog"]', { timeout: 15000 });
		await domClick(page, '[data-testid="settings-nav-core-plugins"]');
		const ibSwitch = '[data-testid="plugin-ib"] [role="switch"]';
		await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute("aria-checked") === "true" && !document.querySelector(sel).disabled, { timeout: 30000 }, ibSwitch);
		await domClick(page, ibSwitch);
		for (let i = 0; i < 120 && (await api(base, "/api/plugins")).plugins.find((p) => p.id === "ib")?.enabled !== false; i++) await W(500);
		t.ok((await api(base, "/api/plugins")).plugins.find((p) => p.id === "ib")?.enabled === false, "Settings > Core plugins turns the IB plugin off, so Practice has no Question Bank");
		await page.keyboard.press("Escape");
		await ctx.goHome();
		await page.click('[data-testid="topic-practice-accounting"]');
		await page.waitForFunction(() => location.pathname.startsWith("/chat/"), { timeout: 90000 });
		const chatId = new URL(page.url()).pathname.split("/").pop();
		await page.waitForFunction((s) => document.querySelector('[data-testid="practice-dock"]')?.innerText.includes(s) || document.body.innerText.includes("Scripted model error"), { timeout: 90000 }, pose.statement);
		await settled(chatId);
		await t.shot("2-practice-after-map-reads");
		const session = await api(base, `/api/chats/${chatId}`);
		t.ok(session.kind === "practice" && session.topic === "accounting" && !session.messages.some((m) => m.customType === "practice-cards"), `with the IB plugin off, Practice on Accounting opens a Practice session that the model poses, not a card session (${session.kind}, ${session.topic})`);
		const reads = () => {
			const record = JSON.parse(fs.readFileSync(path.join(dataDir, "chats", `${chatId}.json`), "utf8"));
			const results = (name) => record.messages.filter((m) => m.role === "toolResult" && m.toolName === name && !m.isError).map((m) => m.content.map((c) => c.text ?? "").join(""));
			return { sessions: results("list_sessions"), propositions: results("list_propositions") };
		};
		let { sessions, propositions } = reads();
		t.ok(sessions.length === 1 && propositions.length === 2, "the chat file holds the first three map reads (list_sessions, list_propositions x2)");
		if (sessions.length !== 1 || propositions.length !== 2) return;
		t.ok(/^9 session\(s\)/.test(sessions[0]) && !sessions[0].includes(CURRICULUM_SOURCE) && !sessions[0].includes("IB curriculum"), `before any lesson, list_sessions lists only the golden seed's 9 sessions, and the Curriculum Graph is not one (${sessions[0].split("\n")[0]})`);
		t.ok(propositions[0].startsWith(`No propositions born in session "${TEACH_CHAT}"`) && propositions[1].startsWith(`No propositions born in session "${CURRICULUM_SOURCE}"`), "before any lesson, the teach session and the curriculum list no taught proposition");
		t.ok(!ideas.some((i) => [...sessions, ...propositions].some((out) => listed(out).includes(i.name))), "before any lesson, no Idea reaches the Practitioner");

		const taughtAt = new Date().toISOString();
		const teachSessionMergeLines = lesson.map((i) => ({ id: i.id, name: i.name, statement: i.statement, aliases: [], createdAt: taughtAt, provenance: [{ chatId: TEACH_CHAT, messageId: "" }] }));
		fs.appendFileSync(nodesFile, teachSessionMergeLines.map((line) => JSON.stringify(line) + "\n").join(""));
		await page.click('[data-testid="practice-thinking-field"] [contenteditable]');
		await page.keyboard.type("net income falls by $10");
		await W(300);
		await page.click('[data-testid="practice-send"]');
		await page.waitForFunction((s) => document.body.innerText.includes(s) || document.body.innerText.includes("Scripted model error"), { timeout: 60000 }, hint);
		await settled(chatId);
		await t.shot("3-practice-after-lesson-reads");
		t.ok(!(await text(page)).includes("Scripted model error"), "the script still had its steps (relaunch to replay it)");
		({ sessions, propositions } = reads());
		t.ok(sessions.length === 2 && propositions.length === 4, "the chat file holds the second three map reads");
		if (sessions.length !== 2 || propositions.length !== 4) return;
		const [, after] = sessions, [, , taught, curriculum] = propositions;
		t.ok(/^10 session\(s\)/.test(after) && new RegExp(`\\(chat, ${lesson.length} propositions, .*\\) — id: ${TEACH_CHAT}`).test(after), `after the lesson, list_sessions adds the teach session with the ${lesson.length} Ideas it touched (${after.split("\n")[0]})`);
		t.ok(taught.startsWith(`${lesson.length} proposition(s) covered in this session:\n`) && isDeepStrictEqual(listed(taught).sort(), lesson.map((i) => i.name).sort()), `list_propositions(teach session): exactly the ${lesson.length} taught Ideas (${listed(taught).join(", ")})`);
		t.ok(curriculum.startsWith(`No propositions born in session "${CURRICULUM_SOURCE}"`), "list_propositions(src_curriculum): still nothing, the curriculum alone teaches nothing");
		const leaked = leakedFrom([...sessions, ...propositions]);
		t.ok(leaked.length === 0, `none of the ${untaught.length} untaught Ideas reaches the Practitioner (${leaked.join(", ") || "none"})`);
		const shownAfter = new Set((await api(base, "/api/graph")).propositions.map((p) => p.id));
		t.ok(ideas.every((i) => shownAfter.has(i.id)), "GET /api/graph still shows every Idea");

		await page.$$eval('[data-testid="tool-call-card"] > summary', (summaries) => summaries.forEach((s) => s.click()));
		await W(800);
		await t.shot("4-map-reads-expanded");
		const cards = await page.$$eval('[data-testid="tool-call-card"]', (els) => els.map((e) => e.innerText).join("\n"));
		const cardNames = cards.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("- ")).map((l) => l.slice(2));
		t.ok(lesson.every((i) => cardNames.includes(i.name)) && !untaught.some((i) => cardNames.includes(i.name)), "the expanded tool cards show the taught Ideas and no untaught one");
	},

	async topics(ctx, t) {
		const { page, base, dataDir } = ctx;
		const scriptFile = path.join(dataDir, "..", "script.json");
		t.ok(fs.existsSync(scriptFile), "instance was launched with --script");
		if (!fs.existsSync(scriptFile)) return;
		const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps;
		const pose = steps[0]?.content.find((b) => b.type === "toolCall" && b.name === "problem")?.arguments;
		const leftOpen = steps[1]?.content[0]?.name === "write_recap";
		const prober = steps[2]?.content.find((b) => b.type === "text")?.text;
		const freeForAll = steps[3]?.content.find((b) => b.type === "text")?.text;
		t.ok(steps.length === 4 && pose && leftOpen && prober && freeForAll, "script has the topics shape (Practice pose, left-open Recap, Prober reply, Mixed review reply)");
		if (!(pose && leftOpen && prober && freeForAll)) return;
		const topics = JSON.parse(fs.readFileSync(path.join(root, "content", "topics.json"), "utf8")).topics;
		const record = (id) => JSON.parse(fs.readFileSync(path.join(dataDir, "chats", `${id}.json`), "utf8"));
		const settled = async (id) => {
			for (let i = 0; i < 60 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(500);
			await W(1200);
		};
		const opened = async () => {
			await page.waitForFunction(() => location.pathname.startsWith("/chat/chat_"), { timeout: 90000 });
			return new URL(page.url()).pathname.split("/").pop();
		};
		const replied = (s) => page.waitForFunction((s) => document.body.innerText.includes(s) || document.body.innerText.includes("Scripted model error"), { timeout: 90000 }, s);
		// Headings read through textContent: innerText would apply the CSS uppercase.
		const groups = () => page.evaluate(() => {
			const out = [];
			for (const el of document.querySelectorAll('[data-testid="session-group"], [data-testid^="session-row"]')) {
				if (el.dataset.testid === "session-group") out.push({ heading: el.textContent.trim(), rows: [] });
				else out.at(-1)?.rows.push(el.innerText.split("\n")[0]);
			}
			return out;
		});

		await ctx.goHome();
		const before = await chatsOf(base);
		await t.shot("1-topic-home");
		const cards = await page.$$eval('[data-testid^="topic-card-"]', (els) => els.map((e) => ({
			id: e.dataset.testid.slice("topic-card-".length),
			label: e.querySelector("span")?.textContent,
			actions: [...e.querySelectorAll("a, button")].map((b) => b.textContent.trim()),
		})));
		t.ok(cards.length === 9 && cards.every((c, i) => c.id === topics[i].id && c.label === topics[i].label), `nine Topic cards in content/topics.json order and labels (${cards.map((c) => c.label).join(", ")})`);
		t.ok(cards.every((c) => c.actions.join() === "Learn,Practice"), "every Topic card has Learn and Practice, and no Pick ideas");
		const free = await page.$$eval('[data-testid="mixed-review"] :is(a, button)', (els) => els.map((e) => e.textContent.trim()));
		t.ok(free.join() === "Practice", `Mixed review offers Practice only (${free.join(", ")})`);
		const paste = await page.$eval('[data-testid="paste-question"]', (el) => ({ box: el.querySelector("textarea")?.getAttribute("aria-label"), waits: el.querySelector('[data-testid="paste-question-practice"]')?.disabled }));
		t.ok(paste.box === "Paste your own question" && paste.waits === true, `Paste your own question sits below Mixed review, with Practice waiting for a question (${JSON.stringify(paste)})`);
		await page.evaluate(() => document.activeElement?.blur());
		await page.keyboard.press("Tab");
		await page.keyboard.press("Tab");
		const focused = await page.evaluate(() => document.activeElement?.dataset.testid);
		t.ok(focused === "topic-practice-accounting", `Tab walks the card controls: Learn, then Practice on Accounting (${focused})`);
		await page.evaluate(() => document.activeElement?.blur());
		await page.setViewport({ width: 700, height: 900 });
		await W(800);
		await t.shot("1b-topic-home-700");
		const clipped = await page.$$eval('[data-testid^="topic-card-"]', (els) => els.filter((c) => c.scrollWidth > c.clientWidth + 1).length);
		t.ok(clipped === 0, `at 700px wide with the sidebar open, no Topic card clips its buttons (${clipped} clipped)`);
		await page.setViewport({ width: 1400, height: 900 });
		await W(800);

		await page.click('[data-testid="topic-practice-accounting"]');
		const practiceId = await opened();
		await replied(pose.statement);
		await settled(practiceId);
		await t.shot("2-accounting-practice");
		t.ok(!(await text(page)).includes("Scripted model error"), "the script still has its steps (it is used up after one run; relaunch to replay it)");
		t.ok((await text(page, '[data-testid="problem-card"]')).includes(pose.statement), "the Accounting Practice session poses the scripted problem");
		let rec = record(practiceId);
		t.ok(rec.topic === "accounting" && rec.kind === "practice" && rec.title === "Accounting", `chats/${practiceId}.json: topic "accounting", kind practice, title Accounting (${rec.topic}, ${rec.kind}, ${rec.title})`);
		let g = await groups();
		t.ok(g[0]?.heading === "Accounting" && g[0].rows.length === 1, `sidebar: the session is under Accounting (${JSON.stringify(g[0])})`);
		t.ok(g.at(-1)?.heading === "Other sessions" && g.at(-1).rows.length === before.length, `sidebar: the ${before.length} seeded sessions with no Topic are under Other sessions, below the Topic groups`);

		await ctx.goHome();
		const recordFile = path.join(dataDir, "core-plugin-data", "ib", "practice-record.json");
		const leftOpenRecap = () => fs.existsSync(recordFile) && JSON.parse(fs.readFileSync(recordFile, "utf8")).recaps.find((r) => r.session === practiceId);
		for (let i = 0; i < 40 && !leftOpenRecap(); i++) await W(250);
		t.ok(leftOpenRecap()?.leftOpenThrough, "opening Home writes the left-open Practice session's Recap from the script, before the Learn session starts");
		await page.click('[data-testid="topic-learn-accounting"]');
		await page.waitForFunction(() => location.pathname === "/chat/new" && location.search === "?topic=accounting", { timeout: 60000 });
		await page.waitForSelector('div[aria-label="What do you want to learn?"]', { timeout: 60000 });
		await W(800);
		await t.shot("3-accounting-learn-goal-box");
		t.ok((await text(page)).includes("Learn Accounting"), "Learn opens the goal box scoped to Accounting");
		t.ok(await page.$eval('button[aria-label="Send"]', (b) => !b.disabled), "Send is enabled with an empty goal");
		await page.click('div[aria-label="What do you want to learn?"]');
		await page.keyboard.press("Enter");
		const learnId = await opened();
		await replied(prober);
		await settled(learnId);
		await t.shot("4-accounting-learn");
		t.ok((await text(page)).includes(prober), "the scripted Prober answers the empty-goal Learn session");
		rec = record(learnId);
		t.ok(rec.topic === "accounting" && !("kind" in rec) && rec.title === "Accounting", `chats/${learnId}.json: topic "accounting", a Learn session titled Accounting (${rec.topic}, ${rec.kind ?? "teach"}, ${rec.title})`);

		await ctx.goHome();
		await page.click('[data-testid="mixed-review-practice"]');
		const freeId = await opened();
		await replied(freeForAll);
		await settled(freeId);
		rec = record(freeId);
		t.ok(!("topic" in rec) && rec.kind === "practice" && rec.title === "Mixed review", `chats/${freeId}.json: no topic, kind practice, title Mixed review (${rec.topic}, ${rec.kind}, ${rec.title})`);
		t.ok(!(await text(page)).includes("Scripted model error"), "the script did not run out (no unplanned model call)");
		g = await groups();
		await t.shot("5-sidebar-groups");
		t.ok(g.map((x) => x.heading).join() === "Accounting,Other sessions", `sidebar headings: Accounting, then Other sessions (${g.map((x) => x.heading).join(", ")})`);
		t.ok(g[0]?.rows.join() === "Accounting,Accounting", `sidebar: both Accounting sessions are under Accounting (${g[0]?.rows.join(", ")})`);
		t.ok(g[1]?.rows.length === before.length + 1 && g[1].rows.includes("Mixed review"), `sidebar: Mixed review joins the seeded sessions under Other sessions (${g[1]?.rows.join(" | ")})`);
		const after = await chatsOf(base);
		t.ok(after.length === before.length + 3 && after.filter((c) => c.topic === "accounting").map((c) => c.id).sort().join() === [practiceId, learnId].sort().join(), "GET /api/chats: three new sessions, the two Accounting ones carry topic accounting");

		await domClick(page, '[data-testid="kind-filter-practice"]');
		await W(500);
		g = await groups();
		await t.shot("6-practice-filter");
		t.ok(g[0]?.heading === "Accounting" && g[0].rows.length === 1, `Practice filter: one Accounting row (${JSON.stringify(g[0])})`);
		await domClick(page, '[data-testid="kind-filter-all"]');
	},

	async "dictation-key-terms"(ctx, t) {
		const { base, dataDir } = ctx;
		const scriptFile = path.join(dataDir, "..", "script.json");
		t.ok(fs.existsSync(scriptFile), "instance was launched with --script");
		if (!fs.existsSync(scriptFile)) return;
		const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps;
		const topicReply = steps[0]?.content.find((b) => b.type === "text")?.text;
		const leftOpen = steps[1]?.content[0]?.name === "write_recap";
		const freeReply = steps[2]?.content.find((b) => b.type === "text")?.text;
		t.ok(steps.length === 3 && topicReply && leftOpen && freeReply, "script has the dictation-key-terms shape (Topic Practice reply, left-open Recap, Mixed review reply)");
		if (!(topicReply && leftOpen && freeReply)) return;
		const lists = JSON.parse(fs.readFileSync(path.join(root, "content", "dictation-key-terms.json"), "utf8"));
		const record = (id) => JSON.parse(fs.readFileSync(path.join(dataDir, "chats", `${id}.json`), "utf8"));

		const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: [
			"--autoplay-policy=no-user-gesture-required", "--host-resolver-rules=MAP api.deepgram.com ~NOTFOUND",
		] });
		try {
			const page = await browser.newPage();
			ctx.page = page;
			await page.setViewport({ width: 1400, height: 900 });
			// Headless Chrome on macOS never settles getUserMedia, even with
			// --use-fake-device-for-media-stream and --use-fake-ui-for-media-stream.
			await page.evaluateOnNewDocument(() => {
				navigator.mediaDevices.getUserMedia = async () => {
					const audio = new AudioContext({ sampleRate: 16000 });
					const tone = audio.createOscillator();
					const out = audio.createMediaStreamDestination();
					tone.connect(out);
					tone.start();
					return out.stream;
				};
			});
			page.on("pageerror", (e) => ctx.consoleErrors.push(String(e)));
			page.on("response", (r) => r.status() >= 400 && ctx.badResponses.push(`${r.status()} ${new URL(r.url()).pathname}`));
			const cdp = await page.createCDPSession();
			const sockets = [];
			cdp.on("Network.webSocketCreated", ({ url }) => { if (new URL(url).host === "api.deepgram.com") sockets.push(url); });
			await cdp.send("Network.enable");
			cdp.on("Fetch.requestPaused", ({ requestId }) => cdp.send("Fetch.fulfillRequest", {
				requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "application/json" }],
				body: Buffer.from(JSON.stringify({ token: "verify-acumen-stub" })).toString("base64"),
			}));
			await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/stt/token*" }] });

			const settled = async (id) => {
				for (let i = 0; i < 60 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(500);
				await W(1200);
			};
			const opened = async () => {
				await page.waitForFunction(() => location.pathname.startsWith("/chat/chat_"), { timeout: 90000 });
				return new URL(page.url()).pathname.split("/").pop();
			};
			const replied = (s) => page.waitForFunction((s) => document.body.innerText.includes(s) || document.body.innerText.includes("Scripted model error"), { timeout: 90000 }, s);
			const home = async () => {
				await page.goto(base + "/", { waitUntil: "networkidle2", timeout: 90000 });
				await page.waitForSelector('[data-testid="topic-cards"]', { timeout: 60000 });
				await W(800);
			};
			const dictate = async (shot) => {
				sockets.length = 0;
				await page.waitForSelector('[data-testid="dictation-toggle"]', { timeout: 30000 });
				await page.click('[data-testid="dictation-toggle"]');
				await page.waitForFunction(() => document.querySelector('[data-testid="dictation-toggle"]')?.getAttribute("aria-label")?.startsWith("Dictation failed"), { timeout: 30000 }).catch(() => {});
				await t.shot(shot);
				const error = await page.$eval('[data-testid="dictation-toggle"]', (b) => b.getAttribute("aria-label")).catch(() => null);
				return { urls: sockets.map((u) => new URL(u)), error };
			};
			const carries = (label, { urls, error }, expected, name) => {
				t.ok(urls.length === 2, `${label}: dictation opened the Deepgram socket, then its one reconnect (${urls.length} socket(s); button now "${error}")`);
				t.ok(urls.length > 0 && urls.every((u) => JSON.stringify(u.searchParams.getAll("keyterm")) === JSON.stringify(expected)),
					`${label}: every socket URL carries ${name}'s ${expected.length} key terms in order (${urls[0]?.searchParams.getAll("keyterm").join(", ")})`);
				t.ok(urls[0]?.searchParams.get("model") === "nova-3" && urls[0]?.searchParams.get("language") === "en", `${label}: model nova-3 and language en survive (${urls[0]?.search.slice(0, 120)}...)`);
			};

			await page.goto(base + "/chat/new?topic=lbo", { waitUntil: "networkidle2", timeout: 90000 });
			await page.waitForSelector('div[aria-label="What do you want to learn?"]', { timeout: 60000 });
			await W(800);
			await t.shot("1-learn-lbo-goal-box");
			carries("Learn LBO goal box", await dictate("2-learn-lbo-dictated"), lists.topics.lbo, "LBO");

			await home();
			await page.click('[data-testid="topic-practice-dcf"]');
			const dcfId = await opened();
			await replied(topicReply);
			await settled(dcfId);
			await t.shot("3-dcf-practice");
			const dcf = record(dcfId);
			t.ok(dcf.topic === "dcf" && dcf.kind === "practice", `chats/${dcfId}.json: topic "dcf", kind practice (${dcf.topic}, ${dcf.kind})`);
			carries("DCF Practice session", await dictate("4-dcf-dictated"), lists.topics.dcf, "DCF");

			await home();
			const recordFile = path.join(dataDir, "core-plugin-data", "ib", "practice-record.json");
			const leftOpenRecap = () => fs.existsSync(recordFile) && JSON.parse(fs.readFileSync(recordFile, "utf8")).recaps.find((r) => r.session === dcfId);
			for (let i = 0; i < 40 && !leftOpenRecap(); i++) await W(250);
			t.ok(leftOpenRecap()?.leftOpenThrough, "opening Home writes the left-open DCF session's Recap from the script, before Mixed review starts");
			await page.click('[data-testid="mixed-review-practice"]');
			const freeId = await opened();
			await replied(freeReply);
			await settled(freeId);
			await t.shot("5-mixed-review");
			t.ok(!("topic" in record(freeId)), `chats/${freeId}.json: Mixed review has no topic`);
			carries("Mixed review session", await dictate("6-mixed-review-dictated"), lists.combined, "the combined list");
			t.ok(!(await text(page)).includes("Scripted model error"), "the script did not run out (no unplanned model call)");
		} catch (e) {
			await t.shot("zz-failure").catch(() => {});
			throw e;
		} finally {
			await browser.close();
		}
	},

	async "off-topic-switch"(ctx, t) {
		const { page, base, dataDir } = ctx;
		const scriptFile = path.join(dataDir, "..", "script.json");
		const steps = fs.existsSync(scriptFile) ? JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps : [];
		const call = steps[0]?.content.find((b) => b.type === "toolCall" && b.name === "offer_topic_switch")?.arguments;
		const [offerText, stayText, lboText] = [0, 1, 2].map((i) => steps[i]?.content.find((b) => b.type === "text")?.text);
		const shaped = steps.length === 3 && call?.topic === "lbo" && offerText && stayText && lboText;
		t.ok(shaped, "instance runs the off-topic-switch script (offer_topic_switch to lbo, the Accounting side, the LBO reply)");
		if (!shaped) return;
		const goal = "teach me LBO returns";
		const record = (id) => JSON.parse(fs.readFileSync(path.join(dataDir, "chats", `${id}.json`), "utf8"));
		const settled = async (id) => {
			for (let i = 0; i < 60 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(500);
			await W(1200);
		};
		const opened = async (not) => {
			await page.waitForFunction((not) => location.pathname.startsWith("/chat/chat_") && !location.pathname.endsWith(`/${not}`), { timeout: 90000 }, not ?? "");
			return new URL(page.url()).pathname.split("/").pop();
		};
		const replied = (s) => page.waitForFunction((s) => document.body.innerText.includes(s) || document.body.innerText.includes("Scripted model error"), { timeout: 90000 }, s);
		const card = () => page.evaluate(() => {
			const el = document.querySelector('[data-testid="topic-switch"]');
			return el && { text: el.innerText, buttons: [...el.querySelectorAll("button")].map((b) => b.textContent.trim()) };
		});
		const composer = 'div[aria-label="What do you want to learn?"]';
		const groups = () => page.evaluate(() => {
			const out = [];
			for (const el of document.querySelectorAll('[data-testid="session-group"], [data-testid^="session-row"]')) {
				if (el.dataset.testid === "session-group") out.push({ heading: el.textContent.trim(), rows: [] });
				else out.at(-1)?.rows.push(el.innerText.split("\n")[0]);
			}
			return out;
		});

		await ctx.goHome();
		const before = await chatsOf(base);
		await page.click('[data-testid="topic-learn-accounting"]');
		await page.waitForFunction(() => location.pathname === "/chat/new" && location.search === "?topic=accounting", { timeout: 60000 });
		await page.waitForSelector(composer, { timeout: 60000 });
		await W(800);
		await page.click(composer);
		await page.keyboard.type(goal);
		await page.keyboard.press("Enter");
		const accountingId = await opened();
		await replied(stayText);
		await settled(accountingId);
		await page.waitForSelector('[data-testid="topic-switch"]', { timeout: 30000 });
		await t.shot("1-accounting-offer");
		const body = await text(page);
		t.ok(!body.includes("Scripted model error"), "the script still has its steps (relaunch to replay it)");
		t.ok(body.includes(offerText) && body.includes(stayText), "the Prober's reply renders around the card, and its turn went on to the Accounting side");
		let c = await card();
		t.ok(c?.text.includes("This goal fits LBO.") && c.buttons.join() === "Switch to LBO,Stay in Accounting", `typing "${goal}" in Accounting offers Switch to LBO and Stay in Accounting (${JSON.stringify(c)})`);
		let rec = record(accountingId);
		const result = rec.messages.find((m) => m.role === "toolResult" && m.toolName === "offer_topic_switch");
		t.ok(rec.topic === "accounting" && result && !result.isError && result.details?.to?.id === "lbo" && result.details?.from?.id === "accounting" && result.details?.goal === goal,
			`chats/${accountingId}.json: topic accounting, and the saved offer carries Accounting to LBO with the goal (${JSON.stringify(result?.details)})`);

		await page.click('[data-testid="topic-switch-stay"] button');
		await page.waitForFunction(() => document.querySelector('[data-testid="topic-switch"]')?.innerText.includes("Staying in Accounting."), { timeout: 10000 });
		await W(3000);
		await t.shot("2-stay");
		c = await card();
		t.ok(c?.buttons.length === 0 && new URL(page.url()).pathname === `/chat/${accountingId}`, `Stay keeps the session and the card stays folded to "Staying in Accounting." through host re-renders (${JSON.stringify(c)})`);
		await page.reload({ waitUntil: "networkidle2" });
		await page.waitForSelector('[data-testid="topic-switch-go"] button', { timeout: 30000 });
		c = await card();
		t.ok(c?.buttons.join() === "Switch to LBO,Stay in Accounting", "after a reload the offer shows again, so the student can still switch");

		await page.click('[data-testid="topic-switch-go"] button');
		await page.waitForFunction(() => location.pathname === "/chat/new" && new URLSearchParams(location.search).get("topic") === "lbo", { timeout: 60000 });
		await page.waitForSelector(composer, { timeout: 60000 });
		await page.waitForFunction((sel, goal) => document.querySelector(sel)?.innerText.trim() === goal, { timeout: 15000 }, composer, goal).catch(() => {});
		await W(800);
		await t.shot("3-lbo-draft");
		const query = Object.fromEntries(new URL(page.url()).searchParams);
		t.ok(Object.keys(query).join() === "topic,draft" && !page.url().includes("LBO+returns") && !page.url().includes("LBO%20returns"), `Switch opens /chat/new?topic=lbo&draft=<id>, with no goal text in the URL (${JSON.stringify(query)})`);
		t.ok((await text(page)).includes("Learn LBO") && (await page.$eval(composer, (e) => e.innerText.trim())) === goal, "the draft is LBO's Learn with the goal box filled in");
		t.ok((await chatsOf(base)).length === before.length + 1, "Switch creates nothing until the student sends");
		await page.click(composer);
		await page.keyboard.press("End");
		await page.keyboard.press("Enter");
		const lboId = await opened(accountingId);
		await replied(lboText);
		await settled(lboId);
		await t.shot("4-lbo-session");
		t.ok((await text(page)).includes(lboText), "the new LBO session's Prober answers");
		rec = record(lboId);
		const first = rec.messages.find((m) => m.role === "user");
		t.ok(rec.topic === "lbo" && !("kind" in rec) && rec.title === goal && first?.content === goal,
			`chats/${lboId}.json: a Learn session tagged lbo, titled and opened with the same goal (${rec.topic}, ${rec.kind ?? "teach"}, ${rec.title})`);
		t.ok(record(accountingId).topic === "accounting", "the Accounting session keeps its Topic");
		const g = await groups();
		await t.shot("5-sidebar");
		const of = (h) => g.find((x) => x.heading === h)?.rows ?? [];
		t.ok(of("Accounting").join() === goal && of("LBO").join() === goal && g.findIndex((x) => x.heading === "Accounting") < g.findIndex((x) => x.heading === "LBO"),
			`sidebar: one session under Accounting and one under LBO, in Topic order (${g.map((x) => `${x.heading}: ${x.rows.join(" | ")}`).join("; ")})`);
		t.ok(!(await text(page)).includes("Scripted model error"), "the script did not run out (no unplanned model call)");
	},

	async "learn-these"(ctx, t) {
		const { page, base, dataDir } = ctx;
		const scriptFile = path.join(dataDir, "..", "script.json");
		const sources = JSON.parse(fs.readFileSync(path.join(dataDir, "graph", "sources.json"), "utf8"));
		const steps = fs.existsSync(scriptFile) ? JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps : [];
		const said = (i) => steps[i]?.content.find((b) => b.type === "text")?.text;
		const recapAt = (i) => steps[i]?.content.find((b) => b.type === "toolCall" && b.name === "write_recap")?.arguments;
		const shaped = steps.length === 9 && sources[CURRICULUM_SOURCE] && recapAt(1) && recapAt(6) && steps[3]?.content.some((b) => b.name === "list_sessions");
		t.ok(shaped, "instance runs learn-these.json on --seed curriculum (two Practice Recaps, each followed by a Learn these session)");
		if (!shaped) return;
		const byId = Object.fromEntries([...UNTAUGHT, ...TAUGHT].map((p) => [p.id, p]));
		const record = (id) => JSON.parse(fs.readFileSync(path.join(dataDir, "chats", `${id}.json`), "utf8"));
		const settled = async (id) => {
			for (let i = 0; i < 60 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(500);
			await W(1200);
		};
		const opened = async (not = []) => {
			await page.waitForFunction((not) => location.pathname.startsWith("/chat/chat_") && !not.some((id) => location.pathname.endsWith(`/${id}`)), { timeout: 90000 }, not);
			return new URL(page.url()).pathname.split("/").pop();
		};
		const shows = (s) => page.waitForFunction((s) => document.body.innerText.includes(s) || document.body.innerText.includes("Scripted model error"), { timeout: 90000 }, s);
		const scriptHeld = async () => t.ok(!(await text(page)).includes("Scripted model error"), "the script did not run out (no unplanned model call)");
		const composer = 'div[aria-label="What do you want to learn?"]';
		const learnNext = () => page.evaluate(() => {
			const block = document.querySelector('[data-testid="recap-learn-next"]');
			if (!block) return null;
			const groups = [...block.querySelectorAll(".ib-recap-topic")];
			const read = (el) => ({
				heading: el.querySelector("h5")?.textContent ?? null,
				ideas: [...el.querySelectorAll(":scope > ul > li")].map((li) => li.textContent),
				button: el.querySelector(":scope > [data-testid^='learn-these-']")?.dataset.testid ?? null,
			});
			return groups.length ? groups.map(read) : [read(block)];
		});
		const draftState = () => page.evaluate((sel) => ({
			title: document.body.innerText.match(/Learn [A-Z][^\n]*/)?.[0] ?? null,
			goal: document.querySelector(sel)?.innerText.trim() ?? null,
			chip: document.querySelector('[data-testid="practice-props-chip"]')?.textContent.trim() ?? null,
		}), composer);
		const endPractice = async (id, closing) => {
			await page.click('[data-testid="end-session"]');
			await page.waitForSelector('[data-testid="recap"]', { timeout: 60000 });
			await shows(closing);
			await settled(id);
			await page.evaluate(() => document.querySelector('[data-testid="recap"]')?.scrollIntoView({ block: "center" }));
		};
		const learnSession = (id, attached, goal) => {
			const rec = record(id);
			const [marker, first] = rec.messages;
			const lines = attached.map((p) => `- [${p.id}] ${p.name}: ${p.statement}`);
			return {
				rec,
				ok: !("kind" in rec) && marker?.role === "custom" && marker.customType === "graph-context" &&
					JSON.stringify(marker.details.propositions.map((p) => p.id)) === JSON.stringify(attached.map((p) => p.id)) &&
					marker.content.startsWith("[Session context] — attached when starting this session: the learner wants to learn these propositions") &&
					lines.every((l) => marker.content.includes(l)) && first?.role === "user" && first.content === goal,
				summary: `kind ${rec.kind ?? "none"}, topic ${rec.topic}, title ${JSON.stringify(rec.title)}, message[0] ${marker?.customType} ${JSON.stringify(marker?.details?.propositions?.map((p) => p.id))}, message[1] ${JSON.stringify(first?.content)}`,
			};
		};

		await ctx.goHome();
		await page.click('[data-testid="topic-practice-accounting"]');
		const practiceId = await opened();
		await shows(said(0));
		await settled(practiceId);
		await endPractice(practiceId, said(2));
		await t.shot("1-accounting-recap");
		await scriptHeld();
		const accountingNext = [byId.n_c0000000a001.name, byId.n_c0000000b001.name, "Sign of the change in cash"];
		let groups = await learnNext();
		t.ok(JSON.stringify(groups) === JSON.stringify([{ heading: null, ideas: accountingNext, button: "learn-these-accounting" }]),
			`an Accounting Recap lists Learn next with one Learn these under it and no Topic heading (${JSON.stringify(groups)})`);
		t.ok((await text(page, '[data-testid="learn-these-accounting"]')).trim() === "Learn these", "the button reads Learn these");
		const before = (await chatsOf(base)).length;
		await page.click('[data-testid="learn-these-accounting"] button');
		await page.waitForFunction(() => location.pathname === "/chat/new", { timeout: 60000 });
		await page.waitForSelector(composer, { timeout: 60000 });
		await page.waitForFunction((sel) => document.querySelector(sel)?.innerText.trim().length > 0, { timeout: 15000 }, composer).catch(() => {});
		await W(800);
		await t.shot("2-accounting-draft");
		const query = new URL(page.url()).searchParams;
		const draftUrl = page.url();
		t.ok(query.get("topic") === "accounting" && query.getAll("attach").join() === "n_c0000000a001,n_c0000000b001" && query.has("draft") && !page.url().includes("Sign"),
			`Learn these opens /chat/new?topic=accounting with the two propositions attached and the label's goal in session storage, not the URL (${new URL(page.url()).search})`);
		let draft = await draftState();
		t.ok(draft.title === "Learn Accounting" && draft.goal === "Sign of the change in cash" && draft.chip === "2 nodes selected" && (await text(page)).includes("Type a goal, or press Enter to start with the 2 attached ideas."),
			`the draft is Accounting's Learn with the written label in the goal box and the 2 propositions attached (${JSON.stringify(draft)})`);
		t.ok((await chatsOf(base)).length === before, "Learn these creates nothing until the student sends");
		await page.click('[data-testid="new-session"]');
		await page.waitForFunction(() => location.pathname === "/chat/new" && location.search === "", { timeout: 30000 });
		await W(1200);
		draft = await draftState();
		t.ok(draft.chip === null && draft.goal === "", `+ New session from that draft starts empty, with no attachment or goal (${JSON.stringify(draft)})`);
		await page.goBack({ waitUntil: "networkidle2" });
		await page.waitForFunction((url) => location.href === url, { timeout: 30000 }, draftUrl);
		await page.waitForFunction(() => document.querySelector('[data-testid="practice-props-chip"]')?.textContent.trim() === "2 nodes selected", { timeout: 15000 }).catch(() => {});
		await W(800);
		draft = await draftState();
		t.ok(draft.chip === "2 nodes selected" && draft.goal === "Sign of the change in cash", `Back restores the Learn these draft (${JSON.stringify(draft)})`);
		await page.click(composer);
		await page.keyboard.press("End");
		await page.keyboard.press("Enter");
		const learnId = await opened([practiceId]);
		await shows(said(4));
		await settled(learnId);
		await scriptHeld();
		const learn = learnSession(learnId, [byId.n_c0000000a001, byId.n_c0000000b001], "Sign of the change in cash");
		t.ok(learn.ok && learn.rec.topic === "accounting" && learn.rec.title === "Sign of the change in cash",
			`chats/${learnId}.json: a Learn session in Accounting whose message[0] attaches both propositions for the Prober, then the goal (${learn.summary})`);
		const reads = learn.rec.messages.filter((m) => m.role === "toolResult" && ["list_sessions", "list_propositions"].includes(m.toolName) && !m.isError).map((m) => m.content.map((c) => c.text ?? "").join(""));
		t.ok(reads.length === 2 && reads[1].includes(byId.n_c0000000b001.name) && !reads.some((r) => r.includes(byId.n_c0000000a001.name)),
			"the Prober's first turn reads the map: the attached taught proposition is listed, the attached untaught one is not (graph reads stay taught-only)");
		await page.click('[data-testid="graph-context-toggle"]');
		await page.waitForSelector('[data-testid="graph-context-body"]', { timeout: 10000 });
		await page.evaluate(() => document.querySelector('[data-testid="graph-context-card"]')?.scrollIntoView({ block: "start" }));
		await W(600);
		await t.shot("3-accounting-learn-session");
		t.ok((await text(page, '[data-testid="graph-context-body"]')).includes(byId.n_c0000000a001.name) && (await text(page)).includes(said(4)), "the transcript shows the attached propositions in its Graph context card, and the Prober answers");

		await ctx.goHome();
		await page.click('[data-testid="mixed-review-practice"]');
		const freeId = await opened([practiceId, learnId]);
		await shows(said(5));
		await settled(freeId);
		await endPractice(freeId, said(7));
		await t.shot("4-mixed-review-recap");
		await scriptHeld();
		groups = await learnNext();
		const want = [
			{ heading: "Accounting", ideas: ["Accrual timing"], button: "learn-these-accounting" },
			{ heading: "Enterprise & equity value", ideas: [byId.n_c0000000a003.name], button: "learn-these-ev-equity" },
			{ heading: "DCF", ideas: [byId.n_c0000000a004.name], button: "learn-these-dcf" },
		];
		t.ok(JSON.stringify(groups) === JSON.stringify(want), `a Mixed review Recap groups Learn next by Topic in home order, with one Learn these each (${JSON.stringify(groups)})`);
		await page.click('[data-testid="learn-these-dcf"] button');
		await page.waitForFunction(() => location.pathname === "/chat/new" && new URLSearchParams(location.search).get("topic") === "dcf", { timeout: 60000 });
		await page.waitForSelector(composer, { timeout: 60000 });
		await page.waitForFunction(() => document.querySelector('[data-testid="practice-props-chip"]'), { timeout: 15000 }).catch(() => {});
		await W(800);
		await t.shot("5-dcf-draft");
		const dcfQuery = new URL(page.url()).searchParams;
		draft = await draftState();
		t.ok(dcfQuery.getAll("attach").join() === "n_c0000000a004" && !dcfQuery.has("draft") && draft.title === "Learn DCF" && draft.goal === "" && draft.chip === "1 node selected",
			`DCF's Learn these opens DCF's Learn draft with WACC attached and an empty goal (${new URL(page.url()).search}, ${JSON.stringify(draft)})`);
		await page.click(composer);
		await page.keyboard.press("Enter");
		const dcfId = await opened([practiceId, learnId, freeId]);
		await shows(said(8));
		await settled(dcfId);
		await t.shot("6-dcf-learn-session");
		await scriptHeld();
		const dcf = learnSession(dcfId, [byId.n_c0000000a004], "DCF");
		t.ok(dcf.ok && dcf.rec.topic === "dcf" && dcf.rec.title === "DCF", `chats/${dcfId}.json: a Learn session in DCF with WACC attached ahead of the Topic goal (${dcf.summary})`);

		await page.goto(`${base}/chat/${freeId}`, { waitUntil: "networkidle2" });
		await page.waitForSelector('[data-testid="learn-these-accounting"] button', { timeout: 60000 });
		await page.click('[data-testid="learn-these-accounting"] button');
		await page.waitForFunction(() => location.pathname === "/chat/new" && new URLSearchParams(location.search).get("topic") === "accounting", { timeout: 60000 });
		await page.waitForFunction((sel) => document.querySelector(sel)?.innerText.trim() === "Accrual timing", { timeout: 15000 }, composer).catch(() => {});
		draft = await draftState();
		const labelOnly = new URL(page.url()).searchParams;
		t.ok(!labelOnly.has("attach") && labelOnly.has("draft") && draft.goal === "Accrual timing" && draft.chip === null, `a label-only Learn these fills the goal and attaches nothing (${new URL(page.url()).search}, ${JSON.stringify(draft)})`);
		await page.click('[data-testid="new-session"]');
		await page.waitForFunction(() => location.pathname === "/chat/new" && location.search === "", { timeout: 30000 });
		await W(1200);
		draft = await draftState();
		t.ok(draft.goal === "" && draft.chip === null, `+ New session from the label-only draft does not inherit its goal (${JSON.stringify(draft)})`);
		await page.click('[data-testid="new-session-practice"]');
		await page.waitForFunction(() => location.search === "?mode=practice", { timeout: 30000 });
		await page.waitForSelector('[data-testid="practice-props-chip"]', { timeout: 30000 });
		await page.click('[data-testid="practice-props-chip"]');
		await page.waitForSelector('[data-testid^="cluster-checkbox-"]:not(:disabled)', { timeout: 30000 });
		await page.click('[data-testid^="cluster-checkbox-"]:not(:disabled)');
		await page.click('[data-testid="chain-table-close"]');
		await page.waitForFunction(() => /nodes? selected/.test(document.querySelector('[data-testid="practice-props-chip"]')?.textContent ?? ""), { timeout: 15000 });
		const picked = (await draftState()).chip;
		await t.shot("7-practice-picks");
		await page.click('[data-testid="new-session"]');
		await page.waitForFunction(() => location.pathname === "/chat/new" && location.search === "", { timeout: 30000 });
		await W(1200);
		await t.shot("8-teaching-after-picks");
		draft = await draftState();
		t.ok(/nodes? selected/.test(picked ?? "") && draft.chip === null, `nodes picked in a Practice draft do not follow + New session into Learn (${picked} -> ${draft.chip})`);
		t.ok((await chatsOf(base)).length === before + 3, "the draft checks created no session");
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

	async "chat-cold-load"(ctx, t) {
		const { page, base, dataDir } = ctx;
		const logFile = path.join(dataDir, "..", "server.log");
		const chats = await chatsOf(base);
		t.ok(chats.some((c) => c.kind === "practice") && chats.some((c) => c.kind !== "practice"), `the seed has a Practice and a Learn session (${chats.length} sessions)`);
		for (const [i, chat] of chats.entries()) {
			const from = fs.statSync(logFile).size;
			const res = await page.goto(`${base}/chat/${chat.id}`, { waitUntil: "networkidle2", timeout: 90000 });
			await page.waitForSelector('[data-testid="problem-card"], [data-testid="user-message"]', { timeout: 30000 });
			await t.shot(`${i + 1}-${chat.kind ?? "teach"}-session`);
			t.ok(res.status() === 200, `GET /chat/${chat.id} (${chat.kind ?? "teach"}) answered ${res.status()}`);
			const errors = fs.readFileSync(logFile).subarray(from).toString("utf8").split("\n").filter((l) => l.includes("⨯") || / 500 in /.test(l));
			t.ok(errors.length === 0, `the server log shows no render error for it${errors.length ? ` (${errors.join(" | ")})` : ""}`);
		}
		t.ok(ctx.consoleErrors.length === 0, `no page errors (${ctx.consoleErrors.join(" | ")})`);
	},

	async graph(ctx, t) {
		const { page, base } = ctx;
		await ctx.goHome();
		await W(2500);
		await t.shot("1-home-no-canvas");
		t.ok(await page.evaluate(() => !document.querySelector("main canvas") && !document.querySelector('[data-testid="knowledge-summary"]')), "Home draws no proposition canvas and no proposition count; the knowledge graph has its own page");
		// Security cleanup: notes import is gone (no button, no route).
		t.ok(!(await ids(page)).includes("import-notes"), "no Extract files (notes import) control");
		// JSON, not multipart: Next treats a multipart POST to a missing route as a Server Action (409).
		const importRoute = await fetch(base + "/api/graph/import", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
		t.ok(importRoute.status === 404, `POST /api/graph/import is gone (${importRoute.status})`);
		const g = await api(base, "/api/graph");
		const nodeCount = (g.nodes ?? []).length;
		t.ok(nodeCount > 100, `graph API returns the seeded nodes (${nodeCount})`);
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
		await t.shot("4-back-home");
		t.ok(true, "Mod+G from a session returns Home at /");
	},

	async "practice-cards"(ctx, t) {
		const { page, base, dataDir } = ctx;
		const instance = path.join(dataDir, "..");
		const scriptFile = path.join(instance, "script.json");
		const seeded = fs.existsSync(scriptFile) && fs.existsSync(path.join(instance, "content", "bank", "accounting.jsonl"));
		t.ok(seeded, "instance was launched with --seed cards --script practice-cards.json");
		if (!seeded) return;
		const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps;
		const [claim, wrong, partly, right] = [0, 1, 2, 3].map((i) => steps[i]?.content.find((b) => b.type === "toolCall" && b.name === "grade_card")?.arguments);
		t.ok(steps.length === 4 && claim?.verdict === "right" && claim.numeric?.[0]?.quote && wrong?.hints?.length === 3 && partly?.misconception && right?.verdict === "right", "script has the practice-cards shape");
		if (!(claim && wrong && partly && right)) return;
		const [first, second, third] = PRACTICE_CARDS;
		const recordFile = path.join(dataDir, "core-plugin-data", "ib", "practice-record.jsonl");
		const rows = () => {
			const byId = new Map();
			if (fs.existsSync(recordFile)) for (const line of fs.readFileSync(recordFile, "utf8").split("\n").filter(Boolean)) { const row = JSON.parse(line).answer; if (row) byId.set(row.id, row); }
			return [...byId.values()];
		};
		const brief = (row) => `${row.card} ${row.result} hints ${row.hints}${row.missClass ? ` ${row.missClass}` : ""}`;
		const chatOf = (id) => JSON.parse(fs.readFileSync(path.join(dataDir, "chats", `${id}.json`), "utf8"));
		const modelCalls = (id) => chatOf(id).messages.filter((m) => m.role === "assistant" && m.provider !== "synthetic").length;
		const card = () => page.evaluate(() => {
			const el = document.querySelector('[data-testid="practice-card"]');
			const all = (sel) => [...(el?.querySelectorAll(sel) ?? [])].map((e) => e.innerText.trim());
			return el && { phase: el.dataset.phase, id: el.dataset.card, tags: all('[data-testid="card-tag"]'), question: all('[data-testid="card-question"]')[0] ?? "",
				hints: all('[data-testid="card-hint"]'), line: all('[data-testid="card-flip-line"]')[0] ?? null, model: all('[data-testid="card-model-answer"]')[0] ?? null,
				misconception: all('[data-testid="card-misconception"]')[0] ?? null, progress: all('[data-testid="card-progress"]')[0] ?? "" };
		});
		const phase = (want) => page.waitForFunction((w) => document.querySelector('[data-testid="practice-card"]')?.dataset.phase === w, { timeout: 60000 }, want);
		const settled = async (id) => { for (let i = 0; i < 60 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(300); await W(400); };
		const answer = async (words) => {
			if (await page.$('[data-testid="card-type"]')) await page.click('[data-testid="card-type"]');
			await page.waitForSelector('[data-testid="card-answer"]');
			await page.click('[data-testid="card-answer"]');
			await page.keyboard.type(words);
			await page.click('[data-testid="card-submit"]');
		};
		const timedMove = async (button) => {
			await page.evaluate((testid) => {
				const prev = document.querySelector('[data-testid="practice-card"]')?.dataset.card;
				const timing = (window.__cardMove = { clicked: 0, shown: 0, appeared: 0, controls: [] });
				document.addEventListener("click", (e) => { if (e.target.closest(`[data-testid="${testid}"]`)) timing.clicked = performance.now(); }, { capture: true, once: true });
				const disabled = (id) => document.querySelector(`[data-testid="${id}"]`)?.disabled ?? null;
				new MutationObserver(() => {
					const el = document.querySelector('[data-testid="practice-card"]');
					if (!timing.appeared && el?.dataset.card && el.dataset.card !== prev) timing.appeared = performance.now();
					if (timing.appeared) timing.controls.push({ at: Math.round(performance.now() - timing.appeared), skip: disabled("card-skip"), done: disabled("done-for-now") });
				}).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled", "data-card"] });
				const watch = () => {
					const el = document.querySelector('[data-testid="practice-card"]');
					if (timing.clicked && el?.dataset.card && el.dataset.card !== prev) requestAnimationFrame(() => { timing.shown = performance.now(); });
					else requestAnimationFrame(watch);
				};
				requestAnimationFrame(watch);
			}, button);
			await page.click(`[data-testid="${button}"]`);
			await page.waitForFunction(() => window.__cardMove.shown > 0, { timeout: 15000 });
			await page.keyboard.press("Escape");
			await W(1500);
			const { clicked, shown, controls } = await page.evaluate(() => window.__cardMove);
			const dialog = !!(await page.$('[role="alertdialog"], [role="dialog"]'));
			const doneDisabled = controls.filter((c) => c.done).map((c) => c.at);
			const skipReady = controls.find((c) => c.skip === false)?.at;
			const skipRedisabled = controls.filter((c) => skipReady !== undefined && c.at >= skipReady && c.skip).map((c) => c.at);
			t.ok(!doneDisabled.length && skipReady !== undefined && !skipRedisabled.length && controls.at(-1)?.skip === false && !dialog,
				`${button === "card-skip" ? "Skip" : "Next"} lands on a card that is ready at once: Done for now never disabled${doneDisabled.length ? ` (disabled at ${doneDisabled.join(", ")} ms)` : ""}, Skip enabled ${skipReady ?? "never"} ms after the card appeared and never disabled again${skipRedisabled.length ? ` (disabled at ${skipRedisabled.join(", ")} ms)` : ""}, and Escape opens no dialog${dialog ? " (dialog open)" : ""}`);
			if (dialog) await page.keyboard.press("Escape");
			return Math.round(shown - clicked);
		};
		const focused = () => page.evaluate(() => document.activeElement?.dataset?.testid ?? document.activeElement?.tagName);
		const occurrenceOf = (messages) => {
			const pose = messages.findLast((m) => m.role === "toolResult" && m.details?.card);
			const at = messages.findLastIndex((m) => m.role === "assistant" && m.content.some((b) => b.type === "toolCall" && b.id === pose.toolCallId));
			const contentIndex = messages[at].content.findIndex((b) => b.id === pose.toolCallId);
			return { problemId: pose.details.pluginProblem.problemId, occurrence: { messageId: messages[at].id, contentIndex, toolCallId: pose.toolCallId, toolName: messages[at].content[contentIndex].name } };
		};

		await ctx.goHome();
		await page.click('[data-testid="topic-practice-accounting"]');
		await page.waitForFunction(() => location.pathname.startsWith("/chat/"), { timeout: 90000 });
		const chatId = new URL(page.url()).pathname.split("/").pop();
		await page.waitForSelector('[data-testid="practice-card"][data-phase="front"]', { timeout: 60000 });
		await W(600);
		await t.shot("1-card-front");
		let c = await card();
		t.ok(c.question.includes(first.question) && JSON.stringify(c.tags) === '["Easy","From the bank · Accounting"]', `Accounting then Practice shows an Easy card tagged "From the bank · Accounting" (${JSON.stringify(c.tags)}: ${c.question.slice(0, 60)})`);
		t.ok(/0 \/ 3 cards/.test(c.progress), `the progress bar reads 0 / 3 cards (${c.progress})`);
		const ids = await page.evaluate(() => [...document.querySelectorAll("[data-testid]")].map((e) => e.dataset.testid));
		t.ok(["card-type", "card-speak", "card-skip", "done-for-now"].every((id) => ids.includes(id)) && !ids.includes("problem-card") && !ids.includes("composer"), "the front offers Type, Speak and Skip, with Done for now in the header and no transcript or composer");
		const front = await text(page);
		t.ok(!front.includes("Synthetic model answer") && !front.includes("7.50"), "the front shows no model answer");
		const posed = chatOf(chatId);
		t.ok(posed.messages[0]?.customType === "practice-cards" && posed.messages.some((m) => m.role === "toolResult" && m.details?.card) && modelCalls(chatId) === 0, "code posed the card: the session marker and the pose, with no model call");
		const frontCard = c.id;
		await page.keyboard.press("Escape");
		await W(700);
		c = await card();
		t.ok(c.id === frontCard && c.phase === "front" && !(await page.$('[role="alertdialog"], [role="dialog"]')) && !chatOf(chatId).messages.some((m) => m.customType === "problem-dismissed"), "Escape on a card discards nothing: no dialog, the same card, no dismissal in the record");

		await answer("net income falls by $10");
		await phase("retry");
		await settled(chatId);
		c = await card();
		t.ok(c.line === wrong.line && c.hints.length === 1 && c.hints[0].includes(wrong.hints[0]), `a wrong answer flips to the line and the first hint (${c.line} | ${c.hints.join(" | ")})`);
		const refusedClaim = chatOf(chatId).messages.find((m) => m.role === "toolResult" && m.toolName === "grade_card" && m.isError)?.content?.[0]?.text ?? "";
		t.ok(refusedClaim.includes(`Change in net income ($): wrong. "${claim.numeric[0].quote}" reads as -10`) && !(await page.$('[data-testid="card-flip-right"]')),
			`code refuses the tutor's "right" on a wrong number, and the card shows the retry instead (${refusedClaim.split("\n")[1] ?? "no refusal"})`);
		await t.shot("2-flip-retry");
		t.ok(JSON.stringify(rows().map(brief)) === JSON.stringify(["acc-9101 missed hints 1 execution"]), `the first flip already wrote its row (${rows().map(brief).join("; ")})`);
		await page.click('[data-testid="card-another-hint"]');
		await page.click('[data-testid="card-another-hint"]');
		c = await card();
		t.ok(c.hints.length === 3 && c.hints[2].includes(wrong.hints[2]) && !(await page.$('[data-testid="card-another-hint"]')), "Another hint opens the second and third hints, then goes away");
		await t.shot("2b-three-hints");

		await answer("net income falls by $12");
		await phase("wrong-again");
		await settled(chatId);
		c = await card();
		t.ok(c.model?.includes(first.modelAnswer) && !(await page.$('[data-testid="card-model-answer"] .katex')) && c.misconception?.includes(partly.misconception) && c.line === partly.line, `a second wrong answer shows the model answer and the misconception (${c.model?.slice(0, 50)} | ${c.misconception})`);
		await t.shot("3-flip-wrong-again");
		const savedSolution = chatOf(chatId).messages.find((m) => m.role === "toolResult" && m.details?.card)?.details?.pluginProblem?.input?.modelSolution;
		t.ok(savedSolution === first.modelAnswer, "the model answer shown is the one saved when the card was posed");
		t.ok(JSON.stringify(rows().map(brief)) === JSON.stringify(["acc-9101 missed hints 3 structural"]), `the retry's grade replaced the row, with the three hints opened (${rows().map(brief).join("; ")})`);

		// next dev builds a route's POST handler on its first call, which the launcher's OPTIONS warm-up does not
		// always reach. One refused move loads it outside the timing, so the timing measures the card path.
		const refusedMove = await page.evaluate(async (id) => (await fetch(`/api/chats/${id}/card`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, chatId);
		t.ok(refusedMove === 400, `a move that is neither next nor skip is refused (${refusedMove})`);
		const missedCard = c.id;
		const nextMs = await timedMove("card-next");
		await W(300);
		c = await card();
		t.ok(c.question.includes(second.question) && c.phase === "front", `Next shows a card on another Idea (${c.question.slice(0, 60)})`);
		const stale = await page.evaluate(async ({ id, problemId }) => (await fetch(`/api/chats/${id}/card`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ move: "skip", problemId }) })).status, { id: chatId, problemId: missedCard });
		t.ok(stale === 409 && rows().length === 1, `a Skip sent for the card already left (a second tab, a retry) is refused and writes nothing (${stale})`);
		t.ok(nextMs <= 300, `Next to the next card on screen: ${nextMs} ms (bound 300 ms)`);
		t.ok(modelCalls(chatId) === 3, `Next made no model call (${modelCalls(chatId)} model calls: the refused claim and both grades)`);
		await t.shot("4-next-card");

		await page.evaluate(() => document.activeElement?.blur());
		await page.keyboard.press("Tab");
		const tabbed = await focused();
		await page.keyboard.press("Enter");
		await page.waitForSelector('[data-testid="card-answer"]', { timeout: 5000 }).catch(() => {});
		const typing = await focused();
		t.ok(tabbed === "card-type" && typing === "card-answer", `keyboard only: Tab reaches Type, and Enter opens the answer box with focus in it (${tabbed}, then ${typing})`);
		await page.keyboard.type("buying inventory uses cash before the sale");
		await page.keyboard.press("Enter");
		await phase("right");
		await settled(chatId);
		c = await card();
		t.ok(c.line === right.line && !!(await page.$('[data-testid="card-flip-right"] svg')), `a right answer, typed and sent by keyboard, shows the check and the line (${c.line})`);
		await t.shot("5-flip-right");
		const callsBefore = modelCalls(chatId);
		const late = await page.evaluate(async ({ id, target }) => {
			const res = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chatId: id, input: { type: "plugin-problem-submission", ...target, submission: { answer: "a second answer from a stale tab", hints: 0 }, thinking: "" } }) });
			return { status: res.status, error: (await res.json().catch(() => ({}))).error };
		}, { id: chatId, target: occurrenceOf(chatOf(chatId).messages) });
		await W(500);
		c = await card();
		t.ok(late.status === 400 && /already graded/.test(late.error ?? "") && modelCalls(chatId) === callsBefore && c.phase === "right", `an answer sent to a finished card is refused with a reason and costs no model call (${late.status}: ${late.error})`);

		const secondNextMs = await timedMove("card-next");
		await W(300);
		c = await card();
		t.ok(c.question.includes(third.question) && JSON.stringify(c.tags) === '["Medium","From the bank · Accounting"]', `the next card is the harder one (${JSON.stringify(c.tags)})`);
		const skipMs = await timedMove("card-skip");
		await W(300);
		c = await card();
		t.ok(c.phase === "front" && !c.question.includes(third.question), `Skip shows another card (${c.question.slice(0, 60)})`);
		await t.shot("6-after-skip");
		t.ok(secondNextMs <= 300 && skipMs <= 300, `Next and Skip to the next card on screen: ${secondNextMs} ms and ${skipMs} ms (bound 300 ms)`);
		const written = rows();
		t.ok(JSON.stringify(written.map(brief)) === JSON.stringify(["acc-9101 missed hints 3 structural", "acc-9102 right hints 0", "acc-9103 skipped hints 0"]), `the record holds one row per answered or skipped card: ${JSON.stringify(written)}`);

		const onCard = c.id;
		await ctx.goHome();
		await page.click('[data-testid="topic-practice-accounting"]');
		await page.waitForFunction(() => location.pathname.startsWith("/chat/"), { timeout: 90000 });
		await page.waitForSelector('[data-testid="practice-card"][data-phase="front"]', { timeout: 60000 });
		await W(800);
		const reopened = new URL(page.url()).pathname.split("/").pop();
		c = await card();
		const row = await page.evaluate((id) => [...document.querySelectorAll('[data-testid="session-row"]')].map((r) => r.innerText.replace(/\s+/g, " ")).find((r) => r.includes("cards")) ?? null, chatId);
		await t.shot("6b-practice-again");
		t.ok(reopened === chatId && c.id === onCard && /2 \/ 3 cards/.test(c.progress), `Practice on Accounting again reopens the open session on the same card (${reopened === chatId ? "same session" : `new session ${reopened}`}, ${c.progress})`);
		t.ok(/^Accounting 2 \/ 3 cards · /.test(row ?? "") && !(await text(page)).includes("Problem waiting"), `the sidebar row shows the deck's progress, not "Problem waiting" (${row})`);
		const leftOpen = await roundSummaryOn(page);
		t.ok(JSON.stringify(leftOpen) === JSON.stringify(SUMMARY_AFTER_ONE_OF_EACH), `the Home open wrote the left-open session's round summary, which shows above its card (${JSON.stringify(leftOpen)})`);
		await page.evaluate(() => document.activeElement?.blur());
		const order = [];
		for (let i = 0; i < 6; i++) { await page.keyboard.press("Tab"); order.push(await focused()); }
		t.ok(JSON.stringify(order) === JSON.stringify(["card-type", "card-speak", "card-skip", "done-for-now", "round-summary-learn", "card-type"]), `Tab walks the card's front: Type, Speak, Skip, Done for now, the summary's Learn this, then back to Type (${order.join(", ")})`);
		for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
		const ending = await focused();
		await page.keyboard.press("Enter");
		await page.waitForSelector('[data-testid="session-ended"]', { timeout: 60000 });
		t.ok(ending === "done-for-now", `Enter on Done for now, reached by Tab, ends the session (${ending})`);
		await W(500);
		await t.shot("7-done-for-now");
		const endedAt = (await api(base, `/api/chats/${chatId}`)).endedAt;
		t.ok(endedAt && !(await page.$('[data-testid="done-for-now"]')) && !(await page.$('[data-testid="card-skip"]')), `Done for now ends the session in code (${endedAt})`);
		const shown = await roundSummaryOn(page);
		t.ok(JSON.stringify(shown) === JSON.stringify(SUMMARY_AFTER_ONE_OF_EACH) && !(await page.$('[data-testid="practice-card"]')), `Done for now shows the round summary in place of the card: one Subtopic improved, one to revisit with Learn this, and the skip shows nothing (${JSON.stringify(shown)})`);
		const again = await page.evaluate(async (id) => (await (await fetch(`/api/chats/${id}/end`, { method: "POST" })).json()).endedAt, chatId);
		t.ok(again === endedAt && rows().length === 3 && modelCalls(chatId) === 4, `a second Done for now changes nothing (${again}), and the session made exactly the script's four grading calls`);

		const typed = "Why does a rise in inventory use cash?";
		await page.goto(`${base}/chat/new?mode=practice`, { waitUntil: "networkidle2" });
		await page.waitForSelector('div[aria-label="Paste your own question"]', { timeout: 30000 });
		await page.click('div[aria-label="Paste your own question"]');
		await page.keyboard.type(typed);
		await page.keyboard.press("Enter");
		await page.waitForFunction(() => location.pathname.startsWith("/chat/") && location.pathname !== "/chat/new", { timeout: 60000 });
		const typedId = new URL(page.url()).pathname.split("/").pop();
		await page.waitForSelector('[data-testid="practice-card"][data-phase="front"]', { timeout: 60000 });
		await W(600);
		await t.shot("8-typed-practice-draft");
		c = await card();
		const typedSession = chatOf(typedId);
		t.ok(typedSession.topic === "accounting" && typedSession.messages[0]?.customType === "practice-cards" && c.question === typed && JSON.stringify(c.tags) === '["Easy","Your question"]' && modelCalls(typedId) === 0,
			`a question typed into the Practice draft opens on itself as a card tagged "Your question", in Accounting, with no model call (${c.tags.join(" | ")}: ${c.question})`);
		t.ok(!(await text(page)).includes("Scripted model error"), "the script did not run out (no unplanned model call)");
	},

	async "round-summary"(ctx, t) {
		const { page, base, dataDir, browser } = ctx;
		const instance = path.join(dataDir, "..");
		const scriptFile = path.join(instance, "script.json");
		const seeded = fs.existsSync(scriptFile) && fs.existsSync(path.join(instance, "content", "bank", "accounting.jsonl"));
		t.ok(seeded, "instance was launched with --seed cards --script round-summary.json");
		if (!seeded) return;
		const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps;
		const prober = steps[3]?.content.find((b) => b.type === "text")?.text;
		const grades = steps.filter((_, i) => i !== 3).map((step) => step.content.find((b) => b.type === "toolCall" && b.name === "grade_card")?.arguments);
		const shaped = steps.length === 6 && !!prober && grades[0]?.verdict === "wrong" && grades[1]?.verdict === "partly" && grades.slice(2).every((g) => g?.verdict === "right");
		t.ok(shaped, "script has the round-summary shape (wrong, partly, right, the Prober's reply to Learn this, then two right grades)");
		if (!shaped) return;
		const [taxShieldCard, inventoryCard, deferredCard] = PRACTICE_CARDS;
		const [taxes, cash, deferred] = CARD_SUBTOPICS.map((subtopic) => subtopic.id);
		const recordFile = path.join(dataDir, "core-plugin-data", "ib", "practice-record.jsonl");
		const bytes = () => (fs.existsSync(recordFile) ? fs.readFileSync(recordFile, "utf8") : "");
		const summariesOf = (id) => bytes().split("\n").filter(Boolean).map((line) => JSON.parse(line).summary).filter((summary) => summary?.session === id);
		const chatOf = (id) => JSON.parse(fs.readFileSync(path.join(dataDir, "chats", `${id}.json`), "utf8"));
		const modelCalls = (id) => chatOf(id).messages.filter((m) => m.role === "assistant" && m.provider !== "synthetic").length;
		const settled = async (id) => { for (let i = 0; i < 60 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(300); await W(400); };
		const phase = (want) => page.waitForFunction((w) => document.querySelector('[data-testid="practice-card"]')?.dataset.phase === w, { timeout: 60000 }, want);
		const cardOn = () => page.evaluate(() => { const el = document.querySelector('[data-testid="practice-card"]'); return el && { id: el.dataset.card, phase: el.dataset.phase, question: el.querySelector('[data-testid="card-question"]')?.innerText ?? "" }; });
		const answer = async (words) => {
			if (await page.$('[data-testid="card-type"]')) await page.click('[data-testid="card-type"]');
			await page.waitForSelector('[data-testid="card-answer"]');
			await page.click('[data-testid="card-answer"]');
			await page.keyboard.type(words);
			await page.click('[data-testid="card-submit"]');
		};
		const next = async () => {
			const before = (await cardOn())?.id;
			await page.click('[data-testid="card-next"]');
			await page.waitForFunction((b) => { const el = document.querySelector('[data-testid="practice-card"]'); return el?.dataset.card && el.dataset.card !== b && el.dataset.phase === "front"; }, { timeout: 60000 }, before);
		};
		const cardsRow = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="session-row"]')].map((r) => r.innerText.replace(/\s+/g, " ")).find((r) => / cards · /.test(r)) ?? null);
		const until = async (check, tries = 40) => { for (let i = 0; i < tries && !(await check()); i++) await W(250); return check(); };
		const homeByKeyboard = async () => {
			await chord(page, "g");
			await page.waitForFunction(() => location.pathname === "/", { timeout: 30000 });
			await page.waitForSelector('[data-testid="topic-cards"]', { timeout: 30000 });
			await W(1200);
		};
		const backFromSidebar = async (id) => {
			await page.evaluate(() => [...document.querySelectorAll('[data-testid="session-row"]')].find((r) => / cards · /.test(r.innerText))?.click());
			await page.waitForFunction((id) => location.pathname === `/chat/${id}`, { timeout: 30000 }, id);
			await page.waitForSelector('[data-testid="practice-card"]', { timeout: 30000 });
			await W(800);
		};
		const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

		await ctx.goHome();
		await page.click('[data-testid="topic-practice-accounting"]');
		await page.waitForFunction(() => location.pathname.startsWith("/chat/"), { timeout: 90000 });
		const first = new URL(page.url()).pathname.split("/").pop();
		await phase("front");
		await page.evaluate(async (id) => { await fetch(`/api/chats/${id}/card`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }); await fetch("/api/chats/chat_warmup/end", { method: "POST" }); }, first);
		await answer("net income falls by $10");
		await phase("retry");
		await settled(first);
		await answer("net income falls by $12");
		await phase("wrong-again");
		await settled(first);
		t.ok((await cardOn()).question.includes(taxShieldCard.question), "the first card, on the taxes Subtopic, is missed twice");
		await next();
		const followed = await until(async () => /^Accounting 1 \/ 3 cards · /.test((await cardsRow()) ?? ""), 16);
		t.ok(followed, `the sidebar row follows Next with no turn (record-changed): ${await cardsRow()}`);
		await answer("buying inventory uses cash before the sale");
		await phase("right");
		await settled(first);
		t.ok((await cardOn()).question.includes(inventoryCard.question), "the second card, on the cash Subtopic, is right");
		t.ok(!(await page.$('[data-testid="round-summary"]')) && summariesOf(first).length === 0, "nothing is summarized while the learner stays in the session");
		await next();
		const leftOn = (await cardOn()).id;
		const half = "half-typed: book tax runs";
		await page.click('[data-testid="card-type"]');
		await page.waitForSelector('[data-testid="card-answer"]');
		await page.click('[data-testid="card-answer"]');
		await page.keyboard.type(half);
		await t.shot("1-half-typed-card");

		const calls = modelCalls(first);
		const second = await browser.newPage();
		await second.setViewport({ width: 1400, height: 900 });
		await second.goto(base + "/", { waitUntil: "networkidle2", timeout: 90000 });
		await until(() => summariesOf(first).length > 0);
		const [written] = summariesOf(first);
		t.ok(summariesOf(first).length === 1 && same(written?.improved, [cash]) && same(written?.revisit, [taxes]) && written?.day === localDay(0),
			`Home opened in a second window writes the round summary from the rows: cash improved, taxes to revisit (${JSON.stringify(written)})`);
		t.ok(modelCalls(first) === calls, "with no model call");
		await page.bringToFront();
		await W(3000);
		const kept = await page.$eval('[data-testid="card-answer"]', (el) => el.value).catch(() => null);
		t.ok(!chatOf(first).endedAt && (await cardOn()).id === leftOn && kept === half && !!(await page.$('[data-testid="done-for-now"]')) && !(await page.$('[data-testid="round-summary"]')),
			`the first window keeps its card, the half-typed answer (${JSON.stringify(kept)}) and Done for now, and nothing pops in: the session stays open`);
		await t.shot("2-first-window-after-home");
		const once = bytes();
		await second.reload({ waitUntil: "networkidle2", timeout: 90000 });
		await W(1200);
		t.ok(bytes() === once, "Home opened again with nothing more answered: the record is byte-identical");
		await second.close();

		await homeByKeyboard();
		await page.goBack({ waitUntil: "networkidle2", timeout: 90000 });
		await page.waitForSelector('[data-testid="round-summary"]', { timeout: 30000 });
		await W(600);
		const leftOpen = await roundSummaryOn(page);
		t.ok(same(leftOpen, SUMMARY_AFTER_ONE_OF_EACH), `browser Back to the session shows its summary above the card: one Subtopic improved, one to revisit with Learn this (${JSON.stringify(leftOpen)})`);
		t.ok((await cardOn()).id === leftOn && !chatOf(first).endedAt && !!(await page.$('[data-testid="done-for-now"]')), "on the same card, and the session is still open");
		const shown = await text(page);
		t.ok(!shown.includes(taxShieldCard.ideas[0]) && !/Synthetic tax shield|Synthetic inventory cash/.test(shown), "the summary names Subtopics, never an Idea");
		await t.shot("3-back-shows-summary");

		const noIdea = async () => { const shown = await text(page); return PRACTICE_CARDS.every((c) => !shown.includes(c.ideas[0])) && !/Synthetic tax shield|Synthetic inventory cash|Synthetic deferred tax/.test(shown); };
		await page.click('[data-testid="round-summary-learn"]');
		await page.waitForFunction(() => location.pathname === "/chat/new", { timeout: 30000 });
		await page.waitForSelector('div[aria-label="What do you want to learn?"]', { timeout: 90000 });
		await W(800);
		const draft = new URL(page.url());
		const draftText = await text(page);
		await t.shot("4-learn-this");
		t.ok(draft.searchParams.get("cardSession") === first && draft.searchParams.get("revisit") === SYNTHETIC_TAXES, `Learn this opens /chat/new?cardSession=<the Practice session>&revisit=<its Subtopic> (${draft.pathname}${draft.search})`);
		t.ok(draftText.includes("Learn Accounting") && draftText.includes(`press Enter to start on ${SYNTHETIC_TAXES}`) && (await noIdea()) && !(await page.$('[data-testid="practice-props-chip"]')),
			"the draft names the Subtopic, and shows no Idea name or ID and no Pick nodes chip");
		await page.click('div[aria-label="What do you want to learn?"]');
		await page.keyboard.press("Enter");
		await page.waitForFunction((p) => location.pathname.startsWith("/chat/chat_") && location.pathname !== `/chat/${p}`, { timeout: 90000 }, first);
		const learnId = new URL(page.url()).pathname.split("/").pop();
		await page.waitForFunction((r) => document.body.innerText.includes(r), { timeout: 90000 }, prober);
		await settled(learnId);
		const marker = chatOf(learnId).messages[0];
		t.ok(marker?.customType === "graph-context" && same(marker.details.propositions.map((p) => p.id), [taxShieldCard.ideas[0]]) && marker.details.card?.session === first && marker.details.card?.label === SYNTHETIC_TAXES,
			`the Learn session attaches the missed Idea for the Prober and names the Practice session to go back to (${marker?.details?.propositions?.map((p) => p.id).join(", ")})`);
		const contextCard = await text(page, '[data-testid="graph-context-card"]');
		t.ok(contextCard.includes(SYNTHETIC_TAXES) && (await noIdea()), `its context card names the Subtopic, and the page shows no Idea (${contextCard.replace(/\s+/g, " ")})`);
		await t.shot("4b-learn-session");
		await page.click('[data-testid="back-to-card"]');
		await page.waitForFunction((p) => location.pathname === `/chat/${p}`, { timeout: 90000 }, first);
		await page.waitForSelector('[data-testid="round-summary"]', { timeout: 30000 });
		await W(800);
		t.ok(same(await roundSummaryOn(page), SUMMARY_AFTER_ONE_OF_EACH) && (await cardOn())?.id === leftOn, "Back to your card returns to the session, which still shows its summary above the same card");
		await page.click('[data-testid="done-for-now"]');
		await page.waitForSelector('[data-testid="session-ended"]', { timeout: 15000 });
		await W(600);
		const ended = await roundSummaryOn(page);
		t.ok(same(ended, SUMMARY_AFTER_ONE_OF_EACH) && !(await page.$('[data-testid="practice-card"]')), `Done for now shows the round summary in place of the card: one Subtopic improved, one to revisit with Learn this (${JSON.stringify(ended)})`);
		t.ok(!!chatOf(first).endedAt && summariesOf(first).length === 1, "the session ends, and Done for now's summary matches the left-open one, so the record holds it once");
		await t.shot("5-done-for-now");
		const endedBytes = bytes();
		const again = await page.evaluate(async (id) => (await fetch(`/api/chats/${id}/end`, { method: "POST" })).json(), first);
		t.ok(same(again.summary?.improved, [SYNTHETIC_CASH]) && same(again.summary?.revisit?.map((r) => [r.label, r.topic, r.propositions]), [[SYNTHETIC_TAXES, "accounting", [taxShieldCard.ideas[0]]]]) && bytes() === endedBytes,
			`a second Done for now answers the same summary and writes nothing (${JSON.stringify(again.summary)})`);
		t.ok(await until(async () => !(await cardsRow())), `the sidebar row drops the deck's progress once the session ended (${await cardsRow()})`);
		await page.reload({ waitUntil: "networkidle2", timeout: 90000 });
		await page.waitForSelector('[data-testid="round-summary"]', { timeout: 30000 });
		t.ok(same(await roundSummaryOn(page), SUMMARY_AFTER_ONE_OF_EACH) && !!(await page.$('[data-testid="session-ended"]')), "after a reload the ended session still shows its summary");

		await ctx.goHome();
		await page.click('[data-testid="topic-practice-accounting"]');
		await page.waitForFunction((id) => location.pathname.startsWith("/chat/") && !location.pathname.endsWith(id), { timeout: 90000 }, first);
		const later = new URL(page.url()).pathname.split("/").pop();
		await phase("front");
		t.ok((await cardOn()).question.includes(deferredCard.question), "Practice again starts a new session, on the unseen deferred-tax card");
		await answer("book tax expense runs ahead of cash taxes");
		await phase("right");
		await settled(later);
		await homeByKeyboard();
		await until(() => summariesOf(later).length > 0);
		t.ok(same(summariesOf(later).map((s) => [s.improved, s.revisit]), [[[deferred], []]]), `Mod+G writes the new session's summary (${JSON.stringify(summariesOf(later))})`);
		await backFromSidebar(later);
		t.ok(same(await roundSummaryOn(page), { improved: [SYNTHETIC_DEFERRED], revisit: [], learn: 0 }), "back in the session, it shows above the card");
		await next();
		t.ok(!(await page.$('[data-testid="round-summary"]')) && (await cardOn()).question.includes(taxShieldCard.question), "Next closes it, since a new round has begun, and brings the missed card back");
		await answer("net income falls by $7.50");
		await phase("right");
		await settled(later);
		await page.reload({ waitUntil: "networkidle2", timeout: 90000 });
		await phase("right");
		await W(800);
		t.ok(!(await page.$('[data-testid="round-summary"]')), "a reload after answering again shows no summary: the one written before that answer no longer holds");
		await homeByKeyboard();
		await until(() => summariesOf(later).length > 1);
		const rewritten = summariesOf(later);
		t.ok(rewritten.length === 2 && same([rewritten[1].improved, rewritten[1].revisit], [[taxes, deferred], []]), `answering more rewrites it, as a second line (${JSON.stringify(rewritten.map((s) => s.improved))})`);
		await backFromSidebar(later);
		const last = await roundSummaryOn(page);
		t.ok(same(last, { improved: [SYNTHETIC_TAXES, SYNTHETIC_DEFERRED], revisit: [], learn: 0 }), `the session shows the last summary written, not the first (${JSON.stringify(last)})`);
		t.ok(!chatOf(later).endedAt && !!(await page.$('[data-testid="done-for-now"]')), "and stays open");
		await t.shot("6-rewritten-summary");
		t.ok(modelCalls(first) + modelCalls(later) === 5, `the two Practice sessions made exactly the script's five grading calls: no summary called a model (${modelCalls(first)} + ${modelCalls(later)})`);
		t.ok(!(await text(page)).includes("Scripted model error"), "the script did not run out (no unplanned model call)");
	},

	async "deck-next"(ctx, t) {
		const { page, dataDir } = ctx;
		const record = path.join(dataDir, "core-plugin-data", "ib", "practice-record.jsonl");
		const seeded = fs.existsSync(path.join(dataDir, "..", "content", "bank", "accounting.jsonl")) && fs.existsSync(record);
		t.ok(seeded, "instance was launched with --seed deck");
		if (!seeded) return;
		await ctx.goHome();
		const call = (input) => page.evaluate(async (body) => {
			const res = await fetch("/api/plugins/ib/call", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
			return { status: res.status, body: await res.json() };
		}, { operation: "deck-next", input });
		const card = Object.fromEntries(DECK_CARDS.map((c) => [c.id, c]));
		const yesterday = localDay(-1);
		const expected = [
			["acc-9005", { group: "due", idea: card["acc-9001"].ideas[0], cause: { result: "missed", day: yesterday, card: "acc-9001" } }, "the due Idea first, on a different question than the one missed"],
			["acc-9002", { group: "skipped", day: yesterday }, "then the card skipped in an earlier session"],
			["acc-9003", { group: "taught", idea: card["acc-9003"].ideas[0] }, "then the card on an Idea just taught in Learn"],
			["acc-9004", { group: "unseen" }, "then an unseen card"],
		];
		const session = "chat_deck_live";
		const writeRowAsTheGradingToolWill = (index, served) => fs.appendFileSync(record, answerLine(`${session}:${index + 1}`, session, served, "right", localDay(0)));
		const log = [];
		for (const [index, [id, reason, what]] of expected.entries()) {
			const res = await call({ session, scope: { kind: "topic", topic: "accounting" } });
			const next = res.body.result;
			log.push(res);
			t.ok(res.status === 200 && next?.card.id === id && isDeepStrictEqual(next.reason, reason), `${what}: ${JSON.stringify(res.body)}`);
			if (!next) break;
			writeRowAsTheGradingToolWill(index, next.card);
		}
		const refused = await call({ session, scope: { kind: "topic", topic: "poetry" } });
		log.push(refused);
		t.ok(refused.status === 400 && /scope\.topic: unknown topic/.test(refused.body.error ?? ""), `an unknown Topic is refused as a bad request: ${refused.status} ${refused.body.error}`);
		const lines = fs.readFileSync(record, "utf8").trimEnd().split("\n");
		t.ok(lines.length === 6, `practice-record.jsonl holds the 2 seeded rows and the 4 written: ${lines.join(" | ")}`);
		await page.setContent(`<pre style="font:12px monospace;white-space:pre-wrap">${JSON.stringify(log, null, 2).replace(/</g, "&lt;")}</pre>`);
		await t.shot("1-deck-next-responses");
	},

	async "draft-survives-leave"(ctx, t) {
		const { page, base, dataDir } = ctx;
		const scriptFile = path.join(dataDir, "..", "script.json");
		t.ok(fs.existsSync(scriptFile), "instance was launched with --script");
		if (!fs.existsSync(scriptFile)) return;
		if (fs.existsSync(path.join(dataDir, "..", "content", "bank", "accounting.jsonl"))) return cardDraftsSurviveLeave(ctx, t, JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps);
		const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps;
		const pose = steps[0]?.content.find((b) => b.type === "toolCall" && b.name === "problem")?.arguments;
		const recap = steps[1]?.content.find((b) => b.type === "toolCall" && b.name === "write_recap");
		const hint = steps[2]?.content.find((b) => b.type === "text")?.text;
		t.ok(pose && recap && hint && steps.length === 3, "script has the draft-survives shape (problem, the left-open Recap, then a hint that leaves the problem open)");
		if (!(pose && hint)) return;
		const field = '[data-testid="practice-thinking-field"] [contenteditable]';
		const draft = () => page.evaluate((s) => document.querySelector(s)?.innerText.trim() ?? null, field);
		const settled = async (id) => {
			for (let i = 0; i < 60 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(500);
			await W(800);
		};
		const openRow = async (title, chatId) => {
			await page.evaluate((s) => [...document.querySelectorAll('[data-testid="session-row"]')].find((row) => row.innerText.split("\n")[0] === s).click(), title);
			if (chatId) await page.waitForFunction((id) => location.pathname === `/chat/${id}`, { timeout: 30000 }, chatId);
			else await page.waitForFunction(() => location.pathname.startsWith("/chat/chat_"), { timeout: 30000 });
			await W(1500);
		};
		const backToAccounting = async (chatId) => {
			await openRow("Accounting", chatId);
			await page.waitForSelector(field, { timeout: 30000 });
			return draft();
		};

		await ctx.goHome();
		await page.click('[data-testid="topic-practice-accounting"]');
		await page.waitForFunction(() => location.pathname.startsWith("/chat/chat_"), { timeout: 90000 });
		const chatId = new URL(page.url()).pathname.split("/").pop();
		await page.waitForFunction((s) => document.querySelector('[data-testid="practice-dock"]')?.innerText.includes(s), { timeout: 90000 }, pose.statement);
		await settled(chatId);
		const typed = "half-typed: the expense is deductible, so taxes fall by";
		await page.click(field);
		await page.keyboard.type(typed);
		await W(300);
		await t.shot("1-half-typed");

		await chord(page, "g");
		await page.waitForFunction(() => location.pathname === "/", { timeout: 30000 });
		await W(1500);
		let back = await backToAccounting(chatId);
		await t.shot("2-back-after-mod-g");
		t.ok(back === typed, `Mod+G to Home and back through the sidebar keeps the thinking (${JSON.stringify(back)})`);
		const recorded = fs.readFileSync(path.join(dataDir, "core-plugin-data", "ib", "practice-record.json"), "utf8");
		const session = await api(base, `/api/chats/${chatId}`);
		t.ok(recorded.includes(chatId) && !session.endedAt, "Home wrote the left-open Recap and the session stays open");

		const more = " 2.50";
		await page.click(field);
		await page.keyboard.press("End");
		await page.keyboard.type(more);
		await openRow("test session. ask a few questions");
		await t.shot("3-other-session");
		t.ok(!(await text(page)).includes(typed), "another session does not show the draft");
		back = await backToAccounting(chatId);
		await t.shot("4-back-after-sidebar");
		t.ok(back === typed + more, `another session and back through the sidebar keeps the thinking (${JSON.stringify(back)})`);

		await page.click('[data-testid="practice-send"]');
		await page.waitForFunction((s) => document.body.innerText.includes(s), { timeout: 60000 }, hint);
		await settled(chatId);
		await t.shot("5-submitted");
		t.ok((await draft()) === "", "the field is empty once the thinking is submitted");
		t.ok(JSON.stringify((await api(base, `/api/chats/${chatId}`)).messages).includes(typed + more), "GET /api/chats/:id holds the submitted thinking");
		await openRow("test session. ask a few questions");
		back = await backToAccounting(chatId);
		await t.shot("6-back-after-submitting");
		t.ok(back === "", `coming back after submitting shows no draft (${JSON.stringify(back)})`);
	},
	async "ways-in"(ctx, t) {
		const { page, base, dataDir } = ctx;
		const instance = path.join(dataDir, "..");
		const scriptFile = path.join(instance, "script.json");
		const seeded = fs.existsSync(scriptFile) && fs.existsSync(path.join(instance, "content", "bank", "dcf.jsonl"));
		t.ok(seeded, "instance was launched with --seed ways-in --script ways-in.json");
		if (!seeded) return;
		const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps;
		const [wrong, reveal] = [0, 1].map((i) => steps[i]?.content.find((b) => b.type === "toolCall" && b.name === "grade_card")?.arguments);
		t.ok(steps.length === 2 && wrong?.hints?.length === 3 && reveal?.answer, "script has the ways-in shape (a wrong first answer, then a wrong retry with the tutor's worked answer)");
		if (!(wrong && reveal)) return;
		const recordFile = path.join(dataDir, "core-plugin-data", "ib", "practice-record.jsonl");
		const entries = () => fs.readFileSync(recordFile, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
		const rowsOf = (session) => [...new Map(entries().filter((e) => e.answer?.session === session).map((e) => [e.answer.id, e.answer])).values()];
		const replaceRecordMovingBackADay = (session) => {
			const moved = entries().map((e) => { const v = e.answer ?? e.card; if (v?.session === session && v.day === localDay(0)) v.day = localDay(-1); return JSON.stringify(e); });
			fs.writeFileSync(`${recordFile}.tmp`, `${moved.join("\n")}\n`);
			fs.renameSync(`${recordFile}.tmp`, recordFile);
		};
		const chatOf = (id) => JSON.parse(fs.readFileSync(path.join(dataDir, "chats", `${id}.json`), "utf8"));
		const modelCalls = (id) => chatOf(id).messages.filter((m) => m.role === "assistant" && m.provider !== "synthetic").length;
		const weekday = (offset) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${localDay(offset)}T00:00:00Z`).getUTCDay()];
		const card = () => page.evaluate(() => {
			const el = document.querySelector('[data-testid="practice-card"]');
			const all = (sel) => [...(el?.querySelectorAll(sel) ?? [])].map((e) => e.innerText.trim());
			return el && { phase: el.dataset.phase, id: el.dataset.card, tags: all('[data-testid="card-tag"]'), question: all('[data-testid="card-question"]')[0] ?? "",
				hints: all('[data-testid="card-hint"]'), line: all('[data-testid="card-flip-line"]')[0] ?? null, model: all('[data-testid="card-model-answer"]')[0] ?? null,
				misconception: all('[data-testid="card-misconception"]')[0] ?? null, progress: all('[data-testid="card-progress"]')[0] ?? "" };
		});
		const front = async () => { await page.waitForSelector('[data-testid="practice-card"][data-phase="front"]', { timeout: 60000 }); await W(600); return card(); };
		const phase = (want) => page.waitForFunction((w) => document.querySelector('[data-testid="practice-card"]')?.dataset.phase === w, { timeout: 60000 }, want);
		const settled = async (id) => { for (let i = 0; i < 60 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(300); await W(400); };
		const opened = async (not = "") => {
			await page.waitForFunction((n) => location.pathname.startsWith("/chat/chat_") && location.pathname !== `/chat/${n}`, { timeout: 90000 }, not);
			return new URL(page.url()).pathname.split("/").pop();
		};
		const moved = async (button) => {
			const from = (await card()).id;
			await page.waitForSelector(`[data-testid="${button}"]:not([disabled])`, { timeout: 60000 });
			await page.click(`[data-testid="${button}"]`);
			await page.waitForFunction((f) => { const id = document.querySelector('[data-testid="practice-card"]')?.dataset.card; return id && id !== f; }, { timeout: 15000 }, from);
			await W(400);
			return card();
		};
		const answer = async (words) => {
			if (await page.$('[data-testid="card-type"]')) await page.click('[data-testid="card-type"]');
			await page.waitForSelector('[data-testid="card-answer"]');
			await page.click('[data-testid="card-answer"]');
			await page.keyboard.type(words);
			await page.click('[data-testid="card-submit"]');
		};
		const doneForNow = async () => {
			await page.waitForSelector('[data-testid="done-for-now"]:not([disabled])', { timeout: 60000 });
			await page.click('[data-testid="done-for-now"]');
			await page.waitForSelector('[data-testid="session-ended"]', { timeout: 30000 });
		};
		// Headings read through textContent: innerText would apply the CSS uppercase.
		const groups = () => page.evaluate(() => {
			const out = [];
			for (const el of document.querySelectorAll('[data-testid="session-group"], [data-testid^="session-row"]')) {
				if (el.dataset.testid === "session-group") out.push({ heading: el.textContent.trim(), rows: [] });
				else out.at(-1)?.rows.push(el.innerText.split("\n")[0]);
			}
			return out;
		});

		await ctx.goHome();
		await page.click('[data-testid="mixed-review-practice"]');
		const mixedId = await opened();
		let c = await front();
		await t.shot("1-mixed-review-weakest");
		t.ok(c.question.includes(WAYS_CARDS.weakest.question) && JSON.stringify(c.tags) === JSON.stringify(["Hard", `You missed this on ${weekday(-2)}`]),
			`Mixed review opens on the weakest Idea, the LBO one missed three times, on a Hard card, ahead of the Easy Accounting one due longer (${c.tags.join(" | ")}: ${c.question.slice(0, 60)})`);
		t.ok(/2 \/ 6 cards/.test(c.progress), `the progress bar counts the whole bank (${c.progress})`);
		const mixed = chatOf(mixedId);
		t.ok(!("topic" in mixed) && mixed.title === "Mixed review" && mixed.messages[0]?.customType === "practice-cards" && modelCalls(mixedId) === 0,
			`chats/${mixedId}.json: no Topic, titled Mixed review, posed by code with no model call (${mixed.topic}, ${mixed.title})`);
		c = await moved("card-skip");
		t.ok(c.question.includes(WAYS_CARDS.longest.question) && c.tags[1] === `You missed this on ${weekday(-5)}`, `Skip shows the other Idea due back (${c.tags.join(" | ")})`);
		c = await moved("card-skip");
		await t.shot("2-mixed-review-next-topic");
		t.ok(c.question.includes(WAYS_CARDS.terminal.question) && c.tags[1] === "Mixed review", `then an unseen card from DCF, the Topic the session has not served, tagged Mixed review (${c.tags.join(" | ")}: ${c.question.slice(0, 60)})`);
		await doneForNow();

		await ctx.goHome();
		await page.click('[data-testid="paste-question-input"]');
		await page.keyboard.type(PASTE_NEAR_DCF_9301);
		await t.shot("3-paste-your-own-question");
		await page.keyboard.press("Enter");
		const ownId = await opened(mixedId);
		c = await front();
		await t.shot("4-your-question-card");
		t.ok(c.question === PASTE_NEAR_DCF_9301 && JSON.stringify(c.tags) === '["Easy","Your question"]', `the pasted DCF question shows as a card tagged "Your question" (${c.tags.join(" | ")}: ${c.question.slice(0, 60)})`);
		t.ok(/0 \/ 3 cards/.test(c.progress), `it joins DCF's deck, two bank cards and this one (${c.progress})`);
		const own = entries().find((e) => e.card?.session === ownId)?.card;
		t.ok(own?.id === `own:${ownId}` && own.topic === "dcf" && own.level === "easy" && JSON.stringify(own.ideas) === JSON.stringify([WAYS_IDEAS.terminal.id]) && own.question === PASTE_NEAR_DCF_9301,
			`the record keeps it as an own card in DCF, on the terminal value Idea the matcher found (${JSON.stringify(own && { id: own.id, topic: own.topic, level: own.level, ideas: own.ideas })})`);
		const ownChat = chatOf(ownId);
		t.ok(ownChat.topic === "dcf" && ownChat.kind === "practice" && modelCalls(ownId) === 0, `chats/${ownId}.json: topic dcf, kind practice, posed by code (${ownChat.topic})`);
		const g = await groups();
		t.ok(g.find((x) => x.heading === "DCF")?.rows.some((r) => r.startsWith(PASTE_NEAR_DCF_9301.slice(0, 24))), `the sidebar lists it under DCF (${JSON.stringify(g.map((x) => x.heading))})`);
		await answer("terminal value is the cash flow divided by the discount rate");
		await phase("retry");
		await settled(ownId);
		c = await card();
		t.ok(c.line === wrong.line && c.hints[0]?.includes(wrong.hints[0]), `a wrong answer flips to the tutor's line and first hint (${c.line})`);
		await answer("still the cash flow divided by the rate");
		await phase("wrong-again");
		await settled(ownId);
		c = await card();
		await t.shot("5-your-question-revealed");
		t.ok(c.model?.includes(reveal.answer) && !c.model.includes("No model answer") && c.misconception?.includes(reveal.misconception),
			`wrong again, the card shows the tutor's worked answer, because the question came with no model answer (${c.model?.replace(/\s+/g, " ")})`);
		const ownRows = rowsOf(ownId);
		t.ok(ownRows.length === 1 && ownRows[0].card === own.id && ownRows[0].result === "missed" && ownRows[0].ideas.join() === WAYS_IDEAS.terminal.id && ownRows[0].day === localDay(0),
			`the record holds one missed row for it, today (${ownRows.map((r) => `${r.card} ${r.result} ${r.day}`).join(", ")})`);
		await doneForNow();

		replaceRecordMovingBackADay(ownId);
		await ctx.goHome();
		await page.click('[data-testid="topic-practice-dcf"]');
		const backId = await opened(ownId);
		c = await front();
		await t.shot("6-next-day-it-comes-back");
		const back = chatOf(backId).messages.findLast((m) => m.role === "toolResult" && m.details?.card)?.details.pluginProblem.input.payload;
		t.ok(backId !== ownId && back?.card !== own.id && back?.ideas.map((i) => i.id).join() === WAYS_IDEAS.terminal.id && c.tags[1] === `You missed this on ${weekday(-1)}`,
			`the next day, DCF opens on the missed Idea, as another bank question on it, tagged "You missed this on ${weekday(-1)}" (${back?.card}: ${c.tags.join(" | ")})`);

		await ctx.goHome();
		const count = (await chatsOf(base)).length;
		await page.click('[data-testid="paste-question-input"]');
		await page.keyboard.type(UNPLACEABLE);
		await page.click('[data-testid="paste-question-practice"]');
		await page.waitForSelector('[data-testid="paste-question-error"]', { timeout: 30000 });
		await W(400);
		await t.shot("7-unplaced-question");
		const refusal = await text(page, '[data-testid="paste-question-error"]');
		t.ok(new URL(page.url()).pathname === "/" && (await chatsOf(base)).length === count && refusal.includes("can’t be filed under a Topic"),
			`a paste that shares no word with the bank stays on Home with the reason, and starts no session (${refusal})`);
		t.ok(!(await text(page)).includes("Scripted model error") && modelCalls(ownId) === 2, "the run made exactly the script's two grading calls");
	},

	async "learn-this"(ctx, t) {
		const { page, base, dataDir } = ctx;
		const instance = path.join(dataDir, "..");
		const scriptFile = path.join(instance, "script.json");
		const seeded = fs.existsSync(scriptFile) && fs.existsSync(path.join(instance, "content", "curriculum", "curriculum.json"));
		t.ok(seeded, "instance was launched with --seed cards --script learn-this.json");
		if (!seeded) return;
		const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps;
		const [wrong, again] = [0, 1].map((i) => steps[i]?.content.find((b) => b.type === "toolCall" && b.name === "grade_card")?.arguments);
		const [reply, prober] = [2, 3].map((i) => steps[i]?.content.find((b) => b.type === "text")?.text);
		t.ok(steps.length === 4 && wrong?.hints?.length === 3 && again?.verdict === "wrong" && reply && prober, "script has the learn-this shape (two wrong grades, the chat reply, the Prober's reply)");
		if (!(wrong && again && reply && prober)) return;
		const curriculum = JSON.parse(fs.readFileSync(path.join(instance, "content", "curriculum", "curriculum.json"), "utf8"));
		const subtopic = curriculum.subtopics[0];
		const label = `Accounting · ${subtopic.label}`;
		const [first] = PRACTICE_CARDS;
		const ideaNames = curriculum.ideas.map((idea) => idea.name);
		const chatOf = (id) => JSON.parse(fs.readFileSync(path.join(dataDir, "chats", `${id}.json`), "utf8"));
		const testids = () => page.evaluate(() => [...document.querySelectorAll("[data-testid]")].map((e) => e.dataset.testid));
		const card = () => page.evaluate(() => {
			const el = document.querySelector('[data-testid="practice-card"]');
			return el && { phase: el.dataset.phase, id: el.dataset.card, chat: [...el.querySelectorAll('[data-testid="card-chat-line"]')].map((line) => [line.dataset.from, line.innerText.trim()]),
				box: el.querySelector('[data-testid="card-chat-input"]')?.value ?? null, model: el.querySelector('[data-testid="card-model-answer"]')?.innerText ?? null };
		});
		const phase = (want) => page.waitForFunction((w) => document.querySelector('[data-testid="practice-card"]')?.dataset.phase === w, { timeout: 90000 }, want);
		const settled = async (id) => { for (let i = 0; i < 100 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(300); await W(600); };
		const answer = async (words) => {
			if (await page.$('[data-testid="card-type"]')) await page.click('[data-testid="card-type"]');
			await page.waitForSelector('[data-testid="card-answer"]');
			await page.click('[data-testid="card-answer"]');
			await page.keyboard.type(words);
			await page.click('[data-testid="card-submit"]');
		};
		const noIdeaOnPage = async () => { const shown = await text(page); return ideaNames.every((name) => !shown.includes(name)) && curriculum.ideas.every((idea) => !shown.includes(idea.id)); };

		await ctx.goHome();
		await page.click('[data-testid="topic-practice-accounting"]');
		await page.waitForFunction(() => location.pathname.startsWith("/chat/"), { timeout: 90000 });
		const practiceId = new URL(page.url()).pathname.split("/").pop();
		await page.waitForSelector('[data-testid="practice-card"][data-phase="front"]', { timeout: 90000 });
		await W(600);
		await t.shot("1-card-front");
		let ids = await testids();
		t.ok(!ids.includes("card-learn-this") && !ids.includes("card-chat"), "the card's front has no Learn this and no chat");

		await answer("net income falls by $10");
		await phase("retry");
		await settled(practiceId);
		ids = await testids();
		t.ok(["card-learn-this", "card-chat-input", "card-chat-send"].every((id) => ids.includes(id)), "the retry flip shows Learn this and the chat box");
		await t.shot("2-retry-learn-this-and-chat");
		await answer("net income falls by $12");
		await phase("wrong-again");
		await settled(practiceId);
		let c = await card();
		const cardId = c.id;
		ids = await testids();
		t.ok(c.model?.includes(first.modelAnswer) && ["card-learn-this", "card-chat-input", "card-next"].every((id) => ids.includes(id)), "wrong again shows the model answer, Learn this, the chat box and Next");
		await t.shot("3-wrong-again");

		const question = "Why does depreciation lower the tax bill?";
		await page.click('[data-testid="card-chat-input"]');
		await page.keyboard.type(question);
		await page.keyboard.press("Enter");
		await page.waitForFunction((r) => [...document.querySelectorAll('[data-testid="card-chat-line"][data-from="tutor"]')].some((line) => line.innerText.includes(r)), { timeout: 90000 }, reply);
		await settled(practiceId);
		c = await card();
		await t.shot("4-chat-reply");
		t.ok(JSON.stringify(c.chat) === JSON.stringify([["learner", question], ["tutor", reply]]), `the message and the tutor's reply show on the card (${JSON.stringify(c.chat)})`);
		t.ok(c.id === cardId && c.phase === "wrong-again", `the chat leaves the card where it was: the same card, still wrong again (${c.id === cardId}, ${c.phase})`);
		const messages = chatOf(practiceId).messages;
		const poses = messages.filter((m) => m.role === "toolResult" && m.details?.card).length;
		const concludes = messages.filter((m) => m.role === "assistant" && m.content.some((b) => b.type === "toolCall" && b.name === "conclude")).length;
		const lastUser = messages.findLastIndex((m) => m.role === "user");
		t.ok(poses === 1 && concludes === 0 && JSON.stringify(messages[lastUser]?.content ?? "").includes(question) && messages.slice(lastUser + 1).some((m) => m.role === "assistant" && JSON.stringify(m.content).includes(reply)),
			`the chat file holds the message and the reply, with one pose and no conclude (${poses} poses, ${concludes} concludes)`);

		const half = "half-typed: and the deferred tax";
		await page.click('[data-testid="card-chat-input"]');
		await page.keyboard.type(half);
		await W(300);
		const before = (await chatsOf(base)).length;
		await page.click('[data-testid="card-learn-this"]');
		await page.waitForFunction(() => location.pathname === "/chat/new", { timeout: 90000 });
		await page.waitForSelector('div[aria-label="What do you want to learn?"]', { timeout: 90000 });
		await W(800);
		const draftUrl = new URL(page.url());
		const draftText = await text(page);
		await t.shot("5-learn-this-draft");
		t.ok(draftUrl.searchParams.get("cardSession") === practiceId && [...draftUrl.searchParams.keys()].join() === "cardSession", `Learn this opens /chat/new?cardSession=<the Practice session> (${draftUrl.pathname}${draftUrl.search})`);
		t.ok(draftText.includes("Learn Accounting") && draftText.includes(`press Enter to start on ${label}`), `the draft names the card's Subtopic: "${label}"`);
		t.ok((await noIdeaOnPage()) && !(await page.$('[data-testid="practice-props-chip"]')), "the draft shows no Idea name or ID and no Pick nodes chip");
		t.ok((await chatsOf(base)).length === before, "no session exists until the goal is sent");

		const goal = "why depreciation saves tax";
		await page.click('div[aria-label="What do you want to learn?"]');
		await page.keyboard.type(goal);
		await page.keyboard.press("Enter");
		await page.waitForFunction((p) => location.pathname.startsWith("/chat/chat_") && location.pathname !== `/chat/${p}`, { timeout: 90000 }, practiceId);
		const learnId = new URL(page.url()).pathname.split("/").pop();
		await page.waitForFunction((r) => document.body.innerText.includes(r), { timeout: 90000 }, prober);
		await settled(learnId);
		await t.shot("6-learn-session");
		const learn = chatOf(learnId);
		const marker = learn.messages[0];
		t.ok(learn.kind === undefined && learn.topic === "accounting", `a Learn session in Accounting (kind ${learn.kind}, topic ${learn.topic})`);
		t.ok(marker?.customType === "graph-context" && JSON.stringify(marker.details.propositions.map((p) => p.id)) === JSON.stringify(first.ideas) && marker.details.card?.session === practiceId && marker.details.card?.label === label,
			`messages[0] attaches the card's Idea (${marker?.details?.propositions?.map((p) => p.id).join(", ")}) and names the Practice session to go back to`);
		t.ok(!!(await page.$('[data-testid="back-to-card"]')), "the Learn session's header shows Back to your card");
		const contextCard = await text(page, '[data-testid="graph-context-card"]');
		t.ok(contextCard.includes("From your card") && contextCard.includes(subtopic.label) && (await noIdeaOnPage()), `the context card names the Subtopic and the page shows no Idea (${contextCard.replace(/\s+/g, " ")})`);

		await page.click('[data-testid="back-to-card"]');
		await page.waitForFunction((p) => location.pathname === `/chat/${p}`, { timeout: 90000 }, practiceId);
		await page.waitForSelector('[data-testid="practice-card"]', { timeout: 90000 });
		await W(1000);
		c = await card();
		await t.shot("7-back-to-your-card");
		t.ok(c.id === cardId && c.phase === "wrong-again" && c.model?.includes(first.modelAnswer), `Back to your card shows the same card, still flipped wrong again (${c.id === cardId}, ${c.phase})`);
		t.ok(c.chat.length === 2 && c.box === half, `the chat is still there, and so is the half-typed message (${c.chat.length} lines, ${JSON.stringify(c.box)})`);

		await page.evaluate(() => [...document.querySelectorAll('[data-testid="session-row"]')].find((row) => row.innerText.startsWith("test session, no probing")).click());
		await page.waitForFunction(() => location.pathname === "/chat/chat_mv27rrra_feff23b6", { timeout: 90000 });
		await W(1500);
		await t.shot("8-golden-learn-session");
		t.ok(!(await page.$('[data-testid="back-to-card"]')), "a Learn session not opened from a card has no Back to your card");
	},

	async "progress-line"(ctx, t) {
		const { page, base, dataDir } = ctx;
		const instance = path.join(dataDir, "..");
		const lboBank = path.join(instance, "content", "bank", "lbo.jsonl");
		const seeded = fs.existsSync(path.join(instance, "script.json")) && fs.existsSync(lboBank) && fs.readFileSync(lboBank, "utf8").includes("lbo-9201");
		t.ok(seeded, "instance was launched with --seed progress --script progress-line.json");
		if (!seeded) return;
		const topics = JSON.parse(fs.readFileSync(path.join(root, "content", "topics.json"), "utf8"));
		const accounting = PROGRESS_CARDS.filter((c) => c.topic === "accounting");
		const hard = accounting.filter((c) => c.level === "hard").map((c) => c.id);
		const recordFile = path.join(dataDir, "core-plugin-data", "ib", "practice-record.jsonl");
		const rows = () => {
			const byId = new Map();
			for (const line of fs.readFileSync(recordFile, "utf8").split("\n").filter(Boolean)) { const row = JSON.parse(line).answer; if (row) byId.set(row.id, row); }
			return [...byId.values()];
		};
		const chatOf = (id) => JSON.parse(fs.readFileSync(path.join(dataDir, "chats", `${id}.json`), "utf8"));
		const lines = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid^="topic-line-"]')].map((e) => [e.dataset.testid.slice("topic-line-".length), e.textContent])));
		const levelButtons = () => page.$$eval('[data-testid^="topic-level-"]', (els) => els.length);
		const bankCardOf = (chatId, problemId) => chatOf(chatId).messages.find((m) => m.details?.pluginProblem?.problemId === problemId)?.details.pluginProblem.input.payload.card;
		const card = async () => {
			const shown = await page.evaluate(() => {
				const el = document.querySelector('[data-testid="practice-card"]');
				const all = (sel) => [...(el?.querySelectorAll(sel) ?? [])].map((e) => e.innerText.trim());
				return el && { phase: el.dataset.phase, problem: el.dataset.card, tags: all('[data-testid="card-tag"]'), progress: all('[data-testid="card-progress"]')[0] ?? "" };
			});
			return shown && { ...shown, id: bankCardOf(new URL(page.url()).pathname.split("/").pop(), shown.problem) };
		};
		const onCard = async (chatId) => {
			await page.waitForFunction((id) => (id ? location.pathname === `/chat/${id}` : location.pathname.startsWith("/chat/chat_")), { timeout: 90000 }, chatId);
			await page.waitForSelector('[data-testid="practice-card"][data-card]', { timeout: 60000 });
			await W(500);
			return new URL(page.url()).pathname.split("/").pop();
		};
		const phase = (want, tab = page) => tab.waitForFunction((w) => document.querySelector('[data-testid="practice-card"]')?.dataset.phase === w, { timeout: 60000 }, want);
		const settled = async (id) => { for (let i = 0; i < 60 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(300); await W(400); };
		const answer = async (words, tab = page) => {
			if (await tab.$('[data-testid="card-type"]')) await tab.click('[data-testid="card-type"]');
			await tab.waitForSelector('[data-testid="card-answer"]');
			await tab.click('[data-testid="card-answer"]');
			await tab.keyboard.type(words);
			await tab.waitForSelector('[data-testid="card-submit"]:not([disabled])', { timeout: 30000 });
			await tab.click('[data-testid="card-submit"]');
		};
		const lineIs = (topic, want) => page.waitForFunction((id, w) => document.querySelector(`[data-testid="topic-line-${id}"]`)?.textContent === w, { timeout: 30000 }, topic, want).catch(() => {});
		const savedIb = async (on) => {
			for (let i = 0; i < 120; i++) {
				const ib = (await api(base, "/api/plugins")).plugins.find((p) => p.id === "ib");
				if (ib?.enabled === on && (!on || ib.status === "active")) return ib;
				await W(500);
			}
			return (await api(base, "/api/plugins")).plugins.find((p) => p.id === "ib");
		};
		const setIb = async (on) => {
			await chord(page, ",");
			await page.waitForSelector('[data-testid="settings-dialog"]', { timeout: 15000 });
			await domClick(page, '[data-testid="settings-nav-core-plugins"]');
			const toggle = '[data-testid="plugin-ib"] [role="switch"]';
			await page.waitForSelector(toggle, { timeout: 15000 });
			await page.waitForFunction((sel) => !document.querySelector(sel)?.disabled, { timeout: 30000 }, toggle);
			await domClick(page, toggle);
			const ib = await savedIb(on);
			await page.waitForFunction((sel) => !document.querySelector(sel)?.disabled, { timeout: 30000 }, toggle);
			await page.keyboard.press("Escape");
			return ib;
		};

		await ctx.goHome();
		await t.shot("1-lines");
		const seen = await lines();
		t.ok(isDeepStrictEqual(seen, SEEDED_LINES), `each Topic card reads its line from the seeded record (${JSON.stringify(seen)})`);
		t.ok(seen.accounting === `0 / ${accounting.length} cards` && seen.lbo === "0 / 1 cards", `a Topic never practiced reads "0 / N cards" and nothing to revisit (Accounting "${seen.accounting}", LBO "${seen.lbo}")`);
		const offered = await page.$$eval('[data-testid^="topic-card-"]', (els) => els.map((e) => [...e.querySelectorAll('[data-testid^="topic-level-"]')].map((b) => b.textContent.trim()).join()));
		t.ok(offered.length === topics.topics.length && offered.every((o) => o === topics.levels.map((l) => l.label).join()), `every Topic card offers ${topics.levels.map((l) => l.label).join(", ")} (${offered[0]})`);
		await page.focus('[data-testid="topic-practice-accounting"]');
		await page.keyboard.press("Tab");
		const focused = await page.evaluate(() => document.activeElement?.dataset.testid);
		t.ok(focused === "topic-level-accounting-easy", `Tab walks from Practice to Easy on the same card (${focused})`);
		await page.evaluate(() => document.activeElement?.blur());
		await page.setViewport({ width: 700, height: 900 });
		await W(800);
		await t.shot("1b-lines-700");
		const clipped = await page.$$eval('[data-testid^="topic-card-"]', (els) => els.filter((c) => c.scrollWidth > c.clientWidth + 1).length);
		t.ok(clipped === 0, `at 700px wide with the sidebar open, no Topic card clips its line or buttons (${clipped} clipped)`);
		await page.setViewport({ width: 1400, height: 900 });
		await W(800);

		await page.click('[data-testid="topic-level-accounting-hard"]');
		const hardId = await onCard();
		let shown = await card();
		await t.shot("2-hard-card");
		t.ok(hard.includes(shown.id) && shown.tags.join() === "Hard,From the bank · Accounting" && shown.progress === `0 / ${hard.length} cards`, `Hard opens a Hard Accounting card, its bar counting the Topic's Hard cards (${shown.id}, ${shown.tags.join(" | ")}, ${shown.progress})`);
		const hardRecord = chatOf(hardId);
		t.ok(hardRecord.kind === "practice" && hardRecord.topic === "accounting" && hardRecord.level === "hard" && hardRecord.title === "Accounting · Hard", `chats/${hardId}.json: practice, topic accounting, level hard, title "Accounting · Hard" (${hardRecord.topic}, ${hardRecord.level}, ${hardRecord.title})`);
		const skipped = shown.id;
		await page.click('[data-testid="card-skip"]');
		await page.waitForFunction((prev) => { const id = document.querySelector('[data-testid="practice-card"]')?.dataset.card; return id && id !== prev; }, { timeout: 15000 }, shown.problem);
		shown = await card();
		await t.shot("3-after-skip");
		t.ok(hard.includes(shown.id) && shown.id !== skipped && shown.tags[0] === "Hard", `Skip serves the other Hard card, never an easier one (${shown.id}, ${shown.tags[0]})`);
		const missed = shown.id;
		await answer("A scripted wrong answer.");
		await phase("retry");
		await settled(hardId);
		await answer("Another scripted wrong answer.");
		await phase("wrong-again");
		await settled(hardId);
		await t.shot("4-missed-twice");
		const session = rows().filter((r) => r.session === hardId).map((r) => `${r.card} ${r.result}`);
		t.ok(session.join() === `${skipped} skipped,${missed} missed`, `the record holds the Hard session's skip and miss (${session.join(", ")})`);

		const want = `1 / ${accounting.length} cards · 1 to revisit`;
		await page.goBack();
		await page.waitForFunction(() => location.pathname === "/", { timeout: 15000 });
		await page.waitForFunction((w) => document.querySelector('[data-testid="topic-line-accounting"]')?.textContent === w, { timeout: 15000 }, want).catch(() => {});
		await t.shot("5-back-home");
		const after = await lines();
		t.ok(after.accounting === want, `after one missed Accounting card on one Idea, browser Back to Home reads "${after.accounting}" (want "${want}")`);
		t.ok(isDeepStrictEqual({ ...after, accounting: SEEDED_LINES.accounting }, SEEDED_LINES), "every other Topic card keeps its line");

		await page.click('[data-testid="topic-practice-accounting"]');
		await page.waitForFunction((id) => location.pathname.startsWith("/chat/chat_") && location.pathname !== `/chat/${id}`, { timeout: 90000 }, hardId);
		const fullId = await onCard();
		shown = await card();
		await t.shot("6-full-deck");
		const fullRecord = chatOf(fullId);
		t.ok(!("level" in fullRecord) && fullRecord.topic === "accounting" && fullRecord.title === "Accounting", `Practice opens the full deck in its own session, with no Level (${fullId}, title ${fullRecord.title})`);
		t.ok(shown.progress === `1 / ${accounting.length} cards`, `the full deck's bar counts every Accounting card (${shown.progress})`);
		t.ok(shown.id === skipped && shown.tags.join() === "Hard,You skipped this", `the card skipped in the Hard session comes back first in the next session (${shown.id}, ${shown.tags.join(" | ")})`);

		await ctx.goHome();
		const other = await ctx.browser.newPage();
		await other.setViewport({ width: 1400, height: 900 });
		await other.goto(`${base}/chat/${fullId}`, { waitUntil: "networkidle2", timeout: 90000 });
		await other.waitForSelector('[data-testid="practice-card"][data-card]', { timeout: 60000 });
		await answer("A scripted right answer.", other);
		await phase("right", other);
		const graded = `2 / ${accounting.length} cards · 1 to revisit`;
		await lineIs("accounting", graded);
		await t.shot("6b-home-after-a-grade-elsewhere");
		const live = await lines();
		t.ok(live.accounting === graded, `a grade that lands in another tab while Home is open updates its line with no reload ("${live.accounting}")`);
		await other.close();

		await page.click('[data-testid="topic-level-accounting-medium"]');
		const mediumId = await onCard();
		shown = await card();
		t.ok(shown.tags[0] === "Medium" && shown.progress === "0 / 1 cards", `Medium opens the Topic's only Medium card (${shown.id}, ${shown.tags[0]}, ${shown.progress})`);
		await page.click('[data-testid="card-skip"]');
		await page.waitForSelector('[data-testid="card-deck-empty"]', { timeout: 15000 });
		await t.shot("6c-only-medium-skipped");
		const empty = await text(page, '[data-testid="card-deck-empty"]');
		const mediumRows = rows().filter((r) => r.session === mediumId).map((r) => r.result);
		t.ok(/no more cards here for now/.test(empty) && mediumRows.join() === "skipped", `Skip on a one-card Level leaves the deck empty for this session instead of the same card again ("${empty}", rows ${mediumRows.join(", ")})`);

		await ctx.goHome();
		await page.click('[data-testid="topic-level-accounting-hard"]');
		await onCard(hardId);
		shown = await card();
		t.ok(shown.id === missed && shown.phase === "wrong-again", `Hard again reopens the open Hard session on its card (${new URL(page.url()).pathname}, ${shown.id}, ${shown.phase})`);

		await ctx.goHome();
		const off = await setIb(false);
		t.ok(off?.enabled === false, `GET /api/plugins: ib disabled (${off?.enabled})`);
		await page.waitForFunction(() => !document.querySelector('[data-testid^="topic-line-"], [data-testid^="topic-level-"]'), { timeout: 30000 }).catch(() => {});
		await t.shot("7-ib-off");
		t.ok(Object.keys(await lines()).length === 0 && (await levelButtons()) === 0, "turned off from Home, the IB plugin's lines and Levels leave every card with no reload");
		t.ok((await ids(page)).includes("topic-practice-accounting"), "Practice stays on every card with the IB plugin off");
		const on = await setIb(true);
		t.ok(on?.enabled === true && on.status === "active", `GET /api/plugins: ib enabled and active again (${on?.status})`);
		const allLevels = topics.topics.length * topics.levels.length;
		await page.waitForFunction((n) => document.querySelectorAll('[data-testid^="topic-level-"]').length === n && document.querySelector('[data-testid="topic-line-accounting"]'), { timeout: 30000 }, allLevels).catch(() => {});
		await t.shot("8-ib-on");
		t.ok(isDeepStrictEqual(await lines(), live) && (await levelButtons()) === allLevels, "turned back on, the lines and the Levels return with no reload");
	},

	async "graph-page"(ctx, t) {
		const { page, base, dataDir } = ctx;
		const instance = path.join(dataDir, "..");
		const contentFile = path.join(instance, "content-dir"), scriptFile = path.join(instance, "script.json");
		const seeded = fs.existsSync(contentFile) && fs.existsSync(scriptFile) && !fs.existsSync(path.join(dataDir, "core-plugin-data", "ib", "practice-record.jsonl"));
		t.ok(seeded, "instance was launched with LH_CONTENT_DIR, --seed content --script graph-page.json, and no Practice Record yet");
		if (!seeded) return;
		const content = fs.readFileSync(contentFile, "utf8").trim();
		const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8")).steps;
		const prober = steps[2]?.content.find((b) => b.type === "text")?.text;
		t.ok(steps.length === 3 && steps[0].content[0].arguments?.verdict === "wrong" && steps[1].content[0].arguments?.verdict === "wrong" && prober, "script has the graph-page shape (two wrong grades, the Prober's reply)");
		const curriculum = JSON.parse(fs.readFileSync(path.join(content, "curriculum", "curriculum.json"), "utf8"));
		const topics = JSON.parse(fs.readFileSync(path.join(root, "content", "topics.json"), "utf8")).topics;
		const bank = topics.flatMap((topic) => fs.readFileSync(path.join(content, "bank", `${topic.id}.jsonl`), "utf8").split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line)));
		const subtopicOf = new Map(curriculum.ideas.map((idea) => [idea.id, idea.subtopic]));
		const ideasIn = (id) => curriculum.ideas.filter((idea) => idea.subtopic === id).map((idea) => idea.id);
		const cardsIn = (ids) => bank.filter((item) => item.ideas.some((idea) => ids.includes(subtopicOf.get(idea)))).length;
		const topicLabel = (id) => topics.find((topic) => topic.id === id).label;
		const nameOf = (s) => `${topicLabel(s.topic)} · ${s.label}`;
		const edges = new Set(curriculum.ideas.flatMap((idea) => idea.prereqs.map((p) => [subtopicOf.get(p), idea.subtopic]).filter(([from, to]) => from !== to).map((pair) => pair.join(" "))));
		const shownNames = [...topics.map((topic) => topic.label), ...curriculum.subtopics.map((s) => s.label)].join("\n");
		const hiddenNames = curriculum.ideas.map((idea) => idea.name).filter((name) => !shownNames.includes(name));
		const noIdeaShown = async () => {
			const [html, shown] = await page.evaluate(() => [document.querySelector("main, body").outerHTML, document.body.innerText]);
			return curriculum.ideas.every((idea) => !html.includes(`"${idea.id}"`) && !shown.includes(idea.id)) && hiddenNames.every((name) => !shown.includes(name));
		};
		const chatOf = (id) => JSON.parse(fs.readFileSync(path.join(dataDir, "chats", `${id}.json`), "utf8"));
		const states = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid="graph-subtopic"]')].map((n) => [n.dataset.subtopic, n.dataset.state])));
		const detail = () => page.evaluate(() => {
			const d = document.querySelector('[data-testid="graph-detail"]');
			return d && !d.hidden ? { title: d.querySelector("h3").textContent, label: d.querySelector('[data-testid="graph-detail-label"]').textContent, history: d.querySelector('[data-testid="graph-detail-history"]').textContent } : null;
		});
		const openGraph = async ({ settled = false } = {}) => {
			await ctx.goHome();
			if (settled) await page.waitForNetworkIdle({ idleTime: 500, concurrency: 2, timeout: 15000 }).catch(() => {});
			return page.evaluate(() => new Promise((resolve) => {
				const started = performance.now();
				document.querySelector('[data-testid="graph-page-link"]').click();
				const ready = () => {
					if (!document.querySelector('[data-testid="graph-page"][data-ready="true"]')) return requestAnimationFrame(ready);
					const now = performance.now();
					const call = performance.getEntriesByType("resource").filter((e) => e.startTime >= started && e.name.endsWith("/api/plugins/ib/call")).at(-1);
					resolve({ total: now - started, draw: call ? now - call.responseEnd : NaN });
				};
				ready();
			}));
		};
		const tap = async (s) => {
			await page.$eval(`[data-subtopic="${s.id}"]`, (node) => node.scrollIntoView({ block: "center" }));
			await page.click(`[data-subtopic="${s.id}"] [data-testid="graph-open"]`);
			await page.waitForFunction((title) => document.querySelector('[data-testid="graph-detail"] h3')?.textContent === title, { timeout: 10000 }, nameOf(s));
			return detail();
		};
		const stop = () => page.evaluate(() => {
			const el = document.activeElement;
			return { testid: el?.closest("[data-testid]")?.dataset.testid ?? el?.tagName, subtopic: el?.closest('[data-testid="graph-subtopic"]')?.dataset.subtopic ?? null };
		});
		const ringed = async () => { await W(350); return page.evaluate(() => { const style = getComputedStyle(document.activeElement); return style.outlineStyle !== "none" || /\b[1-9]px\)?(,|$)/.test(style.boxShadow.replace(/rgba?\([^)]*\)|oklab\([^)]*\)/g, "")); }); };
		const tabTo = async (want) => {
			for (let tabs = 1; tabs <= 250; tabs++) {
				await page.keyboard.press("Tab");
				const at = await stop();
				if (want(at)) return { ...at, tabs };
			}
			return null;
		};
		const opened = async () => {
			await page.waitForFunction(() => location.pathname.startsWith("/chat/chat_"), { timeout: 90000 });
			await page.waitForSelector('[data-testid="practice-card"][data-phase="front"]', { timeout: 90000 });
			await W(600);
			const id = new URL(page.url()).pathname.split("/").pop();
			const pose = chatOf(id).messages.find((m) => m.role === "toolResult" && m.details?.card);
			const served = bank.find((item) => item.id === pose?.details?.pluginProblem?.input?.payload?.card);
			const face = await page.evaluate(() => ({ tags: [...document.querySelectorAll('[data-testid="card-tag"]')].map((e) => e.textContent.trim()), progress: document.querySelector('[data-testid="card-progress"]')?.textContent.trim() ?? "" }));
			return { id, served, face, record: chatOf(id) };
		};
		const settled = async (id) => { for (let i = 0; i < 100 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(300); await W(600); };
		const answer = async (words) => {
			if (await page.$('[data-testid="card-type"]')) await page.click('[data-testid="card-type"]');
			await page.waitForSelector('[data-testid="card-answer"]');
			await page.click('[data-testid="card-answer"]');
			await page.keyboard.type(words);
			await page.click('[data-testid="card-submit"]');
		};
		const subtopics = curriculum.subtopics.filter((s) => cardsIn([s.id]) > 0);
		const firstIn = (topic, not = []) => subtopics.find((s) => s.topic === topic && !not.includes(s.id));

		await ctx.goHome();
		await t.shot("1-home-no-canvas");
		t.ok(await page.evaluate(() => !document.querySelector("main canvas") && !document.querySelector('[data-testid="knowledge-summary"]')), "Home draws no proposition canvas and no proposition count behind the Topic cards");
		t.ok(await page.evaluate(() => document.querySelector('[data-testid="graph-page-link"]')?.getAttribute("href") === "/plugins/ib/graph" && !!document.querySelector('[data-testid="topic-cards"]')), "Home links to the knowledge graph page under its Topic cards");

		const freshMs = (await openGraph()).total;
		await W(500);
		await t.shot("2-graph-fresh-gray");
		const fresh = await states();
		t.ok(new URL(page.url()).pathname === "/plugins/ib/graph" && (await text(page, "h1")) === "Knowledge graph", `the link opens the Knowledge graph page (${new URL(page.url()).pathname}, ${Math.round(freshMs)} ms)`);
		t.ok(Object.keys(fresh).length === curriculum.subtopics.length && Object.values(fresh).every((s) => s === "new"), `a fresh student sees the whole curriculum in gray: ${Object.keys(fresh).length} of ${curriculum.subtopics.length} Subtopics, every one Not started`);
		const headings = await page.evaluate(() => [...document.querySelectorAll(".ib-graph-topic-title")].map((h) => h.textContent));
		t.ok(isDeepStrictEqual(headings, topics.filter((topic) => curriculum.subtopics.some((s) => s.topic === topic.id)).map((topic) => topic.label)), `grouped under the ${headings.length} Topics in Home's order`);
		const drawn = await page.evaluate(() => [...document.querySelectorAll(".ib-graph-edges path")].map((p) => `${p.dataset.from} ${p.dataset.to}`));
		t.ok(drawn.length === edges.size && drawn.every((e) => edges.has(e)), `one edge per pair of Subtopics whose Ideas are prerequisites (${drawn.length} drawn, ${edges.size} in the curriculum file)`);
		t.ok(await noIdeaShown(), `no Idea name or ID anywhere on the page (${curriculum.ideas.length} Ideas checked)`);

		const one = firstIn("accounting");
		let shown = await tap(one);
		await t.shot("3-detail-not-started");
		t.ok(isDeepStrictEqual(shown, { title: nameOf(one), label: "Not started", history: "No cards answered yet" }), `tapping ${nameOf(one)} shows Not started and no history yet`);
		await page.click('[data-testid="graph-practice"] button');
		const single = await opened();
		await t.shot("4-practice-this-card");
		t.ok(single.record.kind === "practice" && isDeepStrictEqual(single.record.subtopics, [one.id]) && single.record.topic === "accounting", `Practice this opens a Practice session on that Subtopic, filed under Accounting (${JSON.stringify(single.record.subtopics)})`);
		t.ok(single.served?.ideas.some((idea) => subtopicOf.get(idea) === one.id), `its card carries one of the Subtopic's Ideas (${single.served?.id})`);
		t.ok(single.face.tags.includes(`From the bank · ${topicLabel(single.served?.topic)}`) && single.face.progress.startsWith(`0 / ${cardsIn([one.id])}`), `the card is tagged from the bank and its progress counts the Subtopic's cards (${single.face.tags.join(" | ")}; ${single.face.progress})`);
		await answer("a first answer that misses");
		await page.waitForSelector('[data-testid="practice-card"][data-phase="retry"]', { timeout: 90000 });
		await settled(single.id);
		await answer("a second answer that misses again");
		await page.waitForSelector('[data-testid="practice-card"][data-phase="wrong-again"]', { timeout: 90000 });
		await settled(single.id);
		const recordFile = path.join(dataDir, "core-plugin-data", "ib", "practice-record.jsonl");
		const rows = fs.readFileSync(recordFile, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line).answer).filter(Boolean);
		t.ok(rows.at(-1)?.card === single.served?.id && rows.at(-1)?.result === "missed", `the miss is one missed row in the Practice Record (${rows.length} rows, last ${rows.at(-1)?.result})`);

		await openGraph();
		const touched = new Set(single.served.ideas.map((idea) => subtopicOf.get(idea)));
		const afterMiss = await states();
		shown = await tap(one);
		await t.shot("5-shaky-after-a-miss");
		t.ok(isDeepStrictEqual(shown, { title: nameOf(one), label: "Shaky", history: "0 right, 1 missed · today" }), `after one missed card, ${nameOf(one)} is Shaky with "0 right, 1 missed · today" (${shown?.label}, ${shown?.history})`);
		t.ok(Object.entries(afterMiss).every(([id, state]) => state === (touched.has(id) ? "shaky" : "new")), `the card's ${touched.size} Subtopic(s) lit up Shaky and every other one stays gray`);
		await openGraph();
		await page.evaluate(() => document.activeElement?.blur());
		const firstStop = await tabTo(() => true);
		const rings = [await ringed()];
		const firstOnPage = await page.evaluate(() => document.querySelector('[data-testid="graph-subtopic"]')?.dataset.subtopic);
		const onOne = await tabTo((at) => at.testid === "graph-open" && at.subtopic === one.id);
		await page.keyboard.press("Enter");
		await page.waitForFunction((title) => document.querySelector('[data-testid="graph-detail"] h3')?.textContent === title, { timeout: 10000 }, nameOf(one));
		await page.waitForFunction(() => document.activeElement?.closest('[data-testid="graph-practice"]'), { timeout: 5000 }).catch(() => {});
		const landed = await stop();
		rings.push(await ringed());
		await page.keyboard.press("Tab");
		const next = await stop();
		rings.push(await ringed());
		await t.shot("5b-keyboard-learn-this-focused");
		await page.keyboard.press("Escape");
		const back = { ...(await stop()), open: !!(await detail()) };
		t.ok(firstStop?.testid === "graph-select" && firstStop.subtopic === firstOnPage, `keyboard only: the first Tab on the page lands on the first Subtopic's checkbox (${JSON.stringify(firstStop)})`);
		t.ok(rings.every(Boolean), `keyboard only: the focused checkbox, Practice this and Learn this each show a focus ring (${rings.join(", ")})`);
		t.ok(!!onOne && landed.testid === "graph-practice" && next.testid === "graph-learn" && back.testid === "graph-open" && back.subtopic === one.id && !back.open,
			`keyboard only: Tab reaches ${nameOf(one)} in ${onOne?.tabs} presses, Enter opens it on Practice this, Tab reaches Learn this, and Escape closes it back onto the Subtopic (${landed.testid}, ${next.testid}, ${back.testid})`);
		await page.keyboard.press("Enter");
		await page.waitForFunction(() => document.activeElement?.closest('[data-testid="graph-practice"]'), { timeout: 5000 }).catch(() => {});
		await page.keyboard.press("Enter");
		await page.waitForFunction((id) => location.pathname === `/chat/${id}`, { timeout: 90000 }, single.id);
		t.ok(true, "Practice this, pressed with Enter on the same Subtopic, reopens its open session");

		await openGraph();
		const pair = [firstIn("valuation", [...touched]), firstIn("dcf", [...touched])];
		await page.evaluate(() => document.activeElement?.blur());
		const checked = [];
		for (const s of pair) {
			checked.push(await tabTo((at) => at.testid === "graph-select" && at.subtopic === s.id));
			await page.keyboard.press("Space");
		}
		const bar = await page.evaluate(() => ({ count: document.querySelector(".ib-graph-selection-count")?.textContent, button: document.querySelector('[data-testid="graph-practice-selected"] button')?.textContent }));
		const toBar = await tabTo((at) => at.testid === "graph-practice-selected");
		await t.shot("6-two-selected");
		t.ok(bar.count === "2 Subtopics selected" && bar.button === "Practice these", `checking two Subtopics with Space offers Practice for both (${bar.count}, ${bar.button})`);
		t.ok(checked.every(Boolean) && !!toBar, `keyboard only: Tab reaches each checkbox (${checked.map((c) => c?.tabs).join(" and ")} presses) and then Practice these (${toBar?.tabs} more)`);
		await page.keyboard.press("Enter");
		const several = await opened();
		await t.shot("7-practice-these-card");
		t.ok(several.id !== single.id && isDeepStrictEqual(several.record.subtopics, pair.map((s) => s.id)) && several.record.topic === undefined, `Practice these opens a new session on both Subtopics, under no single Topic (${JSON.stringify(several.record.subtopics)})`);
		t.ok(several.served?.ideas.some((idea) => pair.some((s) => s.id === subtopicOf.get(idea))) && several.face.progress.startsWith(`0 / ${cardsIn(pair.map((s) => s.id))}`), `its card is on one of them and its progress counts both Subtopics' cards (${several.served?.id}; ${several.face.progress})`);

		await openGraph();
		const learn = firstIn("accounting", [...touched, one.id]);
		await page.evaluate(() => document.activeElement?.blur());
		const onLearn = await tabTo((at) => at.testid === "graph-open" && at.subtopic === learn.id);
		await page.keyboard.press("Enter");
		await page.waitForFunction(() => document.activeElement?.closest('[data-testid="graph-practice"]'), { timeout: 5000 }).catch(() => {});
		await page.keyboard.press("Tab");
		const learnStop = await stop();
		t.ok(!!onLearn && learnStop.testid === "graph-learn", `keyboard only: Tab reaches ${nameOf(learn)} in ${onLearn?.tabs} presses, and Enter then Tab lands on Learn this (${learnStop.testid})`);
		await page.keyboard.press("Enter");
		await page.waitForFunction(() => location.pathname === "/chat/new", { timeout: 90000 });
		await page.waitForSelector('div[aria-label="What do you want to learn?"]', { timeout: 90000 });
		await W(800);
		const draft = new URL(page.url());
		await t.shot("8-learn-this-draft");
		t.ok(draft.searchParams.get("topic") === learn.topic && isDeepStrictEqual(draft.searchParams.getAll("attach"), ideasIn(learn.id)) && draft.searchParams.get("label") === nameOf(learn), `Learn this opens the Learn draft in ${topicLabel(learn.topic)} with the Subtopic's ${ideasIn(learn.id).length} Ideas attached and its name`);
		t.ok((await text(page)).includes(`press Enter to start on ${nameOf(learn)}`) && !(await page.$('[data-testid="practice-props-chip"]')) && (await noIdeaShown()), `the draft names "${nameOf(learn)}", with no Pick nodes chip and no Idea`);
		await page.click('div[aria-label="What do you want to learn?"]');
		await page.keyboard.press("Enter");
		await page.waitForFunction(() => location.pathname.startsWith("/chat/chat_"), { timeout: 90000 });
		const learnId = new URL(page.url()).pathname.split("/").pop();
		await page.waitForFunction((r) => document.body.innerText.includes(r), { timeout: 90000 }, prober);
		await settled(learnId);
		await t.shot("9-learn-session");
		const learnRecord = chatOf(learnId), marker = learnRecord.messages[0];
		t.ok(learnRecord.kind === undefined && learnRecord.topic === learn.topic && marker?.customType === "graph-context" && isDeepStrictEqual(marker.details.propositions.map((p) => p.id), ideasIn(learn.id)) && isDeepStrictEqual(marker.details.card, { label: nameOf(learn) }),
			`a Learn session with the Subtopic's Ideas attached, named by "${nameOf(learn)}", and no card to go back to`);
		const contextCard = await text(page, '[data-testid="graph-context-card"]');
		t.ok(contextCard.includes("From your knowledge graph") && contextCard.includes(learn.label) && !(await page.$('[data-testid="back-to-card"]')) && (await noIdeaShown()), `the session shows the Subtopic, not its Ideas, and no Back to your card (${contextCard.replace(/\s+/g, " ")})`);

		const avoid = [...touched, one.id, learn.id, ...pair.map((s) => s.id)];
		const holding = firstIn("lbo", avoid), solid = firstIn("merger-model", avoid);
		const cardOn = (idea) => bank.find((item) => item.ideas.includes(idea));
		const row = (n, idea, day) => { const card = cardOn(idea); return `${JSON.stringify({ answer: { id: `chat_seeded_graph:${n}`, session: "chat_seeded_graph", card: card.id, ideas: [idea], topic: card.topic, day, result: "right", hints: 0 } })}\n`; };
		const solidIdeas = ideasIn(solid.id);
		fs.appendFileSync(recordFile, [row(0, ideasIn(holding.id)[0], localDay(-1)), ...solidIdeas.flatMap((idea, i) => [row(2 * i + 1, idea, localDay(-3)), row(2 * i + 2, idea, localDay(-2))])].join(""));
		const taughtIdea = curriculum.ideas.find((idea) => idea.id === ideasIn(learn.id)[0]);
		fs.appendFileSync(path.join(dataDir, "graph", "nodes.jsonl"), `${JSON.stringify({ id: taughtIdea.id, name: taughtIdea.name, statement: taughtIdea.statement, aliases: [], createdAt: new Date().toISOString(), provenance: [{ chatId: learnId, messageId: "" }] })}\n`);

		await openGraph();
		await W(500);
		await t.shot("10-four-labels");
		const lit = await states();
		const expected = { [one.id]: ["Shaky", "0 right, 1 missed · today"], [learn.id]: ["Taught", "No cards answered yet"], [holding.id]: ["Holding", "1 right, 0 missed · yesterday"], [solid.id]: ["Solid", `${2 * solidIdeas.length} right, 0 missed · 2 days ago`] };
		for (const [id, [label, history]] of Object.entries(expected)) {
			const s = curriculum.subtopics.find((x) => x.id === id);
			shown = await tap(s);
			if (label === "Solid") await t.shot("11-detail-solid");
			t.ok(lit[id] === label.toLowerCase() && isDeepStrictEqual(shown, { title: nameOf(s), label, history }), `${nameOf(s)} is ${label}: "${shown?.history}"`);
		}
		t.ok(Object.entries(lit).every(([id, state]) => (id in expected || touched.has(id) ? state !== "new" : state === "new")), `after the seeded record and the lesson, ${Object.values(lit).filter((s) => s !== "new").length} Subtopics are lit and the rest stay gray`);
		const call = await page.evaluate(async () => (await (await fetch("/api/plugins/ib/call", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ operation: "graph-page" }) })).json()).result);
		t.ok(call.topics.flatMap((topic) => topic.subtopics).every((s) => (s.state ?? "new") === lit[s.id]), "the page draws exactly what the graph-page call returns");

		const clicks = [];
		for (let i = 0; i < 7; i++) clicks.push(await openGraph({ settled: true }));
		const reloads = [];
		for (let i = 0; i < 3; i++) {
			const started = Date.now();
			await page.goto(base + "/plugins/ib/graph", { waitUntil: "domcontentloaded", timeout: 90000 });
			await page.waitForSelector('[data-testid="graph-page"][data-ready="true"]', { timeout: 60000 });
			reloads.push(Date.now() - started);
		}
		const calls = [];
		for (let i = 0; i < 10; i++) calls.push(await page.evaluate(async () => { const started = performance.now(); await fetch("/api/plugins/ib/call", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ operation: "graph-page" }) }).then((r) => r.json()); return performance.now() - started; }));
		const median = (ms) => [...ms].sort((a, b) => a - b)[Math.floor(ms.length / 2)];
		const spread = (ms) => `median ${Math.round(median(ms))}, min ${Math.round(Math.min(...ms))}, max ${Math.round(Math.max(...ms))} ms`;
		const draws = clicks.map((c) => c.draw);
		t.ok(draws.every(Number.isFinite) && median(calls) + median(draws) < 500, `page load with the full curriculum, the page's own work: the graph-page call ${spread(calls)} over ${calls.length} calls, plus drawing the answer ${spread(draws)} over ${draws.length} loads (bound 500 ms for the two medians). From the Home link on a settled Home under next dev: ${spread(clicks.map((c) => c.total))}. A full reload under next dev: ${spread(reloads)} over ${reloads.length}`);
		t.ok(ctx.consoleErrors.length === 0, `no page errors (${ctx.consoleErrors.join(" | ")})`);
	},
};

async function cardDraftsSurviveLeave(ctx, t, steps) {
	const { page, base, dataDir } = ctx;
	const [wrong, partly] = [0, 1].map((i) => steps[i]?.content.find((b) => b.type === "toolCall" && b.name === "grade_card")?.arguments);
	t.ok(steps.length === 2 && wrong?.hints?.length === 3 && partly?.misconception, "script has the draft-survives-cards shape (a wrong grade with three hints, then a partly right one)");
	if (!(wrong && partly)) return;
	const [first] = PRACTICE_CARDS;
	const box = () => page.evaluate(() => document.querySelector('[data-testid="card-answer"]')?.value ?? null);
	const hints = () => page.evaluate(() => document.querySelectorAll('[data-testid="card-hint"]').length);
	const phase = (want) => page.waitForFunction((w) => document.querySelector('[data-testid="practice-card"]')?.dataset.phase === w, { timeout: 60000 }, want);
	const settled = async (id) => { for (let i = 0; i < 60 && (await api(base, `/api/chats/${id}`)).turnInFlight; i++) await W(300); await W(400); };
	const openRow = async (title) => {
		const from = await page.evaluate(() => location.pathname);
		await page.evaluate((s) => [...document.querySelectorAll('[data-testid="session-row"]')].find((row) => row.innerText.split("\n")[0] === s).click(), title);
		await page.waitForFunction((p) => location.pathname.startsWith("/chat/chat_") && location.pathname !== p, { timeout: 90000 }, from);
		await W(1500);
	};
	const typeInto = async (words) => {
		await page.click('[data-testid="card-answer"]');
		await page.keyboard.press("End");
		await page.keyboard.type(words);
		await W(300);
	};

	await ctx.goHome();
	await page.click('[data-testid="topic-practice-accounting"]');
	await page.waitForFunction(() => location.pathname.startsWith("/chat/"), { timeout: 90000 });
	const chatId = new URL(page.url()).pathname.split("/").pop();
	await page.waitForSelector('[data-testid="practice-card"][data-phase="front"]', { timeout: 60000 });
	const cardId = await page.evaluate(() => document.querySelector('[data-testid="practice-card"]').dataset.card);
	await page.click('[data-testid="card-type"]');
	await page.waitForSelector('[data-testid="card-answer"]');
	const half = "half-typed: net income falls by";
	await typeInto(half);
	await t.shot("c1-card-half-typed");

	await chord(page, "g");
	await page.waitForFunction(() => location.pathname === "/", { timeout: 90000 });
	await W(1500);
	await openRow("Accounting");
	await page.waitForSelector('[data-testid="practice-card"]', { timeout: 90000 });
	await t.shot("c2-card-back-after-mod-g");
	t.ok((await box()) === half, `Mod+G to Home and back through the sidebar keeps the card's answer box open with the half answer (${JSON.stringify(await box())})`);
	await openRow("test session. ask a few questions");
	t.ok(!(await text(page)).includes(half) && !(await page.$('[data-testid="practice-card"]')), "another session does not show the card or its answer");
	await openRow("Accounting");
	await page.waitForSelector('[data-testid="practice-card"]', { timeout: 90000 });
	t.ok((await box()) === half, `another session and back keeps the half answer (${JSON.stringify(await box())})`);

	await typeInto(" $10");
	await page.click('[data-testid="card-submit"]');
	await phase("retry");
	await settled(chatId);
	await page.click('[data-testid="card-another-hint"]');
	if (await page.$('[data-testid="card-type"]')) await page.click('[data-testid="card-type"]');
	await page.waitForSelector('[data-testid="card-answer"]');
	const retry = "half-typed retry: it falls by $7.50 after the";
	await typeInto(retry);
	t.ok((await hints()) === 2, `the retry shows two hints once Another hint is pressed (${await hints()})`);
	await t.shot("c3-retry-two-hints-half-typed");
	await chord(page, "g");
	await page.waitForFunction(() => location.pathname === "/", { timeout: 90000 });
	await W(1500);
	await openRow("Accounting");
	await page.waitForSelector('[data-testid="practice-card"][data-phase="retry"]', { timeout: 90000 });
	await t.shot("c4-retry-back-after-mod-g");
	t.ok((await hints()) === 2 && (await box()) === retry, `Mod+G and back keeps both hints open and the half-typed retry (${await hints()} hints, ${JSON.stringify(await box())})`);

	await typeInto(" tax saving");
	await page.click('[data-testid="card-submit"]');
	await phase("wrong-again");
	await settled(chatId);
	const submissions = (await api(base, `/api/chats/${chatId}`)).messages.filter((m) => m.customType === "plugin-problem-submission").map((m) => m.details.submission);
	t.ok(JSON.stringify(submissions) === JSON.stringify([{ answer: `${half} $10`, hints: 0 }, { answer: `${retry} tax saving`, hints: 2 }]), `the chat file holds both answers, the retry with the two hints opened (${JSON.stringify(submissions)})`);
	await openRow("test session. ask a few questions");
	await openRow("Accounting");
	await page.waitForSelector('[data-testid="practice-card"][data-phase="wrong-again"]', { timeout: 90000 });
	const shown = await page.evaluate(() => document.querySelector('[data-testid="practice-card"]').dataset.card);
	await t.shot("c5-back-after-the-last-try");
	t.ok(shown === cardId && (await box()) === null && (await text(page)).includes(first.modelAnswer), "coming back after the last try shows the same card with its model answer and no answer box");
	const recordFile = path.join(dataDir, "core-plugin-data", "ib", "practice-record.jsonl");
	t.ok(fs.readFileSync(recordFile, "utf8").includes(`"hints":2`), "the card's row in the Practice Record counts the two hints");
}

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
	const ownInstance = ["hosted", "practice-scripted", "busy-submit", "back-to-session", "load-continuation", "taught-graph", "topics", "recap", "auto-recap", "off-topic-switch", "dictation-key-terms", "bank-practice", "learn-these", "statement-flow", "deck-next", "draft-survives-leave", "practice-cards", "ways-in", "progress-line", "learn-this", "round-summary", "graph-page"];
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
