# Lessons (read when planning, verifying or closing out)

## Roles
- Implementation: free models, then muse / copilot / codex per ticket size. Reviews and tests: codex and muse for engineering review, a second model for the rest; the orchestrator gives the final verification. Follow a different split if the user or the project (CLAUDE.md) says so.
- Security, authorisation, migrations and data writes: engineering-grade reviewer, and at least one adversarial test (the crafted request must fail).

## Tests and databases
- One database name per worker (`DB_DATABASE=<project>_phpunit_<lane>`); never share a lane between two workers.
- A worker that cannot reach the DB cannot prove its tests: it must say so, and you run them. Start the local DB first (Docker daemon: `open -a Docker`, wait for the port), else DB tests error out and look like code failures.
- Big filters share a lane and can fail on test order (a schema test that drops tables). Rerun a suspicious single test alone before blaming the code.
- Run only the tests for the changed code and neighbours; say what you skipped.

## Partial work and quota
- A worker that hit quota or crashed leaves a half-done tree. Read `git diff` per file, re-derive what is correct from the spec, do not trust it. Resume the same agent when its context matters.
- Two workers on the same file corrupt each other: split by file, or serialise. Kill a duplicate worker by exact pid, not by a broad `pkill -f` pattern.
- A truncated or empty report is a failed ticket.

## Reviews
- Reviewer is never the author. Confirm every finding against the code before fixing; reviewers over-report, and some "findings" are the intended design (say so in the ADR).
- Re-review after fixes when the first round found High items.

## Commits and the tree
- Other sessions and workers leave files in the tree: `git add` by name, check `git diff --cached --name-only`, never `-a`.
- When committing, commit only finished pieces; leave unfinished or unreviewed work uncommitted and say why.

## Deploy and commands the user must run
- Do not push or deploy unless told for that change. After a verified change report: commit ids, order (backend before consumers when payloads change), the one-line commands, and what a failed run looks like.
- A command meant for the user to run goes in its own fenced block on ONE line (the desktop app shows a Run button only for single-line blocks).
- Writes to production data: dry-run first, back up first, guard conditions in the command itself, give the revert command, ask the user to run or approve it. A safety classifier may block direct prod writes: explain and hand the command to the user instead of working around it.
- Smoke-check after a deploy (status codes, one real page) and say what you did not look at.

## Tokens
- Keep the orchestrator's output to results and decisions. Read a worker's final report, not its transcript. Prompts live in files and are reused.
- Do not re-read unchanged files or paste raw build logs: take the failing lines.
- Say which model and flags you used for each worker so the user can steer cost.
