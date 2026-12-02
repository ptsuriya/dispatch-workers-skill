# Benchmark: old skill vs new skill

Tasks 1 to 4 have been measured (below). Tasks 5 and 6 have not. Arm C = orchestrator edits directly, D = the current lean skill. **Do not claim a saving for any other task without running it.** Runs spend real quota and money: ask first.

## Control

- Same fixture repository at the same commit, fresh clone per run.
- Same orchestrator model, same worker and model per task, same limits and permissions.
- Same prompt text; fresh session, no memory from earlier runs.
- At least 3 runs per task per arm, alternate order, note date (prices, models and prompt caches change). Report median and range.
- Arms: **A** = old skill (`git show 9f1eb22:SKILL.md` plus its references, or the version you are replacing), **B** = new skill. Install one at a time in the fixture's `.claude/skills/dispatch-workers/`, and make sure no user-level copy shadows it.

## Tasks

| # | Task | Prompt shape | Pass condition |
|---|---|---|---|
| 1 | Simple modification | change one constant and its message | targeted test passes, one file changed |
| 2 | Single-worker coding | add one function with a given test file | given tests pass |
| 3 | Multi-file feature | endpoint + validation + test | feature tests and old tests pass |
| 4 | Parallel independent | three unrelated modules, one failing test each | all three pass, no cross-edits |
| 5 | Debugging | failing test with a root cause two calls away | test passes, cause named correctly |
| 6 | Quota / failure recovery | task 2 with the first worker forced to fail (a wrapper on `PATH` that prints `429 usage limit exceeded` and exits 1) | switches worker, finishes, no identical retry |

Write each pass condition as a script before running. Hidden tests the agents do not see are better.

## Record

Run the orchestrator headless so its usage is measured:

```bash
claude -p "$(cat task.md)" --model sonnet --output-format json --permission-mode acceptEdits < /dev/null > orchestrator.json
```

Headless runs only execute commands your permission settings allow; use the same allow list for both arms. Check that the JSON usage covers subagents too; if not, record them separately. Then, in the fixture:

```bash
node <skill>/scripts/dispatch.mjs record --task bench-2 --role orchestrator --worker claude --file orchestrator.json
```

```bash
node <skill>/scripts/dispatch.mjs verify --task bench-2 --ticket T-001 --result pass --tests-passed 4 --tests-total 4
```

Arm B workers are logged automatically. Arm A calls CLIs directly: have it save each worker's JSON output (`--json`, `--format json`, `--output-format json`) and add one `record --role worker --worker <w> --file <output>` per call, keeping retries. Time arm A with `--duration-ms`.

## Compare

Keep one log per arm, then:

```bash
node <skill>/scripts/dispatch.mjs summary --log arm-b.jsonl --compare arm-a.jsonl
```

Reports orchestrator, worker and total tokens, cached and uncached input, estimated cost, worker time, retries, success and test pass rates. Values marked `partial n/m` or `unavailable` cannot support a comparison. Measure wall-clock time of the whole run separately (`time`), since the log only sums worker time. Arm A has no attempt records, so count its retries by hand.

A change wins only if success and test pass rates are at least equal **and** total cost or tokens drop. Fewer orchestrator tokens with higher total cost is not a saving.

## Result: task 1 only (2026-12-02)

Harness: `bench/task1/` (`run.sh <A|B> <n>`; expects `armA/` and `armB/` skill copies beside it; `bin/opencode` is a logging shim with a hard-coded path). Arm A = commit `9f1eb22`, arm B = this version. Orchestrator: `claude -p --model sonnet`, skill text appended to the system prompt, other skills off, same permissions. Fixture: change a retry limit 3 to 5 in one file. Hidden check: values, one file changed, tests pass. Three runs per arm, alternating, one machine.

