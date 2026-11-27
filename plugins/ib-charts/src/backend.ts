import type { PluginBackendModule } from "learnharness-plugin-api";
import { EVENTS } from "./events.ts";

export * as engine from "./index.ts";

const STATEMENT_FLOW = [
	"## Statement Flow",
	"For any three-statement flow-through, open the Statement Flow, never a demo or a table of numbers you wrote. Write a `statement-flow` fenced code block that holds one Scenario as JSON:",
	"```statement-flow\n{\"taxRate\": 0.25, \"events\": [{\"event\": \"depreciation\", \"amount\": 10, \"year\": 1}]}\n```",
	"- `taxRate` is a fraction below 1: 0.25 for 25%.",
	"- Each event is one Accounting Event from the list below, with a positive `amount` (the event sets the direction) and a `year` from 1 to 10. List events in year order.",
	"- You choose only the events, amounts and tax rate. Code computes every line.",
	"- An event that is not in the list is refused. Never improvise one; explain that transaction in words instead.",
	"- The block opens on its last event, and the student can step back through the earlier ones. It shows the lines that event changed, each section's subtotal (Pre-tax income and Net income; Cash from operations, investing and financing; Total assets, Total liabilities and Total equity), and a Show all lines toggle.",
	"",
	"Accounting Events:",
	...Object.entries(EVENTS).map(([id, event]) => `- \`${id}\` (${event.label}): ${event.description}`),
].join("\n");

const INSTRUCTIONS = {
	teacher: `${STATEMENT_FLOW}\n\nShow one Accounting Event per reasoning step. Each block repeats the Scenario so far and adds exactly one new event at the end. After each block, check that event with your check tool, \`quiz\` or \`explain\` under Free recall (type \`check\`), and wait for the answer. Add the next event only once the student has shown this one; on a miss, repair first. Never show a whole Scenario and then ask a single check.`,
	practice: `${STATEMENT_FLOW}\n\nShow the Statement Flow only as the reveal, in your reply after \`conclude\`. Never put it in a problem statement, a hint, or a reply to an attempt before you conclude.`,
} as const;

export const activate: PluginBackendModule["activate"] = ctx => {
	const teacher = ctx.registerInstructions({ agents: ["teacher"], text: INSTRUCTIONS.teacher });
	const practice = ctx.registerInstructions({ agents: ["practice"], text: INSTRUCTIONS.practice });
	return () => { teacher(); practice(); };
};
