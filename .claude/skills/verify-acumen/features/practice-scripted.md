# Practice on the scripted model

`LH_SCRIPTED_MODEL=<script.json>` makes every model call in the server answer from a script, so a Practice session runs with no provider key. The launcher sets it with `--script`. The checked-in script is `scripts/model-scripts/practice-basic.json`. It has three steps: an opener and a `problem` call, a `conclude` call, and a recap text.

## Sub-features

- `scripted-gate`: `GET /api/models` lists `scripted` as the only keyed provider, and the composer shows no setup or "Add a provider key" pill.
- `scripted-pose`: a Practice goal typed on Home opens a new session. The script's opener and problem statement render, and the model solution stays hidden. `GET /api/chats` lists one new practice session. `GET /api/chats/:id` serves `{"provider":"scripted","id":"script"}` as its model, its chat file saves no model, and the file holds the accepted `problem` call.
- `scripted-conclude`: an answer typed in **Your thinking** and sent with **Submit thinking** brings back the script's conclude card (verdict, **Solved**, the committed solution) and the recap. The dock closes. `GET /api/chats/:id` shows the turn settled with one `conclude` call. The chat file holds the answer, the `conclude` call and the recap.
- `scripted-exhausted`: **Next problem** asks for a fourth model call. The script has none, so the reply is the text "Scripted model error: the script has no steps left." and the turn ends.

## How to get to it (user POV)

- Launch with `--script`, open `/`, switch the composer to **Practice**, type a goal and press Enter. Type in the problem dock and click **Submit thinking**. Then click **Next problem**.

## Driving it with scripts/drive.mjs

Preconditions: an instance launched with `scripts/launch.sh --port 3011 --script .claude/skills/verify-acumen/scripts/model-scripts/practice-basic.json` (golden or empty seed). `all` skips this feature, so run it by name:

```bash
node .claude/skills/verify-acumen/scripts/drive.mjs practice-scripted --port 3011
```

Screenshots: `1-home-scripted.png`, `2-problem-posed.png`, `3-answer-typed.png`, `4-concluded.png`, `5-script-exhausted.png`.

## Gotchas

- The feature uses up the script. Relaunch before you run it again.
- The launcher copies the script to `.run/instances/<port>/script.json`, and the server reads that copy. The feature reads its expected text from the same copy and fails if the copy is missing, so it never passes against a normal instance.
- Steps are shared by every model call in the server process, in order. A model call the script did not plan for takes the next step and shifts the rest. The `scripted-conclude` check "the script did not run out" catches that.
- The server refuses the switch beside `--hosted` or under `NODE_ENV=production`, and it stops on a malformed script. The log names the file and the first bad field, for example `steps[0].content[0] has unknown field(s) args`.
- Every session runs on the script, the golden seed sessions included, and its model picker shows Scripted model. Chat files keep the model they saved. A session created under the script saves none, so it runs on the strong slot once the switch is off.
- The script proves the wiring, not a real model's judgment.
