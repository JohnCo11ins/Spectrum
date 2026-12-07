#!/usr/bin/env bash
# Spectrum server admin commands. Usage:
#   ADMIN_TOKEN=... ./admin.sh players
#   ./admin.sh say "Map change in 2 minutes"
#   ./admin.sh kick <player id> [reason]
#   ./admin.sh ban <player id> <minutes> [reason]
#   ./admin.sh map <map id>
# SERVER defaults to http://localhost:7777.
set -euo pipefail
SERVER="${SERVER:-http://localhost:7777}"
: "${ADMIN_TOKEN:?set ADMIN_TOKEN (the same value as in server.env)}"
call() {
  curl -sS -X "$1" "$SERVER/admin/$2" \
    -H "Authorization: Bearer $ADMIN_TOKEN" -H 'content-type: application/json' \
    ${3:+--data "$3"}
  echo
}
json() { node -e 'process.stdout.write(JSON.stringify(Object.fromEntries(process.argv.slice(1).map((a) => a.split(/=(.*)/s).slice(0, 2)))))' "$@"; }
case "${1:-}" in
  players) call GET players ;;
  say) call POST say "$(json "text=${2:?text}")" ;;
  kick) call POST kick "$(json "id=${2:?player id}" "reason=${3:-}")" ;;
  ban) call POST ban "$(json "id=${2:?player id}" "minutes=${3:?minutes}" "reason=${4:-}")" ;;
  map) call POST map "$(json "map=${2:?map id}")" ;;
  *) sed -n '2,8p' "$0"; exit 1 ;;
esac
