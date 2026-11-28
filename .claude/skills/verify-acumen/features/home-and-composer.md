# Home and setup gate

Home is the knowledge graph with the Topic cards docked at the bottom: one card per Topic with Learn and Practice, then Mixed review. There is no free-form goal box on Home. With no provider key, Practice refuses to start a session and opens a model setup gate instead.

## Sub-features

- `home-load` renders the sidebar, graph area and Topic cards, with no Attach files button (file attachment was removed) and no free-form goal box.
- `home-nokey-gate` shows "Set up your models" when Practice is clicked on a card, and creates no session.

## How to get to it (user POV)

- Open `http://localhost:3010/`.
- Sidebar `TEACHING` / `PRACTICE` buttons (`new-session`, `new-session-practice`) go to `/chat/new`.

## Driving it with scripts/drive.mjs

Preconditions: healthy instance (golden or empty seed), no key.

- **Load.** `node .claude/skills/verify-acumen/scripts/drive.mjs home --port 3010`. Testids `new-session`, `session-search`, `settings-entry`, `topic-cards`, `topic-learn-accounting`, `topic-practice-accounting`, `mixed-review-practice`, `setup-cta-keys` are present (`1-home.png`).
- **Practice.** Click `topic-practice-accounting`. Text "Set up your models" appears (`2-submit-without-key.png`).
- **Side effect.** `GET /api/chats` count is unchanged and the URL is still `/`.

## Gotchas

- A key in the environment or `auth.json` changes this flow. The launcher hides env keys; do not add one.
- The gate covers the cards with a dialog. Judge it by the "Set up your models" text.
- Learn is a link to `/chat/new?topic=<id>`, so it reaches the goal box with no key. The draft view's own gate refuses the send. The `topics` feature drives Learn on the scripted model.