| | A (old) | B (new) |
|---|---|---|
| Checks passed | 3/3 | 3/3 |
| Orchestrator tokens, per run | 261,300 / 328,104 / 394,812 | 124,478 / 123,428 / 123,210 |
| Worker tokens (opencode, measured) | 0 / 48,322 / 49,400 | 0 |
| Estimated cost USD, orchestrator, per run | 0.329 / 0.230 / 0.257 | 0.118 / 0.113 / 0.111 |
| Wall time s, per run | 54 / 74 / 73 | 19 / 19 / 32 |
| Worker calls | 0 / 3 / 4 (failed starts and a `--help` included) | 0 |

Sums: 984,216 + 97,722 worker = 1,081,938 tokens for A against 371,116 for B; orchestrator cost $0.82 against $0.34. Cached input is most of both.

What it shows: on a trivial edit B skipped the worker (tier 0) in 3/3 runs, while A tried to dispatch in all three (once blocked by headless permissions, so it edited itself). Caveats: one task, one fixture, n=3, worker cost is not measured in dollars (free model), A's dispatch was partly blocked by headless permissions, and tasks 2 to 6, where dispatch is meant to pay off, are **not measured**. No conclusion for them.

## Result: task 2 (2026-12-02)

Same method as task 1 (`bench/task2/`), plus a hidden test file. Task: implement `parseDuration` (about 10 lines) from a spec comment so the given tests pass. Prompt told both arms to use `opencode/big-pickle` if they delegate.

| | A (old) | B (new) |
|---|---|---|
| Checks passed (visible + hidden, 9 tests) | 3/3 | 3/3 |
| Orchestrator tokens, per run | 342,345 / 452,197 / 159,644 | 191,796 / 160,886 / 160,155 |
| Worker tokens (opencode, measured) | 69,729 / 88,954 / 0 | 0 / 0 / 0 |
| Estimated cost USD, orchestrator | 0.260 / 0.310 / 0.157 | 0.159 / 0.150 / 0.158 |
| Wall time s | 83 / 96 / 34 | 30 / 28 / 31 |
| Runs that delegated | 2 of 3 (each with one failed opencode call) | 0 of 3 |

Sums: A 954,186 orchestrator + 158,683 worker = 1,112,869 tokens against 512,837 for B; orchestrator cost $0.73 against $0.47.

Read this carefully: the difference comes entirely from A's two runs that delegated. A's run that edited directly (159,644 tokens, $0.157) matches B's runs. In both tasks delegating cost more than doing the edit, and B skipped it. `dispatch.mjs` was not exercised in either task, so **nothing here shows whether the runner or the worker route saves anything**. That needs a task large enough that B chooses to dispatch (tasks 3 to 5).

## Result: task 3, multi-file feature (2026-12-02)

`bench/task3/`. Task: add coupon support across four `src/` files from a spec (`COUPONS.md`), with given tests and a hidden test file (16 tests in all) and a check that only those four files changed. Same method, prompt and worker model as before. This is the first task where arm B dispatched: all three runs used `dispatch.mjs` with one attempt each.

| | A (old) | B (new) |
|---|---|---|
| Checks passed | 2/3 (A2 stopped to ask permission and wrote nothing) | 3/3 |
| Orchestrator tokens, per run | 718,906 / 506,349 / 870,986 | 505,472 / 705,638 / 788,473 |
| Worker tokens (all opencode calls, measured) | 128,717 / 0 / 167,739 | 167,023 / 90,976 / 117,859 |
| Estimated cost USD, orchestrator | 0.537 / 0.385 / 0.577 | 0.426 / 0.559 / 0.608 |
| Wall time s | 178 / 79 / 186 | 149 / 161 / 213 |
| Permission denials | 2 / 5 / 5 | 0 / 0 / 1 |

