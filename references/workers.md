# Worker CLIs

Prefer `scripts/dispatch.mjs` (adapters in `scripts/adapters.mjs`): it sends the prompt safely, closes stdin, applies the timeout and reads usage. Use the raw commands only for something the runner does not cover. Flags change between versions: preflight checks the ones the adapters need.

## Verified on 2026-12-01 (macOS, one machine)

| Worker | Version | read | edit | Usage reported | Dollar cost |
|---|---|---|---|---|---|
| codex | 0.144.6 | ok | ok | tokens, cached | no |
| opencode | 1.18.25 | ok | ok | tokens, cache | CLI estimate |
| claude | 2.1.220 | ok | ok | tokens, cache | CLI estimate |
| muse | 1.4.25 | ok | **not run** | tokens, cached, quota % | no |
| copilot | 1.0.117 | ok | **not run** | tokens, cache, premium requests | no |
| agy (Antigravity CLI) | 1.5.18 to 1.5.21 | ok | ok, file edits only; shell commands need `--allow 'command(<target>)'` | tokens, cache | no |
| gemini | 0.50.0 | **failed**: `IneligibleTierError`, Google moved individual accounts to Antigravity (`agy`); no adapter | | | |

## What the adapters send

| Worker | read | edit |
|---|---|---|
| codex | `--sandbox read-only` | `--sandbox workspace-write`; `--network` adds sandbox network (needed for a local DB) |
| opencode | `--agent plan` | default agent permissions, never `--auto` |
| claude | `--tools Read,Grep,Glob` | `--permission-mode acceptEdits`, push/commit/ssh denied; other shell commands are not approved headless |
| muse | `--disable-write --disable-shell` | `--disable-approval` (sandbox stays on) |
| copilot | write and shell denied | `--allow-tool=write` plus your `--allow 'shell(npm)'`; push, commit, ssh, rm denied |
| agy | `--mode plan` | `--mode accept-edits`; shell commands denied unless `--allow 'command(node)'` (written into session-only `--settings`). Never `--dangerously-skip-permissions` |

muse and copilot edits need `--allow-unattended`: **get the user's OK first**. Never use a flag that drops a sandbox (`--yolo`, `--dangerously-*`, `--disable-sandbox`, `--allow-all`) without the user saying yes in chat; if a safety classifier blocks a flag, stop and ask (`lessons.md`). Read-only is enforced by each CLI to a different degree; the runner flags any file change in a read ticket.

## Models

- codex on a ChatGPT login: `gpt-5.6-sol` (hard), `gpt-5.6-terra` (normal), `gpt-5.6-luna` (small); other slugs returned HTTP 400.
- opencode: `-m provider/model`, list with `opencode models`. Prefixes seen: `opencode/`, `opencode-go/`, `openrouter/`, `openai/`, `deepseek/`, `zai/`, `byteplus/`, `meta/`. Free list: `free-models.md`.
- Paid OpenRouter ids (kimi, qwen3-coder, deepseek-v4-pro, minimax, glm) spend the user's credit and can return `Key limit exceeded` or `API key has expired`; `opencode-go/*` needs a purchase.
- muse: `muse exec --list-models`. The default seen was `muse-spark-1.3-contributor`. Check what "contributor" means for your data before sending private code, or pass `--model muse-spark-1.3`.
- claude: aliases such as `haiku`, `sonnet`, `opus`.
- agy: `agy models` (seen: `gemini-4-hydrogen-low|medium|high|xhigh`). Plan mode may write a plan file under `~/.gemini/antigravity-cli/`, outside the repository. The CLI updated itself between runs.

## Resume instead of starting over

From `--help`, not exercised by the runner: `codex exec resume <id>`, `opencode run -s <id>`, `claude -p -r <id>`, `muse resume <ref>`, `copilot --resume=<id>`, `agy --conversation <id>`. The session id is in `raw.txt`. Record usage of such a run with `dispatch.mjs record`.

## Other workers

- **Subagents of your own harness**: use the harness tool, give the same ticket file and report format (`contract.md`), then `dispatch.mjs record` their usage.
- **Open Design** (desktop app 0.27.2 found here): no CLI invocation verified. Write the UI ticket, ask the user to run it in the app, verify the exported files.
- **Local models**: `ollama` installed here with no model pulled. codex lists `--oss --local-provider ollama`; untested.
- **OpenRouter / OpenCode Go**: through `opencode -m`.

## Traps (raw commands)

- Prompt from a file (heredoc `<<'EOF'`), never inside double quotes: the shell expands backticks and `$(...)`.
- Redirect stdin from `/dev/null` (codex waits forever otherwise) and output to a file.
- Run from the project root; a wrong directory gives "+0 -0" with no error.
- Some CLIs exit 0 with an empty answer. Probe with `Reply with exactly: PONG` before blaming a worker.
- Quota can run out mid-task and leave only the echoed prompt. Truncated = failed.
- muse and codex sandboxes cannot reach a local database without network: run DB tests yourself or use codex `--network`.
- copilot quota is small: small jobs only. The CLI may update itself between runs.
- Workers do not commit. You do.
- `opencode` and `copilot` take the prompt as a process argument, visible to other local processes.
- Windows: the runner starts CLIs without a shell, so npm `.cmd` shims may not start. Untested.
