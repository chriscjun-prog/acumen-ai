# Hosted mode

`LH_HOSTED=1` marks a per-student server run by us. The learner cannot bring their own keys, sign in with a subscription, configure a custom provider or override prompts. The server refuses those routes with 404, and the UI hides them. With the variable unset (local dev, the other features), everything stays as it was.

## Sub-features

- `hosted-routes`: `/api/keys` (any method and subpath), `/api/subscriptions`, `/api/custom-provider` and `/api/settings/prompts` answer 404. `/api/chats` still answers 200.
- `hosted-home`: no "Add a provider key" pill. Practice on a Topic card with no model opens a dialog titled "Tutor unavailable" that says "The tutor isn't available right now. Please try again later.", with no key entry or sign-in, and no session is created.
- `hosted-settings`: no Providers tab; `Ctrl+,` opens on Agent; Agent has no System prompts group.

## How to get to it (user POV)

- Launch with `--hosted`, open `/`, click **Practice** on a Topic card. Press `Ctrl+,` for Settings.

## Driving it with scripts/drive.mjs

Preconditions: an instance launched with `scripts/launch.sh --port 3011 --hosted` (golden or empty seed), no key. `all` skips this feature, so run it by name:

```bash
node .claude/skills/verify-acumen/scripts/drive.mjs hosted --port 3011
```

Screenshots: `1-hosted-home.png`, `2-hosted-submit-without-model.png`, `3-hosted-settings.png`.

## Gotchas

- The launcher writes a `hosted` marker beside the scratch data dir. The feature fails if it is missing, so it never passes against a normal instance.
- Prompt overrides are also ignored at runtime in hosted mode. That needs a model turn, so it is covered by unit tests, not here.
