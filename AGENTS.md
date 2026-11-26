<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Fresh worktrees

A new worktree has no installed packages. Run `npm ci` and then `npm run plugins:setup` once, before its first typecheck, lint, test or verify run, and reuse that install for every later check. Don't rerun them while another check or a verify-acumen server is running in the same worktree: `npm ci` deletes `node_modules` before reinstalling.

# Who decides what

The owner decides the product. You decide the implementation. Check `docs/acumen/DECISIONS.md`, `docs/acumen/BUILD-PLAN.md`, `GLOSSARY.md` and `docs/adr/` first: a question they already answer is not open, so don't ask it again.

**Ask the owner** (with the ask-user-question tool, one question per call, your recommendation first) when the choice is:

- What a student sees or does: screens, flows, copy, defaults they notice.
- A new domain term, or a change to one in `GLOSSARY.md`.
- Question Bank content, or the wording of a prompt that shapes what an agent says to a student.
- Scope: adding or dropping a feature, or changing a step in the build plan.
- Something you can't undo: deleting student data, a force push, a message to someone outside the repo.

**Decide yourself**, then say what you chose and why in your report, so the owner can correct it: internal data shapes, file and module layout, library use, error handling, test design, refactors, and any choice a reviewer could reverse in a later commit. If you can settle a question by running code, run it instead of asking.

Push, merge or deploy only when the owner asks.

# Second opinion from Codex

The Codex plugin (`openai/codex-plugin-cc`) gives reviews from a model other than Claude. Before landing a PR the build plan marks as review-gated, run `/codex:adversarial-review --base main` and judge each finding on its merits. Don't enable the plugin's review gate, because it can loop and drain usage.

Codex reads this file too. When Codex works in this repo, it proves UI changes by following `.claude/skills/verify-acumen/SKILL.md` and running its scripts.

# Keep the verify skill current

When a change adds, renames or removes user-facing UI (a screen, control, route, label or `data-testid`), update `.claude/skills/verify-acumen` (its feature files and `scripts/drive.mjs`) in the same commit, then run it and report the result. Changes that touch no UI, and behavior that needs a model key, don't need it.
