# Automatic Recap

A Practice session left open gets its Recap with no click, the next time the learner opens Home or starts a session. There is no idle timer and no server stop hook. A session counts as left open when it is a Practice session with at least one answered turn, has not ended, and has no turn running. Opening Home writes the Recap of each one. Starting a session writes the Recap of each one except the new session. One background model call per session lists its Ideas through `write_recap`, the same write-once tool End session uses, with no retests: a miss whose retest never happened is recorded as missed. The session ends and the transcript does not change. A turn that starts in the session cancels a Recap still being written. A failed call is tried again on the next Home open or session start. Learn sessions are never Recapped this way.

## Sub-features

- `auto-recap-home`: a Learn session on Accounting with the scripted Prober reply, then Practice on Accounting with an answer and the scripted conclude (an execution slip with a retest owed). While the learner stays in the session nothing is written. Mod+G back to Home writes one Recap for the session, dated today: the proposition `n_465398b5356a` missed and back in 1 day, a careless slip back in 3. The chat file has `endedAt` and no new messages. Reopened, the session shows "This session has ended." with no End session and no composer. A later `end` input gets 403 and the record stays byte-identical.
- `auto-recap-learn`: the Learn session, also left open, has no `endedAt` and no Recap.
- `auto-recap-start`: a second Practice session is answered and concluded, then **+ Teaching** in the sidebar starts a Learn session. The record keeps the first Recap unchanged and gains one for the second Practice session (a structural miss, Learn next). Its chat file has `endedAt`. The new Learn session stays open and gets the script's last Prober reply.

## How to get to it (user POV)

- Open `/`, click **Learn** on Accounting and press Enter on the empty goal. Go Home, click **Practice** on Accounting, answer in **Your thinking**, click **Submit thinking**, then go back to Home without pressing End session.

## Driving it with scripts/drive.mjs

Preconditions: an instance launched with the auto-recap script (golden seed, for the proposition):

```bash
.claude/skills/verify-acumen/scripts/launch.sh --port 3011 --script .claude/skills/verify-acumen/scripts/model-scripts/auto-recap.json
node .claude/skills/verify-acumen/scripts/drive.mjs auto-recap --port 3011
.claude/skills/verify-acumen/scripts/cleanup.sh --port 3011
```

`all` skips this feature.

Screenshots: `1-practice-left-open.png`, `2-home-after-leaving.png`, `3-left-session-ended.png`, `4-second-practice-left-open.png`, `5-new-session-started.png`.

## Gotchas

- The feature uses the script's ten steps: the Prober reply, two problems with their conclude and closing words, one `write_recap` reply for each automatic Recap, and the second Prober reply. Relaunch before you run it again.
- The golden seed's Practice session is left open too, so every Home open tries its Recap. Its last turn ran on a provider with no key here, so the call fails, the session stays open, and no script step is used. The server log shows `[ib] auto-Recap for chat_mv293wv5_10656952 failed`.
- The script lists the Recap's Ideas itself, so the run proves the trigger and the write-once path, not a real model's sorting.
