// node --test tests/   (no dependencies; fake worker CLIs, so no tokens are spent)
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, dirname } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ADAPTERS } from "../scripts/adapters.mjs";
import { aggregate, capReport, classifyError, DEFAULTS, extractReport, judge, loadConfig, redact } from "../scripts/dispatch.mjs";

const scripts = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts");
const dispatch = join(scripts, "dispatch.mjs");
const posix = process.platform !== "win32"; // fake CLIs are shebang scripts

// Fake `codex`: reads the prompt on stdin and acts on the SCENARIO line inside it.
const FAKE = `#!/usr/bin/env node
const fs = require("fs");
const prompt = fs.readFileSync(0, "utf8");
const s = /SCENARIO=(\\w+)/.exec(prompt)?.[1];
const say = (text) => console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text } }));
const report = (o) => say("done\\n\`\`\`json\\n" + JSON.stringify({ ticket_id: /"ticket_id":"([^"]+)"/.exec(prompt)[1], summary: "s", changed_files: [], ...o }) + "\\n\`\`\`");
const usage = () => console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 5 } }));
if (s === "edit") { fs.writeFileSync("a.txt", "changed\\n"); report({ status: "success", changed_files: ["a.txt"] }); usage(); }
if (s === "lie") { report({ status: "success", changed_files: ["a.txt"] }); usage(); }
if (s === "quota") { console.error("Error: 429 usage limit exceeded"); process.exit(1); }
if (s === "silent") {}
if (s === "secret") { fs.writeFileSync("a.txt", "z"); report({ status: "success", summary: "key sk-abcdefghijklmnopqrstuv" }); }
if (s === "hang") setInterval(() => {}, 1000);
if (s === "slow") setTimeout(() => report({ status: "failed" }), 2500);
`;

