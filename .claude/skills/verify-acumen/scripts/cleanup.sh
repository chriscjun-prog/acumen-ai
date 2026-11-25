#!/usr/bin/env bash
# Stop ONLY the processes launch.sh started on this port (recorded in .run/instances/<port>/pids),
# wait until they are gone, then delete the instance scratch data.
# Evidence in .run/evidence/ is never touched.   scripts/cleanup.sh [--port 3010]
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
parse_port "$@"
[ -d "$RUN" ] || { echo "nothing recorded for port $PORT"; exit 0; }
pids="$(cat "$RUN/pids" 2>/dev/null; [ -f "$RUN/pid" ] && { cat "$RUN/pid"; descendants "$(cat "$RUN/pid")" 2>/dev/null; })"
pids="$(echo "$pids" | sort -un)"
for p in $pids; do alive "$p" && kill "$p" 2>/dev/null; done
for _ in $(seq 1 15); do
	left=""; for p in $pids; do alive "$p" && left="$left $p"; done
	[ -z "$left" ] && break; sleep 1
done
for p in $left; do kill -9 "$p" 2>/dev/null; done # only pids we recorded; never by name
sleep 1
if [ -n "$(listener_pid "$PORT")" ]; then
	echo "WARN: port $PORT still has a listener ($(listener_pid "$PORT")) that was not recorded at launch; inspect before killing." >&2
	exit 1
fi
rm -rf "$RUN"
echo "cleaned port $PORT (evidence kept in $SKILL/.run/evidence)"
