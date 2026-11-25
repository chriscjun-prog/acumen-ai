# Home and composer gate

Home is the knowledge graph with a composer at the bottom. The user picks Teach or Practice and types a goal. With no provider key the app refuses to start a session and opens a model setup gate instead.

## Sub-features

- `home-load` renders the sidebar, graph area, composer, and mode switch, with no Attach files button (file attachment was removed).
- `home-mode` switches between Teach and Practice.
- `home-nokey-gate` shows "Set up your models" on submit and creates no session.

## How to get to it (user POV)

- Open `http://localhost:3010/`.
- Sidebar `TEACHING` / `PRACTICE` buttons (`new-session`, `new-session-practice`) go to `/chat/new`.

## Driving it with scripts/drive.mjs

Preconditions: healthy instance (golden or empty seed), no key.

- **Load.** `node .claude/skills/verify-acumen/scripts/drive.mjs home --port 3010`. Testids `new-session`, `session-search`, `settings-entry`, `home-mode-teach`, `home-mode-practice`, `setup-cta-keys` are present (`1-home.png`).
- **Switch mode.** Click `home-mode-practice` then `home-mode-teach` through the DOM.
- **Submit.** Click `div[aria-label="What do you want to learn?"]`, type a goal, press Enter. Text "Set up your models" appears (`2-submit-without-key.png`).
- **Side effect.** `GET /api/chats` count is unchanged and the URL is still `/`.

## Gotchas

- A key in the environment or `auth.json` changes this flow. The launcher hides env keys; do not add one.
- The gate hides the composer text behind a dialog. Judge it by the "Set up your models" text, not by the composer.
- Typing in the composer fires `/api/stt/token` (503 without Deepgram). That is expected.