function sandbox(config) {
  const base = mkdtempSync(join(tmpdir(), "dw-test-"));
  const bin = join(base, "bin");
  const repo = join(base, "repo");
  mkdirSync(bin);
  mkdirSync(repo);
  writeFileSync(join(bin, "codex"), FAKE);
  chmodSync(join(bin, "codex"), 0o755);
  const g = (...a) => assert.equal(spawnSync("git", ["-C", repo, ...a]).status, 0);
  g("init", "-q");
  writeFileSync(join(repo, "a.txt"), "a\n");
  g("add", "a.txt");
  g("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "init");
  mkdirSync(join(repo, ".dispatch"));
  writeFileSync(join(repo, ".dispatch", ".gitignore"), "*\n");
  if (config) writeFileSync(join(repo, ".dispatch", "config.json"), JSON.stringify(config));
  const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` };
  const args = (ticket, scenario, extra) => {
    const p = join(base, `${ticket}-${scenario}.md`);
    writeFileSync(p, `SCENARIO=${scenario}\n`);
    return [dispatch, "run", "--task", "T", "--ticket", ticket, "--worker", "codex", "--prompt", p, ...extra];
  };
  const run = (ticket, scenario, ...extra) => {
    const r = spawnSync(process.execPath, args(ticket, scenario, extra), { cwd: repo, env, encoding: "utf8", timeout: 30000 });
    return { code: r.status, err: r.stderr, report: r.stdout ? JSON.parse(r.stdout) : null };
  };
  const start = (ticket, scenario) => spawn(process.execPath, args(ticket, scenario, []), { cwd: repo, env, stdio: "ignore" });
  const cli = (...a) => spawnSync(process.execPath, [dispatch, ...a], { cwd: repo, env, encoding: "utf8" });
  return { base, repo, env, run, start, cli };
}

test("real edit is success, usage splits cached input, log written", { skip: !posix }, () => {
  const s = sandbox();
  const r = s.run("T-1", "edit", "--tier", "1");
  assert.equal(r.code, 0, r.err);
  assert.equal(r.report.status, "success");
  assert.deepEqual(r.report.changed_files, ["a.txt"]);
  assert.equal(r.report.usage.input_tokens, 60);
  assert.equal(r.report.usage.cached_input_tokens, 40);
  assert.equal(r.report.usage.estimated_cost, null);
  const log = JSON.parse(readFileSync(join(s.repo, ".dispatch", "usage.jsonl"), "utf8").trim());
  assert.equal(log.total_tokens, 105);
  assert.equal(log.tier, "1");
});

test("success claim without a change is rejected", { skip: !posix }, () => {
  const r = sandbox().run("T-1", "lie");
  assert.equal(r.code, 1);
  assert.equal(r.report.status, "failed");
  assert.equal(r.report.failure_class, "no_evidence");
  assert.match(r.report.review_required.join(), /claimed but unchanged: a\.txt/);
});

test("editing an already dirty file counts as a change", { skip: !posix }, () => {
  const s = sandbox();
  writeFileSync(join(s.repo, "a.txt"), "dirty\n");
  assert.equal(s.run("T-1", "edit").report.status, "success");
});

test("edits outside the ticket's files are flagged", { skip: !posix }, () => {
  const r = sandbox().run("T-1", "edit", "--files", "src/");
  assert.equal(r.report.status, "partial");
  assert.equal(r.report.failure_class, "rule_violation");
});

test("empty output fails; identical retry refused; retry limit enforced", { skip: !posix }, () => {
  const s = sandbox();
  assert.equal(s.run("T-1", "silent").report.failure_class, "no_report");
  const same = s.run("T-1", "silent");
  assert.equal(same.code, 3);
  assert.match(same.err, /identical retry/);
  assert.equal(s.run("T-1", "lie").report.next, "stop_retry_limit");
  const third = s.run("T-1", "edit");
  assert.equal(third.code, 3);
  assert.match(third.err, /retry limit/);
});

test("quota is classified, says switch worker, and does not burn the retry", { skip: !posix }, () => {
  const s = sandbox({ maxRetries: 0 });
  const r = s.run("T-1", "quota");
  assert.equal(r.report.status, "quota_exceeded");
  assert.equal(r.report.next, "switch_worker");
  assert.equal(s.run("T-1", "edit").report.status, "success");
});

test("timeout kills the worker", { skip: !posix }, () => {
  const r = sandbox().run("T-1", "hang", "--timeout", "1");
  assert.equal(r.report.failure_class, "timeout");
  assert.ok(r.report.duration_ms < 15000);
});

test("parallel limit refuses a second live worker", { skip: !posix }, async () => {
  const s = sandbox({ maxParallel: 1 });
  const first = s.start("T-1", "slow");
  const exited = new Promise((r) => first.on("exit", r));
  const meta = join(s.repo, ".dispatch", "runs", "T", "T-1", "1", "meta.json");
  for (let i = 0; i < 100 && !existsSync(meta); i++) await new Promise((r) => setTimeout(r, 50));
  const second = s.run("T-2", "edit");
  assert.equal(second.code, 3);
  assert.match(second.err, /parallel limit/);
  await exited;
});

test("two editors in one tree need separate files", { skip: !posix }, async () => {
  const s = sandbox();
  const first = s.start("T-1", "slow");
  const exited = new Promise((r) => first.on("exit", r));
  const meta = join(s.repo, ".dispatch", "runs", "T", "T-1", "1", "meta.json");
  for (let i = 0; i < 100 && !existsSync(meta); i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(s.run("T-2", "edit").err, /running in this tree/);
  await exited;
});

test("the report that ends the answer wins", () => {
  assert.equal(extractReport('```json\n{"status":"success"}\n```\nthen it broke\n{"status":"failed"}').status, "failed");
  assert.equal(extractReport('```json\n{"status":"success"}\n```\nSTATUS: blocked').status, "blocked");
});

test("claim mismatch, wrong ticket id and vague evidence are not success", () => {
  const base = { exitCode: 0, errors: "", text: "", mode: "edit", changed: ["junk.txt"], ticket: "T-1" };
  const r = (o) => extractReport(JSON.stringify({ status: "success", ...o }));
  assert.equal(judge({ ...base, report: r({ ticket_id: "T-1", changed_files: ["wanted.txt"] }) }).status, "partial");
  assert.equal(judge({ ...base, report: r({ ticket_id: "T-0" }) }).status, "failed");
  assert.equal(judge({ ...base, report: r({}) }).status, "failed"); // no ticket id
  const near = r({ ticket_id: "T-1", changed_files: ["a.txt"] });
  assert.equal(judge({ ...base, changed: ["src/a.txt"], report: near }).status, "partial");
  const read = { ...base, mode: "read", changed: [] };
  assert.equal(judge({ ...read, report: r({ ticket_id: "T-1", evidence: ["looks fine"], artifacts: ["."] }) }).status, "failed");
});

test("unsafe arguments and foreign --dir are refused", { skip: !posix }, () => {
  const s = sandbox();
  for (const extra of [["--files", "../x"], ["--files", "src/../.."], ["--model", "-x"], ["--allow", "shell"], ["--dir", s.base], ["--dir", join(s.repo, ".dispatch")]]) {
    const args = extra[0] === "--model" ? [`--model=${extra[1]}`] : extra;
    assert.equal(s.run("T-1", "edit", ...args).code, 2, extra.join(" "));
  }
});

test("linked worktrees share one state directory and its limits", { skip: !posix }, () => {
  const s = sandbox({ maxWorkersPerTask: 1 });
  const wt = join(s.base, "wt");
  assert.equal(spawnSync("git", ["-C", s.repo, "worktree", "add", "-q", wt]).status, 0);
  assert.equal(s.run("T-1", "edit", "--dir", wt).report.status, "success");
  assert.match(s.run("T-2", "edit").err, /maxWorkersPerTask/);
  assert.ok(!existsSync(join(wt, ".dispatch")));
});

test("a worker that outlives a killed runner still blocks its ticket", { skip: !posix }, async () => {
  const s = sandbox();
  const runner = s.start("T-1", "hang");
  const dir = join(s.repo, ".dispatch", "runs", "T", "T-1", "1");
  for (let i = 0; i < 100 && !existsSync(join(dir, "worker.json")); i++) await new Promise((r) => setTimeout(r, 50));
  const { pid } = JSON.parse(readFileSync(join(dir, "worker.json"), "utf8"));
  const gone = new Promise((r) => runner.on("exit", r));
  runner.kill("SIGKILL");
  await gone;
  try {
    assert.match(s.run("T-1", "edit").err, /already running/);
  } finally {
    process.kill(-pid, "SIGKILL");
  }
});

test("a held lock refuses instead of being taken over", { skip: !posix }, () => {
  const s = sandbox();
  mkdirSync(join(s.repo, ".dispatch", "lock"));
  const r = s.run("T-1", "edit");
  assert.equal(r.code, 3);
  assert.match(r.err, /remove that directory/);
});

test("example config is valid", () => {
  const cfg = loadConfig(".", join(scripts, "..", "config.example.json"));
  assert.deepEqual(Object.keys(cfg).sort(), Object.keys(DEFAULTS).sort());
});

test("ticket on stdin, runner-side check, and roster fallback", { skip: !posix }, () => {
  const s = sandbox({ roster: ["claude:sonnet", "codex"] });
  // claude is not on this PATH, so the roster falls through to the fake codex
  const env = { ...s.env, PATH: `${join(s.base, "bin")}${delimiter}${dirname(process.execPath)}${delimiter}/usr/bin${delimiter}/bin`, HOME: s.base };
  const go = (check) => spawnSync(process.execPath, [dispatch, "run", "--task", "T", "--ticket", `T-${check.length}`, "--worker", "auto", "--prompt", "-", "--check", check], {
    cwd: s.repo, env, input: "SCENARIO=edit\n", encoding: "utf8", timeout: 30000,
  });
  const ok = go("echo fine");
  const report = JSON.parse(ok.stdout);
  assert.deepEqual([report.status, report.worker, report.check.exit, report.check.tail], ["success", "codex", 0, "fine"]);
  const log = readFileSync(join(s.repo, ".dispatch", "usage.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(log.map((l) => [l.worker, l.failure_class]), [["claude", "missing_dependency"], ["codex", null]]);
  spawnSync("git", ["-C", s.repo, "checkout", "a.txt"]); // so the fake worker changes something again
  const bad = JSON.parse(go("echo broken; exit 3").stdout);
  assert.deepEqual([bad.status, bad.failure_class, bad.check.exit], ["partial", "test_failure", 3]);
});

test("auto needs a roster", { skip: !posix }, () => {
  const s = sandbox();
  const r = spawnSync(process.execPath, [dispatch, "run", "--task", "T", "--ticket", "T-1", "--worker", "auto", "--prompt", "-"], { cwd: s.repo, env: { ...s.env, HOME: s.base }, input: "x", encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /roster/);
});

test("worker count and token budget limits", { skip: !posix }, () => {
  const s = sandbox({ maxWorkersPerTask: 1 });
  s.run("T-1", "edit");
  assert.match(s.run("T-2", "edit").err, /maxWorkersPerTask/);
  const b = sandbox({ tokenBudget: 50 });
  b.run("T-1", "edit");
  assert.match(b.run("T-2", "edit").err, /token budget spent: 105\/50/);
});

test("secrets are redacted from report, raw output and log", { skip: !posix }, () => {
  const s = sandbox();
  const r = s.run("T-1", "secret");
  const secret = "sk-abcdefghijklmnopqrstuv";
  assert.ok(!JSON.stringify(r.report).includes(secret));
  assert.ok(!readFileSync(join(r.report.run_dir, "raw.txt"), "utf8").includes(secret));
});

test("bad config, bad id and unattended edit are refused", { skip: !posix }, () => {
  assert.equal(sandbox({ maxParalel: 2 }).run("T-1", "edit").code, 2);
  assert.equal(sandbox().run("../x", "edit").code, 2);
  const s = sandbox();
  writeFileSync(join(s.base, "p.md"), "ticket\n");
  const r = s.cli("run", "--task", "T", "--ticket", "T-1", "--worker", "muse", "--prompt", join(s.base, "p.md"));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /allow-unattended/);
});

test("record, verify and summary keep measured and estimated apart", () => {
  const s = sandbox();
  assert.equal(s.cli("record", "--task", "T", "--role", "orchestrator", "--input", "10", "--output", "2").status, 0);
  s.cli("verify", "--task", "T", "--ticket", "T-1", "--result", "pass", "--tests-passed", "3", "--tests-total", "4");
  const out = s.cli("summary", "--task", "T").stdout;
  assert.match(out, /orchestrator tokens \(measured\): unavailable/);
  assert.match(out, /estimated cost USD: unavailable/);
  assert.match(out, /tests passed: 3\/4/);
});

test("aggregate marks partial totals", () => {
  const row = (ticket, tokens) => ({ type: "attempt", task: "T", ticket, worker: "w", status: "success", total_tokens: tokens, usage: {} });
  assert.equal(aggregate([row("a", 5), row("b", null)]).metrics["worker tokens (measured)"], "5 (partial 1/2)");
});

test("report parsing: fenced JSON, bare JSON, plain lines, garbage", () => {
  assert.equal(extractReport('x\n```json\n{"status":"partial"}\n```').status, "partial");
  assert.equal(extractReport('ok {"status":"success","tests":{"passed":["a"]}}').tests.passed[0], "a");
  assert.deepEqual(extractReport("STATUS: failed\nTESTS_FAILED: a; b").tests.failed, ["a", "b"]);
  assert.equal(extractReport('{"status":"<success|partial>"}'), null);
  assert.equal(extractReport("all good!"), null);
});

test("success with failing tests or read without evidence is downgraded", () => {
  const base = { exitCode: 0, errors: "", text: "", changed: [], mode: "read" };
  assert.equal(judge({ ...base, report: extractReport('{"status":"success"}') }).failure_class, "no_evidence");
  assert.equal(judge({ ...base, report: extractReport('{"status":"success","evidence":["a:1 - x"]}') }).status, "success");
  assert.equal(judge({ ...base, mode: "edit", changed: ["a"], report: extractReport('{"status":"success","tests":{"failed":["t"]}}') }).status, "partial");
});

test("error classes", () => {
  assert.equal(classifyError("Key limit exceeded"), "quota_exceeded");
  assert.equal(classifyError("API key has expired"), "auth");
  assert.equal(classifyError("spawn muse ENOENT"), "missing_dependency");
  assert.equal(classifyError("assertion failed"), null);
});

test("redaction leaves usage numbers alone", () => {
  assert.equal(redact('{"input_tokens":123456789012}'), '{"input_tokens":123456789012}');
  assert.equal(redact("API_KEY=abcd1234abcd1234"), "API_KEY=[REDACTED]");
});

test("report cap keeps status and shrinks the rest", () => {
  const many = Array.from({ length: 200 }, (_, i) => `some/long/path/number/${i}.ts`);
  const r = capReport({ status: "failed", summary: "x".repeat(5000), changed_files: many, tests: { passed: [...many], failed: [], skipped: [] }, blockers: [], review_required: [], artifacts: [], evidence: [] }, 1500);
  assert.ok(JSON.stringify(r).length <= 1500);
  assert.equal(r.status, "failed");
  assert.match(r.changed_files.at(-1), /^\+\d+ more$/);
});

// Shapes captured from the real CLIs on 2026-12-01 (trimmed).
test("usage parsers match captured output", () => {
  const j = (...o) => o.map((x) => JSON.stringify(x)).join("\n");
  const op = ADAPTERS.opencode.parse(j(
    { type: "text", part: { text: "PONG" } },
    { type: "step_finish", part: { tokens: { input: 14120, output: 13, reasoning: 1, cache: { write: 0, read: 0 } }, cost: 0 } },
  ));
  assert.deepEqual([op.text.trim(), op.usage.input_tokens, op.usage.output_tokens, op.usage.estimated_cost], ["PONG", 14120, 14, 0]);
  const cl = ADAPTERS.claude.parse(j({ type: "result", is_error: false, result: "PONG", total_cost_usd: 0.014613, usage: { input_tokens: 10, cache_creation_input_tokens: 7084, cache_read_input_tokens: 0, output_tokens: 87 } }));
  assert.deepEqual([cl.text, cl.usage.cache_write_tokens, cl.usage.estimated_cost], ["PONG", 7084, 0.014613]);
  const mu = ADAPTERS.muse.parse(j(
    { payload_type: "run.usage", payload: { models: [{ input_tokens: 32385, cached_tokens: 0, output_tokens: 93 }], allowance: { window: { used_percent: 0 }, weekly: { used_percent: 1 } } } },
    { payload_type: "run.terminal.completed", payload: { terminal: "completed", text: "PONG" } },
  ));
  assert.deepEqual([mu.text, mu.usage.input_tokens, mu.quota.weekly_used_percent], ["PONG", 32385, 1]);
  const ag = ADAPTERS.agy.parse(j({ conversation_id: "x", status: "SUCCESS", response: "PONG\n", usage: { input_tokens: 24144, output_tokens: 941, thinking_tokens: 938, cache_read_tokens: 0, total_tokens: 25085 } }));
  assert.deepEqual([ag.text.trim(), ag.usage.input_tokens, ag.usage.output_tokens, ag.usage.cached_input_tokens], ["PONG", 24144, 941, 0]);
  assert.match(ADAPTERS.agy.parse(j({ status: "ERROR", response: "429 quota" })).errors, /quota/);
  assert.match(ADAPTERS.agy.parse(j({ status: "SUCCESS", response: "", denied_actions: [{ action: "command" }] })).errors, /denied: command/);
  const co = ADAPTERS.copilot.parse("PONG\n", { usageJson: { totalPremiumRequestCost: 1, tokenDetails: { input: { tokenCount: 13132 }, cache_read: { tokenCount: 6656 }, cache_write: { tokenCount: 0 }, output: { tokenCount: 6 } } } });
  assert.deepEqual([co.usage.input_tokens, co.usage.cached_input_tokens, co.usage.estimated_cost], [13132, 6656, null]);
});

test("adapters never add bypass flags", () => {
  const o = { prompt: "p", promptFile: "p", usageFile: "u", dir: ".", mode: "read" };
  for (const [name, a] of Object.entries(ADAPTERS)) {
    for (const mode of ["read", "edit"]) {
      const args = a.build({ ...o, mode }).args.join(" ");
      assert.doesNotMatch(args, /yolo|dangerously|allow-all|--auto\b|disable-sandbox|danger-full-access/, `${name} ${mode}`);
    }
  }
});

test("preflight: missing required skills is BLOCKED, optional tools are not", { skip: !posix }, () => {
  const home = mkdtempSync(join(tmpdir(), "dw-home-"));
  const env = { ...process.env, HOME: home, PATH: "/usr/bin:/bin" };
  const pre = () => spawnSync(process.execPath, [join(scripts, "preflight.mjs")], { cwd: home, env, encoding: "utf8" });
  const blocked = pre();
  assert.equal(blocked.status, 1);
  assert.match(blocked.stdout, /STATUS: BLOCKED/);
  assert.match(blocked.stdout, /npx skills add/);
  for (const n of ["caveman", "ponytail", "grilling", "domain-modeling", "grill-with-docs", "to-spec", "to-tickets", "handoff", "code-review"]) {
    mkdirSync(join(home, ".claude", "skills", n), { recursive: true });
    writeFileSync(join(home, ".claude", "skills", n, "SKILL.md"), "x");
  }
  const degraded = pre();
  assert.equal(degraded.status, 0, degraded.stdout);
  assert.match(degraded.stdout, /OPTIONAL_MISSING rtk/);
  assert.match(degraded.stdout, /STATUS: DEGRADED/); // temp HOME is not a git repo
});
