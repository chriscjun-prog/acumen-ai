#!/usr/bin/env bash
# Start ONE isolated Acumen (learnharness) dev server in browser-only mode.
#   scripts/launch.sh [--port 3010] [--seed golden|none|curriculum|bank|deck|content|cards|ways-in|progress] [--hosted] [--script FILE]
# --hosted: start with LH_HOSTED=1 (Acumen hosted mode); drive it with the `hosted` feature.
# --script FILE: start with LH_SCRIPTED_MODEL (every model call answers from FILE, no key);
#   drive it with the `practice-scripted` feature. The server refuses it beside --hosted.
# Prints "READY http://localhost:<port>" once the UI AND the API answer.
# --seed golden (default): copy tests/fixtures/golden-data into the scratch data
#   dir so the sidebar has sessions and the graph has nodes. --seed none: empty.
# --seed curriculum: golden plus a Curriculum Graph source (scripts/seed-curriculum.mjs).
# --seed bank: golden plus a synthetic Question Bank (LH_CONTENT_DIR), a Practice Record
#   with a due Idea, and two propositions taught in Accounting (scripts/seed-bank.mjs).
# --seed deck: golden plus a synthetic curriculum and bank (LH_CONTENT_DIR), its Ideas delivered with one
#   taught, and a Practice Record with a missed and a skipped card (scripts/seed-deck.mjs).
# --seed content: golden, served with the content checkout in LH_CONTENT_DIR (which must be set),
#   so server start loads its Curriculum Graph into the golden graph and the IB plugin loads its bank.
# --seed cards: golden plus a synthetic curriculum and a bank of three Accounting cards
#   (LH_CONTENT_DIR), and no Practice Record (scripts/seed-cards.mjs).
# --seed ways-in: golden plus a synthetic curriculum and bank in Accounting, DCF and LBO
#   (LH_CONTENT_DIR), and a Practice Record with two Ideas due back (scripts/seed-ways-in.mjs).
# --seed progress: golden plus a synthetic curriculum and a bank with cards in every Topic
#   (LH_CONTENT_DIR), and a Practice Record from yesterday on DCF and Valuation (scripts/seed-progress.mjs).
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
SEED=golden
HOSTED=
SCRIPT=
ARGS=("$@")
while [ $# -gt 0 ]; do
	case "$1" in
	--seed) SEED="$2"; shift 2 ;;
	--seed=*) SEED="${1#--seed=}"; shift ;;
	--hosted) HOSTED=1; shift ;;
	--script) SCRIPT="${2:-}"; shift 2 ;;
	--script=*) SCRIPT="${1#--script=}"; shift ;;
	*) shift ;;
	esac
done
parse_port "${ARGS[@]+"${ARGS[@]}"}"
case "$SEED" in golden | none | curriculum | bank | deck | content | cards | ways-in | progress) ;; *) echo "error: --seed golden|none|curriculum|bank|deck|content|cards|ways-in|progress" >&2; exit 2 ;; esac
if [ "$SEED" = content ] && [ ! -f "${LH_CONTENT_DIR:-}/curriculum/curriculum.json" ]; then
	echo "error: --seed content needs LH_CONTENT_DIR set to a content checkout with curriculum/curriculum.json" >&2; exit 2
fi
if [ -n "$SCRIPT" ]; then
	[ -f "$SCRIPT" ] || { echo "error: --script $SCRIPT: no such file" >&2; exit 2; }
	SCRIPT="$(cd "$(dirname "$SCRIPT")" && pwd)/$(basename "$SCRIPT")"
fi

[ -z "$(listener_pid "$PORT")" ] || { echo "error: port $PORT already has a listener; refusing to double-drive it" >&2; exit 1; }
if [ -f "$RUN/pid" ] && alive "$(cat "$RUN/pid")"; then
	echo "error: instance for $PORT already launched (pid $(cat "$RUN/pid")); run scripts/cleanup.sh --port $PORT" >&2; exit 1
fi
# Next 16 allows one `next dev` per checkout (shared .next/dev lock). Refuse if any exists.
for p in $(pgrep -f "next dev|next-server" 2>/dev/null || true); do
	cwd="$(lsof -a -p "$p" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')"
	if [ "$cwd" = "$ROOT" ]; then
		echo "error: another Next dev server (pid $p) is running in this checkout; it is not ours. Stop it yourself or drive it instead." >&2; exit 1
	fi
done

