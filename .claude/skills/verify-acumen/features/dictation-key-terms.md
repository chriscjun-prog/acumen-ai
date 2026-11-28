# Dictation key terms

Dictation opens its Deepgram socket from the browser, and the socket URL carries one `keyterm` parameter per term for Nova-3 keyterm prompting. A session with a Topic sends that Topic's list from `content/dictation-key-terms.json`. Mixed review, and any other session with no Topic, sends the file's `combined` list. The STT token route is not involved.

## Sub-features

- `key-terms-learn`: on `/chat/new?topic=lbo` (Learn LBO's goal box), **Dictate** opens a socket whose URL carries LBO's list in order, with `model=nova-3` and `language=en` unchanged.
- `key-terms-topic-session`: Practice on the DCF card opens a session whose chat file has `"topic": "dcf"`. **Dictate** there sends DCF's list.
- `key-terms-mixed-review`: Practice on Mixed review opens a session with no `topic`. **Dictate** there sends the combined list.
- `key-terms-reconnect`: each run's one reconnect, after the first socket fails, carries the same list.

## How to get to it (user POV)

- Open a Topic's Learn goal box or any session, and click **Dictate** in the composer's bottom bar.

## Driving it with scripts/drive.mjs

Preconditions: an instance launched with `scripts/launch.sh --port 3010 --script .claude/skills/verify-acumen/scripts/model-scripts/dictation-key-terms.json` (golden seed). `all` skips this feature, so run it by name:

```bash
node .claude/skills/verify-acumen/scripts/drive.mjs dictation-key-terms --port 3010
```

The feature starts its own Chrome, where a WebAudio tone stands in for the microphone, `/api/stt/token` is answered in the browser with a stub token (no Deepgram key exists), and `api.deepgram.com` resolves to nowhere, so nothing leaves the machine. It reads each socket URL from the DevTools network log (`Network.webSocketCreated`) and compares its `keyterm` values with `content/dictation-key-terms.json`.

Screenshots: `1-learn-lbo-goal-box.png`, `2-learn-lbo-dictated.png`, `3-dcf-practice.png`, `4-dcf-dictated.png`, `5-mixed-review.png`, `6-mixed-review-dictated.png`.

## Gotchas

- The feature uses up the script's three steps, one of them the automatic Recap of the DCF session that opening Home asks for. Relaunch before you run it again.
- Chrome's own fake microphone (`--use-fake-device-for-media-stream`) does not work here: on macOS, headless Chrome's `getUserMedia` never settles, so dictation stays on **Stop** with no socket.
- Every socket fails by design, so each **Dictate** ends on "Deepgram connection lost (1006)". That proves what the request carries, not that Deepgram accepts it or transcribes the terms better. Both need a Deepgram key and real speech.
