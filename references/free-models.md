# Free models

Free lists change often and are usually time-limited. Check `opencode models` and the source pages before relying on a name.

## OpenCode (opencode.ai/docs/console/models/#free-models)

Select with `opencode/<model-id>`. Free-tier chat models work through OpenCode itself, not from other clients. `OPENCODE_DISABLE_FREE_MODELS=1` hides them.

| Model ID | Seen in `opencode models` 2026-12-01 |
|---|---|
| `big-pickle` | yes (probe and tickets passed) |
| `tidepool-alpha-free` | yes |
| `iceman-free` | yes |
| `deepseek-v4.1-flash-free` | yes |
| `beam-free` | yes |
| `flint-40b-free` | yes |
| `hy4-flash-free` | yes |
| `mimo-v2.6-flash-free` | yes |
| `nemotron-3.5-lightning-free` | yes |
| `nemotron-3.5-super-vl-free` | yes |
| `seaglass-alpha-free` | yes |
| `jev-1.13-free` (structured-decision model, not a chat model) | no |

## OpenRouter (openrouter.ai/collections/free-models)

Free model IDs end in `:free`, for example `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free` through opencode. Some listed models are embedding, rerank or image models, no use as coding workers. `openrouter/openrouter/free` routes to a free model that fits. Read rate limits and credit rules on the model page.

## Cautions

- Free tiers can be rate limited, change or disappear. Failing or truncating mid-task is the usual symptom.
- Free and stealth models may log prompts or train on them, and some are trial-only. **Never send secrets, credentials, customer data or private code** unless the model's data policy says it is safe.
- Free models are weaker on average: small, well-specified tickets, verified by you.
