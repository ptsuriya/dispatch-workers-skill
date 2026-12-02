# Migration

From the previous version (commit `9f1eb22` and the later uncommitted edits).

## Behaviour changes

- **Preflight output changed.** `PASS` / `FAIL` and `ok` / `MISSING` lines are replaced by `READY`, `OPTIONAL_MISSING`, `DEGRADED`, `BLOCKED`. Exit codes are unchanged: 1 only when blocked. Scripts that grep the old words need updating.
- **Preflight now blocks on an invalid `.dispatch/config.json`** as well as a missing required skill. It also checks worker versions and flags, and imports `adapters.mjs` and `dispatch.mjs`, so copy the whole `scripts/` folder.
- **Small tasks are no longer dispatched.** Tier 0 is done by the orchestrator.
- **Review depends on risk.** An independent model review is required for high-risk changes, not every ticket.
- **Commit only when the user wants it.**
- **Worker rules and the report format are appended by `dispatch.mjs`.** Do not paste them into tickets that go through it.
- **Reports are JSON** and a `success` claim without proof is downgraded.

- **`--worker auto`, `--check`, and `--prompt -`** (ticket on stdin) are new; `preflight.mjs --brief` prints only problems. Settings can also live in `~/.config/dispatch-workers.json`.

## Kept

Required and optional skill lists, worker order (free, subscription, paid with permission, own vendor), git safety rules, no push or deploy without permission. Raw CLI calls still work if you prefer them.

## New files in a project

`.dispatch/` (self-ignored): optional `config.json`, `usage.jsonl`, `runs/`.

## Upgrade

Reinstall the skill (`npx skills add ptsuriya/dispatch-workers-skill`, add `-g` if installed that way) once the new version is published. An older installed copy stays in use until then.
