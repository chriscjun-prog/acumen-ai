# Automatic Recap

A Practice session left idle gets its Recap with no click. The IB plugin starts a timer when a Practice turn settles and cancels it when any turn starts. When it fires, one background model call lists the session's Ideas through `write_recap`, the same write-once tool End session uses, with no retests: a miss whose retest never happened is recorded as missed. The session ends, and an open page shows "This session has ended." with no reload. The transcript does not change. Learn sessions are never Recapped this way. When the server stops on SIGTERM or SIGINT, it first writes the Recap of every Practice session still waiting on its timer, then stops. The timeout is 30 minutes; `LH_AUTO_RECAP_IDLE_SECONDS` overrides it, and the server log names it at startup.

## Sub-features

- `auto-recap-idle`: a Learn session on Accounting with the scripted Prober reply, then Practice on Accounting with an answer and the scripted conclude (an execution slip with a retest owed). Nothing is clicked. After the timeout the open page shows the ended notice, and End session and the composer are gone. `practice-record.json` holds one Recap for the session, dated today: the proposition `n_465398b5356a` missed and back in 1 day, a careless slip back in 3. The chat file has `endedAt` and no new messages. A later `end` input gets 403 and the record stays byte-identical.
- `auto-recap-learn`: the Learn session, idle longer than the timeout, has no `endedAt` and no Recap.
- `auto-recap-stop`: a second Practice session is answered and concluded, then the feature sends SIGTERM to the instance's recorded pids, as `cleanup.sh` does. After the processes exit, the record keeps the first Recap unchanged and holds a second for the pending session (a structural miss, Learn next), its chat file has `endedAt`, and the server log shows `[server-stop] running 1 task(s) before the server stops` and the auto-Recap line.

## How to get to it (user POV)

- Open `/`, click **Learn** on Accounting and press Enter on the empty goal. Go Home, click **Practice** on Accounting, answer in **Your thinking**, click **Submit thinking**, and leave the page alone for the timeout.

## Driving it with scripts/drive.mjs

Preconditions: an instance launched with a short timeout and the auto-recap script (golden seed, for the proposition):

```bash
LH_AUTO_RECAP_IDLE_SECONDS=15 .claude/skills/verify-acumen/scripts/launch.sh --port 3011 --script .claude/skills/verify-acumen/scripts/model-scripts/auto-recap.json
node .claude/skills/verify-acumen/scripts/drive.mjs auto-recap --port 3011
.claude/skills/verify-acumen/scripts/cleanup.sh --port 3011
```

`all` skips this feature. It stops the instance itself, so run `cleanup.sh` after it to delete the scratch data.

Screenshots: `1-practice-left-idle.png`, `2-ended-while-idle.png`, `3-practice-pending-at-stop.png`.

## Gotchas

- The feature uses the script's nine steps: the Prober reply, two problems with their conclude and closing words, and one `write_recap` reply for each automatic Recap. Relaunch before you run it again.
- The script lists the Recap's Ideas itself, so the run proves the timer, the stop hook and the write-once path, not a real model's sorting.
- `npm run dev` sets `NEXT_EXIT_TIMEOUT_MS` so the `next dev` parent waits for its child to finish the stop hook instead of killing it after 100 ms.
