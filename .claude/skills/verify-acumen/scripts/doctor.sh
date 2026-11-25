#!/usr/bin/env bash
# Read-only: is the instance on this port ours, up, and usable? Exit 0 = worth driving.
#   scripts/doctor.sh [--port 3010]
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
parse_port "$@"
fail=0
ok() { echo "ok    $*"; }
bad() { echo "FAIL  $*"; fail=1; }

[ -f "$RUN/pid" ] && alive "$(cat "$RUN/pid")" && ok "wrapper pid $(cat "$RUN/pid") alive" || bad "no live instance recorded for port $PORT (run scripts/launch.sh)"
L="$(listener_pid "$PORT")"
if [ -z "$L" ]; then bad "nothing listening on $PORT"
else
	cwd="$(lsof -a -p "$L" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')"
	[ "$cwd" = "$ROOT" ] && ok "port $PORT owned by pid $L in this checkout" || bad "port $PORT owned by pid $L with cwd '$cwd', not this checkout"
	[ -f "$RUN/listener.pid" ] && [ "$(cat "$RUN/listener.pid")" = "$L" ] && ok "listener is the one launch.sh recorded" || bad "listener pid differs from the one recorded at launch"
fi
[ "$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$PORT/")" = 200 ] && ok "GET / 200" || bad "GET / not 200"
[ "$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$PORT/api/chats")" = 200 ] && ok "GET /api/chats 200" || bad "GET /api/chats not 200"
n="$(curl -s "http://localhost:$PORT/api/chats" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);console.log(Array.isArray(j)?j.length:(j.chats||[]).length)}catch{console.log("?")}})')"
ok "sessions visible via API: $n (golden seed = 2, empty seed = 0)"
v="$(sed -n 's/.*Next.js \([0-9.]*\).*/\1/p' "$RUN/server.log" 2>/dev/null | head -1)"; ok "Next.js ${v:-unknown}"
if [ -x "${CHROME_PATH:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}" ]; then ok "Chrome found"; else bad "Chrome not found (set CHROME_PATH)"; fi
[ -d "$ROOT/node_modules/puppeteer-core" ] && ok "puppeteer-core installed" || bad "puppeteer-core missing (npm ci)"
exit $fail
