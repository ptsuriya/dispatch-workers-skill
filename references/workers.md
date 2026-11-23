# Worker CLIs

Flags change between versions. Run `<cli> --help` once before the first dispatch and
adjust. Every worker is optional; `scripts/preflight.mjs` tells you which ones exist.

## Rules that apply to all of them

- Write the prompt to a file (heredoc with a quoted delimiter, `<<'EOF'`), then pass it as
  `"$(cat prompt.md)"` or `--prompt-file`. A prompt inside double quotes gets mangled by the shell
  (backticks and `$(...)` are expanded).
- Redirect stdin from `/dev/null`, otherwise some CLIs hang waiting for input.
- Redirect output to a file (`> out.txt 2>&1`) and read the file. Check it is not empty.
- Run from the repository root of the project being changed. A wrong working directory can
  produce "+0 -0" results with no error.
- Workers usually cannot or should not commit. The orchestrator commits.
- Quota can run out mid-task and leave only the echoed prompt behind. Treat a truncated report as failed.

## Typical invocations

| CLI | Typical form |
|---|---|
| muse | `muse exec --workspace "$PWD" --prompt-file prompt.md < /dev/null > out.txt 2>&1` |
| codex | `codex exec "$(cat prompt.md)" < /dev/null > out.txt 2>&1` |
| copilot | `copilot -p "$(cat prompt.md)" < /dev/null > out.txt 2>&1` |
| opencode | `opencode run "$(cat prompt.md)" < /dev/null > out.txt 2>&1` |

## Sanity check before blaming a worker

Send `Reply with exactly: PONG`. Some CLIs fail silently (empty answer, exit 0). A PONG
proves the CLI works before you conclude it does not.

## Free models

Free lists change often and are usually time-limited. Treat the names below as a snapshot
(2026-11-23), and check the source pages before relying on one.

### OpenCode (opencode.ai/docs/console/models/#free-models)

Select with `opencode/<model-id>`, for example `"model": "opencode/big-pickle"` in
`opencode.jsonc`, or pick one with `/models` after `/connect`. Free-tier chat models work
through OpenCode itself, not from other clients. Set `OPENCODE_DISABLE_FREE_MODELS=1` to hide them.

| Model | ID |
|---|---|
| Big Pickle | `big-pickle` |
| Tidepool Alpha Free | `tidepool-alpha-free` |
| Iceman Free | `iceman-free` |
| DeepSeek V4.1 Flash Free | `deepseek-v4.1-flash-free` |
| Beam Free | `beam-free` |
| Flint 40B Free | `flint-40b-free` |
| Hy4 flash Free | `hy4-flash-free` |
| MiMo-V2.6-Flash Free | `mimo-v2.6-flash-free` |
| Nemotron 3.5 Lightning Free | `nemotron-3.5-lightning-free` |
| Nemotron 3.5 Super VL Free | `nemotron-3.5-super-vl-free` |
| Jev 1.13 Free | `jev-1.13-free` (structured-decision model, not a chat model) |

### OpenRouter (openrouter.ai/collections/free-models)

Free model IDs end in `:free`, for example `nvidia/nemotron-3-ultra-550b-a55b:free`. The
collection page lists 16 models, some of them embedding, rerank or image models that are no
use as coding workers. `openrouter/free` routes each request to a free model that fits it. The
collection page states $0 prompt pricing but no rate limits or credit requirements; read the
model page and OpenRouter docs for those.

### Cautions

- Free tiers can be rate limited, change, or disappear without notice. A worker that fails
  or truncates mid-task is the usual symptom (see the rules above).
- Free and stealth models may log prompts or use them to improve the model, and some are
  trial-only. Never send secrets, credentials, customer data or private code to a free model
  unless its data policy says it is safe. Read the policy on the model's page first.
- Free models are weaker on average. Give them small, well-specified tickets, and verify
  the output yourself.

## Picking a worker

- Simple, well-specified edits and tests: free or cheap CLIs first.
- Anything touching a database in tests: give each worker its own database name.
- Hard design or root-cause work: strongest model, in your own session, not a worker.
- Final review: a different vendor or model than the author.