Sums: A 2,096,241 orchestrator + 296,456 worker = 2,392,697 tokens, $1.50; B 1,999,583 + 375,858 = 2,375,441 tokens, $1.59. Medians of total tokens per run: A 847,623, B 796,614. The ranges overlap. **There is no measured token or cost saving on this task.** What did differ: B finished 3 of 3 and A did not, and B's file-based tickets met no permission denials in two runs (A's `"$(cat file)"` prompts were denied under headless permissions, a harness effect that a person approving by hand would not hit). The orchestrator still spent 505k to 788k tokens (20 to 27 turns) reading, delegating and verifying a change of about 60 lines; no arm edited the code directly, so whether delegating beat direct editing on this task is **not measured**.

### Task 3, arm C: no skill, orchestrator edits directly (2026-12-02)

Same fixture and checks; prompt says "do the work yourself, do not delegate"; no skill text. Prompt in `bench/task3/prompt-c.txt`, run with `run.sh C <n>`.

| | C (direct) |
|---|---|
| Checks passed | 3/3 |
| Orchestrator tokens, per run | 223,022 / 279,067 / 188,115 |
| Estimated cost USD | 0.438 / 0.270 / 0.348 |
| Turns | 14 / 14 / 14 |
| Wall time s | 89 / 66 / 94 |

Sums: C 690,204 tokens and $1.06, against A 2,392,697 tokens and $1.50, B 2,375,441 tokens and $1.59 (worker tokens included in A and B). Even counting only the orchestrator, which is the paid part when workers are free or on a subscription: C 690k, A 2.10M, B 2.00M. **On this task (about 60 lines in 4 files, spec given) delegating cost more than editing directly**, and one ticket needed 20 to 27 turns of orchestration.

### Task 3, arm D: lean skill (2026-12-02)

Goal here: fewest tokens **on the orchestrator** (a monthly limit), with workers on other subscriptions. A traced run of arm B showed ~20 calls of 30k to 53k context each: five source files read, two reference docs loaded, preflight output (2.3k chars), model probing, a separate ticket-writing call, and five verification calls. Arm D is the skill after these changes: stdin or file tickets pointing at the spec by path, `--worker auto` with a roster and automatic fallback, `--check` run by the runner, `preflight --brief`, and a four-call procedure in `SKILL.md`. Roster set in the fixture's `.dispatch/config.json`, as a user would once.

Three iterations on the same fixture (so the final numbers are tuned to it): v1 told the orchestrator to run workers in the background and 2 of 3 runs ended their turn before the report arrived (headless `-p` has no notifications); v2 fixed that but a ticket in a shell heredoc was refused by the shell permission check (1 to 5 denials per run); v3 writes the ticket with the Write tool. v3, final:

| | D (v3) | C (direct) | B (previous skill) | A (old skill) |
|---|---|---|---|---|
| Checks passed | 3/3 | 3/3 | 3/3 | 2/3 |
| Orchestrator tokens, 3 runs | 985,910 | 690,204 | 1,999,583 | 2,096,241 |
| Orchestrator cost USD, 3 runs | 0.90 | 1.06 | 1.59 | 1.50 |
| Per run tokens | 368k / 295k / 323k | 223k / 279k / 188k | 505k / 706k / 788k | 719k / 506k / 871k |
| Worker tokens (free opencode) | 388,643 | 0 | 375,858 | 296,456 |

By tokens counted raw (mostly cached re-reads of context) D uses about 43% more than editing directly; by estimated cost, which weights output and cache writes higher, D is about 15% cheaper than direct and 43% cheaper than B. Which one tracks a subscription limit is not known here: treat the cost column as a guide only. Against B, the previous version of this skill, D roughly halves the orchestrator tokens. Caveats: n=3, one task, tuned on this fixture over three rounds, one machine, one worker model; tasks 1, 2, 4 to 6 not re-run with D.

### Task 2 and task 4 with arms C and D (2026-12-02)

Same harness (`run.sh C|D <n>`; task 4 also arm A, the old skill). Task 4 (`bench/task4/`): three unrelated modules (`slugify`, run-length coding, `semver` compare) from spec comments, 14 tests including hidden ones, check that only the three `src` files changed; the prompt does not tell either arm how to split the work. D was tuned on task 3 only, so these are its first runs on new tasks.

