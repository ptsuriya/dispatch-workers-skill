# Optional tools

None is required. Install or configure only with the user's OK: each changes the machine or global agent config. Preflight reports what exists. **None of these was installed on the machine this was written on (2026-12-01), so every command below is from the project's README and untested here.**

## RTK (github.com/rtk-ai/rtk): shorter terminal output

- Install: `brew install rtk`. Another program is also called `rtk`: `rtk gain` must show a savings dashboard.
- Licence: the full edition includes BUSL-1.1 parts; `rtk-oss` is Apache-2.0. Check before commercial use.
- Integrate: `rtk init -g` (Claude Code), `--codex`, `--opencode` (README asks for OpenCode 1.18.29+), `--copilot`. It edits global agent config: first read existing hooks, preview with `--dry-run` if available, and ask.
- Failures: README says a failed filter returns raw output and exit codes pass through. When an error or test failure looks cut, rerun unfiltered (`rtk bypass <cmd>`) before deciding.
- Never compress twice: no `rtk` prefix when a hook already rewrites commands, and not together with context-mode.
- Without it: run the normal command, limited (`--stat`, `-q`, `| tail -n 50`).
- The runner reads worker output files directly, never through RTK.

## Serena (github.com/oraios/serena): semantic code navigation

- Needs `uv`. `uv tool install -p 3.13 serena-agent`, then `serena init`. Client setup: see the Serena docs "clients" page; avoid marketplace packages (README says they are outdated). GPL-3.0 application.
- Use for symbol search, symbol overview, references and dependency tracing in a large or unfamiliar codebase. For small files or a known line, `rg` plus a ranged read is cheaper.
- Put the found `path:line` and symbol names in the ticket so workers do not search again.

## ccusage (github.com/ccusage/ccusage): token and cost reports

- Reads local logs of many agents, including `claude`, `codex`, `opencode`, `copilot`, `gemini` subcommands. No Muse source listed.
- `npx ccusage@latest <agent> session --json`, `--since YYYY-MM-DD`, `--offline`. `npx` downloads and runs code, and the README says it sends a daily usage ping (`DO_NOT_TRACK=1` to opt out): ask first.
- Tokens come from logs and show cache creation and reads separately. Cost is computed from a price table: always label it **estimated**.
- It reports per session or day, not per ticket. Do not add its totals to `dispatch.mjs` totals: same tokens, counted twice.
- No data: say "unavailable". Never invent a number.

## context-mode (github.com/mksglu/context-mode): experimental

- Sandboxes and indexes large tool output through Claude Code hooks, including ones that deny some tool calls. Elastic License 2.0.
- It overlaps RTK and normal context management. This skill never enables it. Try it only if the user asks, in a throwaway project, with RTK off.
