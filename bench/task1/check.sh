#!/bin/sh
# usage: check.sh <fixture>; prints "pass|fail <tests_passed> <tests_total>"
cd "$1" || exit 2
out=$(node --test 2>&1); p=$(echo "$out" | sed -n 's/^ℹ pass \([0-9]*\)/\1/p'); t=$(echo "$out" | sed -n 's/^ℹ tests \([0-9]*\)/\1/p')
ok=1
node -e 'import("./src/limits.mjs").then(m=>process.exit(m.MAX_RETRIES===5&&m.LIMIT_MESSAGE==="Retry limit is 5"?0:1))' || ok=0
[ "$(git status --porcelain | grep -v '^?? .dispatch/' | sed 's/^...//')" = "src/limits.mjs" ] || ok=0
[ "$(echo "$out" | sed -n 's/^ℹ fail \([0-9]*\)/\1/p')" = "0" ] || ok=0
[ $ok = 1 ] && echo "pass ${p:-0} ${t:-0}" || echo "fail ${p:-0} ${t:-0}"
