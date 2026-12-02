# Routing, limits, recovery

## Cost order

1. Free models: `opencode/*-free`, OpenRouter `:free` (only for code you may share, see `free-models.md`).
2. Logged-in subscriptions: `muse`, `codex`, `copilot`, `agy`; `opencode-go/*` if bought.
3. Paid API keys in `opencode` (ask first).
4. Your own vendor: subagents, or `--worker claude` (last resort, design-heavy work).

A project or user rule overrides this order. Tell the user which worker and model you used.

## Choose within the order

Pick the cheapest worker **likely to finish in one try**. A cheap model that needs retries plus your re-checking costs more than one step up.

| Signal | Prefer |
|---|---|
| Mechanical edit, boilerplate, tests from a clear spec | free or small model |
| Normal feature or bug with a reproducer | mid model on a subscription |
| Root cause unknown, cross-cutting, security | strongest available, or your own session |
| Large context needed | model with the larger window; better, shrink the ticket |
| Quota low (muse reports it, copilot is small) | another worker |
| Same worker/model keeps failing here (`dispatch.mjs summary`, "history") | skip it |
| Review | different vendor or model than the author |
| UI/UX | Open Design app (manual hand-off, see `workers.md`) or a model plus `frontend-design` |
| Local only / offline | local models, only if preflight lists any |

Unsure a worker is alive: `preflight.mjs --probe codex,opencode:opencode/big-pickle` (spends a few thousand tokens each).

## Keep cost down

- A follow-up on the same ticket goes to the same agent or session when it can resume (`workers.md`), unless it failed from wrong context.
- No worker-to-worker conversations. One author, one reviewer, one fix round; re-review only if the first round found High items.
- Workers write large output to files; you read the part you need.

## Limits

Defaults (copy `config.example.json` to `<project>/.dispatch/config.json`):

| Key | Default | Enforcement |
|---|---|---|
| `maxWorkersPerTask` | 6 | distinct tickets per `--task`, refused |
| `maxParallel` | 3 | live runs in this project, refused (use 2-3). Always: nothing runs beside an editor in the same tree |
| `maxRetries` | 1 | extra attempts per ticket, refused |
| `maxFallbacks` | 2 | more attempts allowed after quota, auth or missing-dependency failures |
| `timeoutSec` | 900 | process tree killed; `--timeout` per run |
| `reportMaxChars` | 3000 | printed report trimmed; full copy in `result.json` |
| `escalateAfterFailures` | 2 | when `next` turns into `escalate_model` |
| `roster` | none | for `--worker auto`: `["opencode:opencode/big-pickle", "codex:gpt-5.6-luna"]`, cheapest first; the runner moves to the next entry after quota, auth or missing-dependency failures |
| `tokenBudget` | none | **soft**: checked before a dispatch, counts only measured tokens |
| `costBudgetUsd` | none | **soft**: only workers that report cost; claude also gets `--max-budget-usd` |

No CLI here gets a hard token cap from the runner; one run can overshoot a budget. Codex, muse and copilot report no dollar cost, so a cost budget cannot see them. Subagents you start with your own tools bypass all limits: count them yourself and `record` their usage.

## When a ticket fails

Never resend it unchanged. The runner refuses an identical retry unless `--reason` says what was fixed.

| `failure_class` | `next` | Do |
|---|---|---|
| `quota_exceeded`, `auth` | `switch_worker` | next worker in the order |
| `missing_dependency` | `switch_worker` | install only with the user's OK, else another worker or run that step yourself |
| `timeout` | `split_ticket_or_raise_timeout` | smaller ticket first |
| `invalid_context` | `fix_ticket` | add the missing requirement or path |
| `test_failure`, `capability`, `no_report`, `no_evidence` | `retry_with_failure_details`, later `escalate_model` | put the failing output (short) in the ticket; then a stronger model |
| `rule_violation` | `inspect_diff` | read the diff before anything else |
| any, limit reached | `stop_retry_limit` | take over or ask the user |

With `maxRetries: 1` the one retry is the escalation: after a capability failure that better context cannot explain, use it on a stronger model. A partial result is left in the tree: re-derive it from the spec, do not trust it.

## Shared state

`handoff` is the default. Only when a task spans sessions or several agents, keep one file `.dispatch/state.md` (git-ignored): objective, architecture decisions, constraints, active and completed tickets, changed files, test status, known issues, next actions. Link to specs, tickets, ADRs and commits instead of copying them. No secrets. No database or memory service.
