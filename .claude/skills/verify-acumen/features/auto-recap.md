# Automatic Recap

This covers Practice sessions without cards (the golden seed has no bank). A card session left open gets its round summary from code instead, with no model call; see [round-summary](./round-summary.md).

A Practice session left open gets its Recap with no click, the next time the learner opens Home or starts a session. There is no idle timer and no server stop hook. A session counts as left open when it is a Practice session with at least one completed reply (one that errored or was aborted does not count), has not ended, and has no turn running. Opening Home writes the Recap of each one: Home posts `/api/home/opened` each time it shows, so a browser Back to Home counts too. Starting a session writes the Recap of each one except the new session. One background model call per session lists its Ideas through `write_recap`'s schema, with no retests: a miss whose retest never happened is recorded as missed.

The session stays open. A learner who only glanced at Home goes back and keeps working. The Recap records the last reply it covers (`leftOpenThrough`). The next time the session is left it is rewritten once if more was answered, and not at all otherwise. End session writes its own Recap over it and ends the session; only End session ends a Practice session. A turn that starts in the session cancels a Recap still being written. A failed call is tried again on the next Home open or session start. Learn sessions are never Recapped this way.

## Sub-features

- `auto-recap-second-window`: a Learn session on Accounting with the scripted Prober reply, then Practice on Accounting with a half-typed answer in **Your thinking**. Nothing is written while the learner stays. Home opened in a second window writes one Recap for the session, dated today, through its last reply, with no Idea yet. After 4 s the first window still has End session, Your thinking and the half-typed answer, and the chat file has no `endedAt`. Reloading Home in the second window rewrites nothing (the record is byte-identical).
- `auto-recap-back`: the learner finishes the answer (an execution slip, retest owed), then presses browser Back to Home. The Recap is rewritten once through the new reply: the proposition `n_465398b5356a` missed and back in 1 day, a careless slip back in 3. The session is still open.
- `auto-recap-mod-g`: back in the session from the sidebar row, **Next problem** poses a second problem. With a half-typed answer, Mod+G rewrites the Recap through the new problem. Reloading Home with nothing more answered leaves the record byte-identical.
- `auto-recap-end`: back in the session from the sidebar, End session writes its own Recap over the left-open one (no `leftOpenThrough`) and ends the session. Home afterwards leaves it byte-identical. The Learn session, also left open, has no `endedAt` and no Recap.
- `auto-recap-start`: a second Practice session is answered and concluded, then **+ Teaching** in the sidebar starts a Learn session. The record keeps End session's Recap unchanged and gains one for the second Practice session (a structural miss, Learn next). Both the second Practice session and the new Learn session stay open, and the Learn session gets the script's last Prober reply.

## How to get to it (user POV)

- Open `/`, click **Practice** on Accounting, type in **Your thinking**, then open Home in another window, press browser Back, or press Mod+G. Go back to the session from the sidebar and keep working.

## Driving it with scripts/drive.mjs

Preconditions: an instance launched with the auto-recap script (golden seed, for the proposition):

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --script .claude/skills/verify-acumen/scripts/model-scripts/auto-recap.json
node .claude/skills/verify-acumen/scripts/drive.mjs auto-recap --port 3011
.claude/skills/verify-acumen/scripts/cleanup.sh --port 3011
```

`all` skips this feature.

Screenshots: `1-mid-problem-half-typed.png`, `2-first-window-after-second-opened-home.png`, `3-back-to-home.png`, `4-home-after-mod-g.png`, `5-back-in-session.png`, `6-end-session.png`, `7-second-practice-left-open.png`, `8-new-session-started.png`.

## Gotchas

- The feature uses the script's 15 steps in order: the Prober reply; the problem, a Recap, conclude and closing words, a Recap, the next problem, a Recap, End session's Recap and closing line; the second problem with its conclude, closing words and Recap; the second Prober reply. Relaunch before you run it again.
- The feature goes back to a session through the sidebar row, not browser Back. Browser Back to a session that was started from Home shows an empty "New session" page until a reload, with or without a Recap in between. That is a chat page problem, not this feature's.
- A half-typed answer survives Home opened in another window. In one window, leaving the session unmounts its view and the draft goes with it; the run prints this as a `NOTE` line.
- The golden seed's Practice session is left open too, so every Home open tries its Recap. Its last turn ran on a provider with no key here, so the call fails, the session stays open, and no script step is used. The server log shows `[ib] auto-Recap for chat_mv293wv5_10656952 failed`.
- The script lists the Recap's Ideas itself, so the run proves the triggers and the write path, not a real model's sorting.