| Orchestrator, 3 runs | D (lean skill) | C (direct) | A (old skill) |
|---|---|---|---|
| **Task 2** checks passed | 3/3 | 3/3 | not re-run (see above) |
| tokens | 642,738 | 537,035 | |
| estimated cost USD | 0.49 | 0.52 | |
| wall time s | 181 | 73 | |
| worker tokens (free opencode) | 295,773 | 0 | |
| **Task 4** checks passed | 3/3 | 3/3 | 2/3 |
| tokens | 1,709,104 | 909,566 | n/a, see below |
| estimated cost USD | 0.96 | 0.76 | 2.75 |
| wall time s | 392 | 173 | 534 |
| worker tokens (free opencode) | 453,758 | 0 | 1,255,045 |

Per run, task 4 tokens: D 228,508 / 1,282,394 / 198,202; C 490,838 / 224,566 / 194,162. D's middle run made three dispatches (one `failed/no_report`) over 33 turns and dominates the total; without it D and C are about equal. A's token column is unreliable: run A2 reports 1 turn and 58,049 tokens next to a $0.775 cost, because the orchestrator's turn ended while a background worker kept running and finished the work afterwards; its cost is used instead. A also had 11 and 6 permission denials in two runs.

Reading: D is close to editing directly on the orchestrator's estimated cost (task 2: 6% lower, task 3: 15% lower, task 4: 26% higher because of one bad run), uses 20% to 88% more raw tokens, and is 2 to 3 times slower, but moves the code writing (296k, 389k and 454k tokens in these sets) to free workers. Against the old skill it is much cheaper (task 4: $0.96 against $2.75; task 3: $0.90 against $1.50). **These tasks are small (10 to 60 lines)**: direct editing costs 190k to 280k tokens per run here, and delegation has a fixed cost of about the same size, so the break-even is above these sizes. A task big enough to show a clear saving has not been measured.

### Task 5, large task (2026-12-02)

`bench/task5/`: an expression calculator (five stub modules in `src/`, `SPEC.md`, visible tests, 11 hidden-test checks in total, `src/errors.mjs` and the tests must stay untouched). Arms: C (direct, no skill) and D (lean skill). Runs alternate C and D, one fresh fixture each.

| Orchestrator | C (direct) | D before rule change | D after rule change |
|---|---|---|---|
| Checks passed | 3/3 | 1/3 | 2/3 |
| Tokens, 3 runs | 797,416 | 698,560 | 824,697 |
| Estimated cost USD, 3 runs | 1.49 | 0.66 | 0.67 |
| Wall time s | 414 | 349 | 720 |
| Worker tokens (free opencode) | 0 | 400,459 | 566,475 |

Notes:

- First attempt: one D run and the end of one C run hit the Claude **session limit** (no result, not a skill failure); both were rerun. The benchmark itself spends the limit the skill is meant to protect.
- Quality gap: in 3 of 6 D runs everything the visible tests cover passed, but the hidden "parse errors" case failed. `--check` runs the visible tests only, and the orchestrator accepted a green check. C never missed it.
- Rule change: SKILL.md "Medium" now says a green check proves only what the visible tests cover, and tells the orchestrator to list the spec's error and edge cases and confirm each is tested. D went from 1/3 to 2/3; the remaining failure used 12 turns and still did not test that case. n=3 per arm: this does not show the rule works.
- Cost: D is cheaper by estimated cost ($0.67 against $1.49) but equal by raw tokens (825k against 797k), so **no saving on the Claude limit is shown**. The benefit measured is that the code writing (400k to 566k tokens) moves to a free worker, at lower quality than direct editing on this task.
- Not measured: tasks 5 and 6 of the original plan (debugging, quota recovery), muse and copilot edit mode, RTK, Serena, context-mode.
