#!/usr/bin/env bash
# Shared by launch.sh / doctor.sh / cleanup.sh. Source it; do not run it.
SKILL="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOT="$(cd "$SKILL/../../.." && pwd)"
PORT=3010
parse_port() {
	while [ $# -gt 0 ]; do
		case "$1" in
		--port) PORT="$2"; shift 2 ;;
		--port=*) PORT="${1#--port=}"; shift ;;
		*) shift ;;
		esac
	done
	[[ "$PORT" =~ ^[0-9]+$ ]] || { echo "error: --port must be a number" >&2; exit 2; }
	case "$PORT" in
	3000 | 3001 | 3002 | 3003 | 3004)
		echo "error: ports 3000-3004 are the owner's standing assignments; use another (default 3010)" >&2
		exit 2 ;;
	esac
	RUN="$SKILL/.run/instances/$PORT"
}
alive() { [ -n "${1:-}" ] && kill -0 "$1" 2>/dev/null; }
listener_pid() { lsof -ti "tcp:$1" -sTCP:LISTEN 2>/dev/null | head -1; }
# every descendant pid of $1 (not $1 itself)
descendants() {
	local c
	for c in $(pgrep -P "$1" 2>/dev/null); do echo "$c"; descendants "$c"; done
}
