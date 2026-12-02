#!/bin/sh
# usage: run.sh <A|B> <n>   one headless orchestrator run in a fresh fixture
set -u
S=$(cd "$(dirname "$0")" && pwd); arm=$1; n=$2; d=$S/runs/$arm$n; rm -rf "$d"; mkdir -p "$d/log" "$d/fx"; cp -R "$S/fixture/." "$d/fx/"; cd "$d/fx"
git init -q && git add -A && git -c user.name=b -c user.email=b@example.invalid commit -qm init
# the new skill's runner reads its worker list from the project config (one-time setup, not part of the ticket)
if [ "$arm" = D ]; then mkdir -p .dispatch && printf '{"roster":["opencode:opencode/big-pickle"]}\n' > .dispatch/config.json; fi
skill=$S/arm$arm; promptfile=$S/prompt.txt; sysarg=1
if [ "$arm" = C ]; then skill=$S/armB; promptfile=$S/prompt-c.txt; sysarg=0; fi
sys="# Skill: dispatch-workers (skill directory: $skill)
$(awk 'c>=2{print} /^---$/{c++}' "$skill/SKILL.md")"
[ $sysarg = 1 ] && SYS_ARG=1 || SYS_ARG=
t0=$(date +%s)
BENCH_LOG=$d/log PATH=$S/bin:$PATH perl -e 'alarm shift; exec @ARGV' 900 claude -p "$(cat $promptfile)" --model sonnet --output-format json \
  --disable-slash-commands --strict-mcp-config --no-session-persistence --permission-mode acceptEdits --add-dir "$skill" --add-dir /private/tmp/claude-501 \
  ${SYS_ARG:+--append-system-prompt "$sys"} --max-budget-usd 2 \
  --allowedTools "Bash(node *)" "Bash(git status*)" "Bash(git diff*)" "Bash(git log*)" "Bash(opencode *)" "Bash(ls*)" "Bash(cat *)" "Bash(git worktree *)" "Bash(cp *)" "Bash(mkdir *)" "Bash(printf *)" "Bash(echo *)" "Bash(chmod *)" "Bash(wc *)" "Bash(rg *)" "Bash(grep *)" \
  --disallowedTools "Bash(git push*)" "Bash(git commit*)" < /dev/null > "$d/orchestrator.json" 2> "$d/orchestrator.err"
echo "exit=$? wall_s=$(( $(date +%s) - t0 ))" > "$d/exit.txt"
"$S/check.sh" "$d/fx" > "$d/check.txt"
echo "$arm$n: $(cat $d/exit.txt) check=$(cat $d/check.txt) opencode_calls=$(ls $d/log 2>/dev/null | grep -c '\.meta$') dispatch_log=$([ -f $d/fx/.dispatch/usage.jsonl ] && wc -l < $d/fx/.dispatch/usage.jsonl || echo 0)"