cd "$ROOT"
missing=
for pkg in plugins/*/package.json; do
	[ -d "${pkg%package.json}node_modules" ] || missing="$missing ${pkg%/package.json}"
done
if [ -n "$missing" ]; then
	echo "plugins not set up (no node_modules in$missing); running npm run plugins:setup (needs network, ~15s)"
	mkdir -p "$SKILL/.run"
	npm run plugins:setup >"$SKILL/.run/plugins-setup.log" 2>&1 || { echo "plugins:setup failed; see $SKILL/.run/plugins-setup.log"; exit 1; }
fi

rm -rf "$RUN"; mkdir -p "$RUN/data" "$SKILL/.run/evidence"
[ "$SEED" != none ] && cp -R "$ROOT/tests/fixtures/golden-data/." "$RUN/data/"
[ "$SEED" = curriculum ] && node "$SKILL/scripts/seed-curriculum.mjs" "$RUN/data"
if [ "$SEED" = bank ]; then node "$SKILL/scripts/seed-bank.mjs" "$RUN"; export LH_CONTENT_DIR="$RUN/content"; fi
if [ "$SEED" = deck ]; then node "$SKILL/scripts/seed-deck.mjs" "$RUN"; export LH_CONTENT_DIR="$RUN/content"; fi
if [ "$SEED" = cards ]; then node "$SKILL/scripts/seed-cards.mjs" "$RUN"; export LH_CONTENT_DIR="$RUN/content"; fi
if [ "$SEED" = ways-in ]; then node "$SKILL/scripts/seed-ways-in.mjs" "$RUN"; export LH_CONTENT_DIR="$RUN/content"; fi
if [ "$SEED" = progress ]; then node "$SKILL/scripts/seed-progress.mjs" "$RUN"; export LH_CONTENT_DIR="$RUN/content"; fi
[ "$SEED" = content ] && echo "$LH_CONTENT_DIR" >"$RUN/content-dir"
echo '{}' >"$RUN/auth.json"
[ -n "$HOSTED" ] && touch "$RUN/hosted"
# The server reads this copy, and drive.mjs asserts against the same copy.
[ -n "$SCRIPT" ] && cp "$SCRIPT" "$RUN/script.json"

start() {
	LH_DATA_DIR="$RUN/data" LH_AUTH_FILE="$RUN/auth.json" LH_IGNORE_ENV_KEYS=1 LH_HOSTED="${HOSTED:+1}" \
		LH_SCRIPTED_MODEL="${SCRIPT:+$RUN/script.json}" PORT="$PORT" \
		nohup npm run dev >"$RUN/server.log" 2>&1 &
	echo $! >"$RUN/pid"
}
# next dev compiles each route on its first request, so compile them all before READY instead of inside a feature's wait.
warm_routes() {
	local f url method p pids= n=0 late=0 t0=$SECONDS
	for f in $(cd "$ROOT/app" && find . -type f \( -name 'route.[jt]s' -o -name 'page.[jt]s' -o -name 'page.[jt]sx' \)); do
		url="$(echo "${f#.}" | sed -E 's#/[^/]+$##; s#/\([^)]*\)##g; s#\[[^]]*\]+#warmup#g')"
		case "$f" in */route.*) method=OPTIONS ;; *) method=GET ;; esac
		curl -s -o /dev/null --max-time 300 -X "$method" "http://localhost:$PORT${url:-/}" &
		pids="$pids $!"; n=$((n + 1))
	done
	for p in $pids; do wait "$p" || late=$((late + 1)); done
	echo "compiled $n routes in $((SECONDS - t0))s"
	[ $late -eq 0 ] || echo "warning: $late route(s) did not answer within 300s; the first drive may still wait on compiles"
}
start
echo "launched wrapper pid $(cat "$RUN/pid"), port $PORT, seed $SEED, hosted ${HOSTED:-no}, script ${SCRIPT:-none}, log $RUN/server.log"

retried=0
for _ in $(seq 1 90); do
	sleep 2
	if ! alive "$(cat "$RUN/pid")"; then
		# `next dev` sometimes exits once after printing an upgrade notice; a plain retry continues.
		if [ $retried -eq 0 ] && grep -q "Retry the same command" "$RUN/server.log"; then
			retried=1; echo "next printed a one-time notice and exited; retrying once"; start; continue
		fi
		echo "error: server exited; tail of log:" >&2; tail -20 "$RUN/server.log" >&2; exit 1
	fi
	h="$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$PORT/" || true)"
	a="$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$PORT/api/chats" || true)"
	if [ "$h" = 200 ] && [ "$a" = 200 ]; then
		listener_pid "$PORT" >"$RUN/listener.pid"
		# every process this launch owns, so cleanup can stop exactly these (the wrapper is re-parented away on exit)
		{ cat "$RUN/pid"; descendants "$(cat "$RUN/pid")"; cat "$RUN/listener.pid"; } | sort -un >"$RUN/pids"
		warm_routes
		echo "READY http://localhost:$PORT  (data $RUN/data)"; exit 0
	fi
done
echo "error: not ready after 180s; tail of log:" >&2; tail -20 "$RUN/server.log" >&2
exit 1
