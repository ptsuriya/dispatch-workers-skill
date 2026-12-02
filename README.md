<div align="center">

# 🧭 dispatch-workers

**An agent skill for splitting work across cheap workers, then checking it yourself.**

Plan small tickets · hand them to free or low-cost CLIs first · verify every result · review with a different model · hand off cleanly

**English** · [ไทย](README.th.md)

[![Install](https://img.shields.io/badge/install-npx%20skills%20add-black?logo=npm)](#install)
[![Agent skill](https://img.shields.io/badge/agent-skill-blueviolet)](https://skills.sh/)
[![Works with](https://img.shields.io/badge/works%20with-Claude%20Code%20%7C%20Codex%20%7C%20Cursor-lightgrey)](https://skills.sh/)

</div>

---

## Why

Strong models are expensive and workers can be sloppy. This skill makes the main model (intended: Claude Sonnet) the
**orchestrator**: it sizes the task, writes small tickets, lets cheaper workers do the typing, and trusts nothing
until it has checked the result itself.

## Complexity gate

| Tier | Fits | What happens |
|---|---|---|
| **0 Direct** | typo, config value, small obvious fix | the orchestrator edits and checks; no worker |
| **1 Single** | bounded task | one ticket, one worker, verify |
| **2 Parallel** | independent parts | 2-3 workers, one worktree per editor, integration check |
| **3 Complex** | architecture, security, migration | the full flow below |

## The flow (tier 3)

```mermaid
flowchart LR
    A[Preflight] --> B[Grill the task]
    B --> C[Spec]
    C --> D[Small tickets]
    D --> E[Dispatch to workers]
    E --> F[Verify yourself]
    F --> G[Independent review]
    G --> H[Handoff]
    F -. failed: fix cause, retry or switch .-> E
```

| Step | What happens |
|---|---|
| **Preflight** | `scripts/preflight.mjs` reports skills, workers, optional tools, config and git readiness. |
| **Grill, spec, tickets** | `grill-with-docs`, `to-spec`, `to-tickets`: one purpose, named files, own test, blocking edges. |
| **Dispatch** | `scripts/dispatch.mjs` runs a ticket with a timeout and retry, parallel and budget limits. |
| **Verify** | The runner compares the report with the working tree; you still read the diff and rerun tests by risk. |
| **Review** | High-risk changes go to a different model than the author. |
| **Handoff** | `handoff` leaves state, open questions and the next ticket. |

## Install

```bash
npx skills add ptsuriya/dispatch-workers-skill
```

Add `-g` for a user-level install. Then ask your agent to dispatch some work, or invoke the skill by name.

## What it needs

Node 20 or later, git, and any subset of the worker CLIs. No npm dependencies.

```bash
node scripts/preflight.mjs
```

| Status | Meaning | Exit |
|---|---|---|
| `READY` | everything checked is present | 0 |
| `OPTIONAL_MISSING` | an optional skill, worker or tool is absent | 0 |
| `DEGRADED` | works with limits: not a git repo, worker not logged in or incompatible, no usable worker | 0 |
| `BLOCKED` | required skill missing or invalid config | 1 |

| Kind | Items |
|---|---|
| **Required skills** | `caveman` `ponytail` `grilling` `domain-modeling` `grill-with-docs` `to-spec` `to-tickets` `handoff` `code-review` |
| **Optional skills** | `wayfinder` `implement` `diagnosing-bugs` `tdd` |
| **Workers** (optional) | `codex` `opencode` `claude` `muse` `copilot` `agy` |
| **Tools** (optional) | [RTK](https://github.com/rtk-ai/rtk), [Serena](https://github.com/oraios/serena), [ccusage](https://github.com/ccusage/ccusage), [context-mode](https://github.com/mksglu/context-mode) (experimental, never enabled by the skill) |

Preflight installs nothing and edits no config. `--probe codex,opencode:opencode/big-pickle` sends a one-line prompt to prove a worker answers (spends tokens).

## Running a ticket

```bash
node scripts/dispatch.mjs run --task demo --ticket T-001 --worker codex --model gpt-5.6-luna --prompt ticket.md --files src/,tests/
```

Run it from the project you are changing, with the path to this skill's `scripts/`. It prints one capped JSON report
(`success`, `partial`, `failed`, `blocked`, `quota_exceeded`) with the real changed files, the failure class, the
suggested next step and the usage the CLI reported. Unmeasured values stay `null`.

| Control | Default | Hard or soft |
|---|---|---|
| Parallel workers | 3 | hard |
| Retries per ticket | 1 (plus 2 fallbacks after quota/auth/dependency failures) | hard |
| Workers per task | 6 | hard |
| Timeout | 900 s | hard |
| Report size | 3000 chars | hard |
| Token / cost budget | off | soft: checked before each dispatch |

Override in `<project>/.dispatch/config.json` (start from `config.example.json`). Then record your check and read the totals:

```bash
node scripts/dispatch.mjs verify --task demo --ticket T-001 --result pass
```

```bash
node scripts/dispatch.mjs summary --task demo
```

## Tests and benchmark

```bash
node --test tests/*.test.mjs
```

Tests use a fake worker, so they spend no tokens. Comparing old and new skill versions: `references/benchmark.md`.

## Repo layout

```
SKILL.md                    the skill itself
config.example.json         limit defaults
scripts/preflight.mjs       readiness check
scripts/dispatch.mjs        ticket runner, limits, report check, usage log
scripts/adapters.mjs        per-CLI commands and usage parsers
references/                 routing, workers, free models, report contract, optional tools, lessons, benchmark
tests/                      node:test suite
MIGRATION.md                changes from the previous version
```

## Honest limits

- **No token saving has been measured yet.** A worker also spends its own startup tokens, which is why tier 0 stays with the orchestrator.
- Verified on one macOS machine (2026-12-01). Linux and Windows are untested for the runner; on Windows npm `.cmd` shims may not start.
- muse and copilot edit modes were not exercised. RTK, Serena, ccusage and context-mode were not installed or tested.
- If the runner itself is force-killed, its worker keeps running without a timeout; the ticket stays blocked until you stop it. Tests ran on Node 26 only.
- Token and cost budgets are soft. Codex, muse and copilot report no dollar cost.
- The runner does not see git-ignored files or writes outside the repository, and cannot tell whether a listed test really ran.
- Secret redaction is pattern matching. Keep secrets out of tickets.

## License

[MIT](LICENSE)
