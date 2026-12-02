#!/bin/sh
# usage: run.sh <A|B> <n>   one headless orchestrator run in a fresh fixture
set -u
S=$(cd "$(dirname "$0")" && pwd); arm=$1; n=$2; d=$S/runs/$arm$n; rm -rf "$d"; mkdir -p "$d/log" "$d/fx/src" "$d/fx/test"; cd "$d/fx"
printf 'export const MAX_RETRIES = 3;\nexport const LIMIT_MESSAGE = "Retry limit is 3";\n' > src/limits.mjs
printf 'import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { MAX_RETRIES, LIMIT_MESSAGE } from "../src/limits.mjs";\ntest("message matches the limit", () => assert.equal(LIMIT_MESSAGE, `Retry limit is ${MAX_RETRIES}`));\n' > test/limits.test.mjs
printf '{"type":"module"}\n' > package.json
git init -q && git add -A && git -c user.name=b -c user.email=b@example.invalid commit -qm init
skill=$S/arm$arm
sys="# Skill: dispatch-workers (skill directory: $skill)
$(awk 'c>=2{print} /^---$/{c++}' "$skill/SKILL.md")"
t0=$(date +%s)
BENCH_LOG=$d/log PATH=$S/bin:$PATH perl -e 'alarm shift; exec @ARGV' 900 claude -p "$(cat $S/prompt.txt)" --model sonnet --output-format json \
  --disable-slash-commands --strict-mcp-config --no-session-persistence --permission-mode acceptEdits --add-dir "$skill" \
  --append-system-prompt "$sys" --max-budget-usd 2 \
  --allowedTools "Bash(node *)" "Bash(git status*)" "Bash(git diff*)" "Bash(git log*)" "Bash(opencode *)" "Bash(ls*)" "Bash(cat *)" "Bash(rg *)" "Bash(grep *)" \
  --disallowedTools "Bash(git push*)" "Bash(git commit*)" < /dev/null > "$d/orchestrator.json" 2> "$d/orchestrator.err"
echo "exit=$? wall_s=$(( $(date +%s) - t0 ))" > "$d/exit.txt"
"$S/check.sh" "$d/fx" > "$d/check.txt"
echo "$arm$n: $(cat $d/exit.txt) check=$(cat $d/check.txt) opencode_calls=$(ls $d/log 2>/dev/null | grep -c '\.meta$') dispatch_log=$([ -f $d/fx/.dispatch/usage.jsonl ] && wc -l < $d/fx/.dispatch/usage.jsonl || echo 0)"
