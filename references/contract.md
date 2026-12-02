# Worker report, status rules, usage log

## Report

The runner appends this format to every ticket. Give it to subagents by hand.

```json
{
  "ticket_id": "T-001",
  "status": "success",
  "summary": "Implemented requested changes",
  "changed_files": [],
  "tests": { "passed": [], "failed": [], "skipped": [] },
  "blockers": [],
  "review_required": [],
  "artifacts": [],
  "evidence": []
}
```

`status`: `success`, `partial`, `failed`, `blocked`, `quota_exceeded`. `evidence` is for research and review tickets (`path:line - finding`). No source code in reports. Workers do not report usage: the runner reads it from the CLI and adds `usage`, `failure_class`, `next`, `check` (when `--check` was given: `cmd`, `exit`, last lines of output), `worker`, `model`, `attempt`, `duration_ms`, `run_dir`. A failing `--check` turns `success` into `partial` / `test_failure`. The check runs your command with a shell in the worker's directory, after the worker, with the same timeout.

No JSON? Lines are accepted: `TICKET:`, `STATUS:`, `SUMMARY:`, `CHANGED:`, `TESTS_PASSED:`, `TESTS_FAILED:`, `TESTS_SKIPPED:`, `BLOCKERS:`, `EVIDENCE:` (lists split on `;`).

## What the runner overrides

`changed_files` comes from the working tree (content hashes before and after), not from the worker.

| Claimed `success`, but | Becomes |
|---|---|
| edit ticket, nothing changed | `failed` / `no_evidence` |
| a listed `changed_files` entry did not change | `partial` / `no_evidence` |
| missing or different `ticket_id` | `failed` / `no_evidence` |
| read ticket without `path:line` or URL evidence | `failed` / `no_evidence` |
| `tests.failed` not empty | `partial` / `test_failure` |
| HEAD moved, files outside `--files`, files changed in a read ticket | `partial` / `rule_violation` |
| non-zero exit | `partial` |
| not a git tree (edit) | `partial` / `no_evidence` |

When several reports appear, the one that ends the answer counts. The runner refuses to run anything beside an editing ticket in the same tree; do not edit that tree yourself meanwhile, or your changes count as the worker's.

Not detected: changes to git-ignored files, writes outside the repository, whether listed tests really ran, whether cited evidence is true, symlink aliases in `--files`. `success` still means "unverified": you verify (SKILL.md step 3).

## Files

```
.dispatch/                       in the main worktree (shared by linked ones), self-ignored by git
  config.json                    optional limits
  usage.jsonl                    one line per attempt, usage record and verification
  runs/<task>/<ticket>/<n>/      prompt.md, raw.txt, err.txt, answer.md, result.json
```

Obvious secrets (private keys, common token prefixes, `key=value` credentials) are replaced with `[REDACTED]` after each run. This is pattern matching, not a guarantee: keep secrets out of tickets. A killed runner may leave raw files unredacted (owner-only permissions) and its worker running with no timeout: the ticket stays "running" until you stop that process (`worker.json` has the id). Workers running as you can read and write this folder; the runner only flags a changed `config.json`, so the limits guard against a runaway orchestrator, not a hostile worker. `--config` and `--timeout` override limits on purpose. Delete `runs/` when you no longer need it.

## Usage fields

`input_tokens` (uncached), `cached_input_tokens`, `cache_write_tokens`, `output_tokens` (with reasoning), `estimated_cost` (USD) with `cost_source`. `null` means not reported, never zero.

- `cli_estimate`: computed by the worker CLI from its price table, not a bill.
- `estimate`: typed in by hand with `record --cost`.
- Token counts from CLI output are "measured"; `record` without `--file` defaults to `estimated` and is left out of token totals.

```bash
node scripts/dispatch.mjs record --task T --role orchestrator --worker claude --file orchestrator.json
```

```bash
node scripts/dispatch.mjs summary --task T
```

Orchestrator usage inside an interactive session is not visible to the runner: use `ccusage` (`tools.md`) or leave it unavailable.
