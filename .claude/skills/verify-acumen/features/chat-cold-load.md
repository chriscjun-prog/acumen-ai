# Cold session load

A student who types or reloads `/chat/<id>` gets the session rendered by the server, not a 500 that the browser papers over. A client navigation from the sidebar never shows this path, because the page then renders in the browser only.

## How to get to it (user POV)

- Paste a session URL into the address bar, or reload an open session.

## Driving it with scripts/drive.mjs

Preconditions: **golden seed** (one Practice and one Learn session).

- `node .claude/skills/verify-acumen/scripts/drive.mjs chat-cold-load --port 3010`
- For each session in `GET /api/chats`, a fresh `page.goto` of `/chat/<id>` must answer 200 and render `problem-card` or `user-message` (`1-practice-session.png`, `2-teach-session.png`).
- The lines `server.log` gained during that load must hold no `⨯` error and no ` 500 in ` request line.
- No uncaught page error during the run.

## Gotchas

- `next dev` renders with React's development build, which seals every `useRef` object on the server. Code that adds a property to a ref during render fails here and nowhere else, so run this after touching `components/chat.tsx`.
