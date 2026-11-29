# No automatic Recap

The model-called Recap is gone. A Practice session without cards (the golden seed has no bank, so the model poses its problems) gets nothing written when it is left open. Its End session asks the tutor to wrap up, as LearnHarness does, and writes nothing either. A card session left open gets its round summary from code instead; see [round-summary](./round-summary.md).

## Sub-features

- `left-open-second-window`: a Learn session on Accounting with the scripted Prober reply, then Practice on Accounting with a half-typed answer in **Your thinking**. Home opened in a second window writes no Recap, makes no model call and leaves the chat file as it was. The first window keeps End session, Your thinking and the half-typed answer. The server log has no `auto-Recap` line.
- `left-open-back-and-mod-g`: the learner finishes the answer and gets the script's conclude, which proves no model call came first. Browser Back to Home, then the sidebar row and Mod+G, write nothing, and the session stays open.
- `left-open-start`: **+ Teaching** in the sidebar starts a Learn session, which gets the script's last Prober reply. The left-open Practice and Learn sessions are still open with nothing written.
- `end-session-practice`: back in the Practice session, End session shows the End session line and the script's wrap-up, and the chat file holds the `[END SESSION]` marker. No Recap card renders, the Practice Record stays empty, and the session has no `endedAt`, because nothing else ends model-posed Practice now. The end route still refuses it with 400.
- `end-session-learn`: End session in the Learn session left open ends it at once, with no turn.

## How to get to it (user POV)

- Open `/`, click **Practice** on Accounting, type in **Your thinking**, then open Home in another window, press browser Back, or press Mod+G. Go back to the session from the sidebar and press **End session**.

## Driving it with scripts/drive.mjs

Preconditions: an instance launched with the auto-recap script (golden seed, no bank):

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --script .claude/skills/verify-acumen/scripts/model-scripts/auto-recap.json
node .claude/skills/verify-acumen/scripts/drive.mjs auto-recap --port 3011
.claude/skills/verify-acumen/scripts/cleanup.sh --port 3011
```

`all` skips this feature.

Screenshots: `1-mid-problem-half-typed.png`, `2-first-window-after-second-opened-home.png`, `3-back-to-home.png`, `4-new-session-started.png`, `5-practice-wrapped-up.png`, `6-learn-ended.png`.

## Gotchas

- The feature uses the script's six steps in order: the Prober reply, the problem, its conclude, the closing words, the second Prober reply, then End session's wrap-up. A stray model call would take a step and shift every later reply, so the replies landing where they should is the proof that nothing called the model. Relaunch before you run it again.
- The feature goes back to the Practice session through the sidebar's first row titled Accounting, which is the Practice session because it was updated last.
