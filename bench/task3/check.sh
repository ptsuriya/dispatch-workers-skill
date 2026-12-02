#!/bin/sh
# usage: check.sh <fixture>; "pass|fail <passed> <total>" = visible + hidden tests green and only src/ files changed
H=$(cd "$(dirname "$0")" && pwd)/hidden.test.mjs
cd "$1" || exit 2
changed=$(git status --porcelain -uall | grep -v '^?? .dispatch/' | sed 's/^...//' | sort | tr '\n' ' ')
cp "$H" ./hidden.test.mjs
out=$(node --test hidden.test.mjs test/ 2>&1); rm -f hidden.test.mjs
p=$(echo "$out" | sed -n 's/^ℹ pass \([0-9]*\)/\1/p'); t=$(echo "$out" | sed -n 's/^ℹ tests \([0-9]*\)/\1/p'); f=$(echo "$out" | sed -n 's/^ℹ fail \([0-9]*\)/\1/p')
ok=1; for c in $changed; do case $c in src/cart.mjs|src/coupons.mjs|src/format.mjs|src/cli.mjs) ;; *) ok=0;; esac; done
[ $ok = 1 ] && [ "$f" = "0" ] && [ "${t:-0}" -gt 0 ] && echo "pass ${p:-0} ${t:-0}" || echo "fail ${p:-0} ${t:-0}"
