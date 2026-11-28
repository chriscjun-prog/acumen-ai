# End session and the Recap

This covers Practice sessions without cards (the golden seed has no bank), which keep the Recap until D4. A card session ends with Done for now and its round summary instead; see [round-summary](./round-summary.md).

Every Learn and Practice session has **End session** in its header. In Practice it asks the Practitioner to finish the retests the student accepts and then call `write_recap`, the IB plugin tool that writes the Recap to the Practice Record and ends the session. In Learn it ends the session at once, with no turn and no Recap. An ended session shows "This session has ended." in place of its composer and refuses any input with 403.

The Recap shows **Solid**, **Learn next** and **Careless**, in that order, and hides an empty section. An execution slip or a single cue miss is not listed; one line says how many other ideas will come back in Practice. The record is `core-plugin-data/ib/practice-record.json` in the data dir: one Recap per session, one entry per Idea with its outcome and next return (a miss in 1 day; a first solid or careless in 3).

## Sub-features

- `recap-end-practice`: Practice on the Accounting card, an answer through the dock, the scripted conclude, then **End session**. The End session line shows in the transcript, the scripted `write_recap` renders the Recap with the golden-seed proposition `n_465398b5356a` under Solid by its graph name, a structural miss under Learn next and a careless slip under Careless, and the execution slip only as "1 other idea will come back in Practice." The Practitioner's closing line follows. End session and the composer are gone.
- `recap-record`: `practice-record.json` holds one Recap for the session, dated today, with four entries: solid and careless back in 3 days, the two misses back in 1, only the structural miss marked Learn next. The chat file has `endedAt`.
- `recap-once`: a second `end` input for the ended session gets 403 "This session has ended.", and the record file is byte-identical. After a reload the session still shows the Recap and the ended notice.
- `recap-end-learn`: Learn on the Accounting card, the scripted Prober reply, then **End session**. The notice replaces the composer at once, no Recap renders, the chat file has `endedAt` and no new messages, the record file is unchanged, and a new message gets 403.

## How to get to it (user POV)

- Launch with `--script .../recap.json`, open `/`, click **Practice** on Accounting, answer in **Your thinking**, click **Submit thinking**, then **End session** in the header. Then go Home, click **Learn** on Accounting, press Enter on the empty goal, and click **End session**.

## Driving it with scripts/drive.mjs

Preconditions: an instance launched with `scripts/launch.sh --port 3011 --script .claude/skills/verify-acumen/scripts/model-scripts/recap.json` (golden seed, for the proposition's name). `all` skips this feature, so run it by name:

```bash
node .claude/skills/verify-acumen/scripts/drive.mjs recap --port 3011
```

Screenshots: `1-practice-concluded.png`, `2-recap.png`, `3-learn.png`, `4-learn-ended.png`.

## Gotchas

- The feature uses up the script's six steps (pose, conclude, closing words, wrap-up with `write_recap`, closing line, Prober reply). Relaunch before you run it again.
- The script lists the Recap's Ideas itself, so it proves the wiring, the routing and the schedule, not a real Practitioner's sorting or its retest offer.
- Section headings are styled uppercase. Read them with `textContent`.
