#!/bin/sh
# usage: check.sh <fixture>; prints "pass|fail <tests_passed> <tests_total>" (visible + hidden tests)
H=$(cd "$(dirname "$0")" && pwd)/hidden.test.mjs
cd "$1" || exit 2
changed=$(git status --porcelain | grep -v '^?? .dispatch/' | sed 's/^...//')
cp "$H" ./hidden.test.mjs
out=$(node --test hidden.test.mjs test/duration.test.mjs 2>&1); rm -f hidden.test.mjs
p=$(echo "$out" | sed -n 's/^ℹ pass \([0-9]*\)/\1/p'); t=$(echo "$out" | sed -n 's/^ℹ tests \([0-9]*\)/\1/p'); f=$(echo "$out" | sed -n 's/^ℹ fail \([0-9]*\)/\1/p')
[ "$changed" = "src/duration.mjs" ] && [ "$f" = "0" ] && [ "${t:-0}" -gt 0 ] && echo "pass ${p:-0} ${t:-0}" || echo "fail ${p:-0} ${t:-0}"
