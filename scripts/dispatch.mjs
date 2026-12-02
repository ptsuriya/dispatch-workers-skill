#!/usr/bin/env node
// Runs one ticket on one worker with a timeout and retry/parallel/budget limits, checks the
// report against the working tree, and appends one line to .dispatch/usage.jsonl.
// Node built-ins only. `node dispatch.mjs help` lists the commands.

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync,
  realpathSync, rmdirSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, posix as posixPath, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { ADAPTERS, emptyUsage } from "./adapters.mjs";

export const DEFAULTS = {
  maxWorkersPerTask: 6, // distinct tickets dispatched under one --task
  maxParallel: 3,
  maxRetries: 1, // per ticket, not counting fallbacks
  maxFallbacks: 2, // extra attempts allowed after quota / auth / missing-dependency failures
  timeoutSec: 900,
  reportMaxChars: 3000,
  escalateAfterFailures: 2, // capability or test failures before suggesting a stronger model
  tokenBudget: null, // soft: checked before each dispatch, per task
  costBudgetUsd: null, // soft, except claude which also gets --max-budget-usd
  roster: [], // for --worker auto: "worker" or "worker:model", cheapest first; next one on quota/auth/missing
};

const STATUSES = ["success", "partial", "failed", "blocked", "quota_exceeded"];
const INFRA = ["quota_exceeded", "auth", "missing_dependency"];
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

class Refused extends Error {
  constructor(message, code = 3) {
    super(message);
    this.code = code;
  }
}

// Settings come from ~/.config/dispatch-workers.json (per machine) then <project>/.dispatch/config.json.
export function loadConfig(root, file) {
  const paths = file ? [file] : [join(homedir(), ".config", "dispatch-workers.json"), join(root, ".dispatch", "config.json")];
  const merged = { ...DEFAULTS };
  for (const path of paths) {
    if (!existsSync(path)) {
      if (file) throw new Refused(`config not found: ${file}`, 2);
      continue;
    }
    let user;
    try {
      user = JSON.parse(readFileSync(path, "utf8"));
    } catch (e) {
      throw new Refused(`config is not valid JSON (${path}): ${e.message}`, 2);
    }
    for (const [k, v] of Object.entries(user)) {
      if (!(k in DEFAULTS)) throw new Refused(`unknown config key: ${k}`, 2);
      const zeroOk = k === "maxRetries" || k === "maxFallbacks";
      if (k === "roster") {
        if (!Array.isArray(v) || v.some((e) => typeof e !== "string" || !/^[a-z]+(:[A-Za-z0-9._/:@-]+)?$/.test(e))) {
          throw new Refused('config roster must be a list of "worker" or "worker:model" strings', 2);
        }
      } else if (!(DEFAULTS[k] === null && v === null) && (typeof v !== "number" || !Number.isFinite(v) || v < 0 || (v === 0 && !zeroOk))) {
        throw new Refused(`config ${k} must be a ${zeroOk ? "non-negative" : "positive"} number`, 2);
      }
    }
    Object.assign(merged, user);
  }
  return merged;
}

const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /(?<=\bBearer\s)[A-Za-z0-9._~+/=-]{16,}/g,
  /(?<=(?:api[_-]?key|secret|token|passw(?:or)?d)["']?\s{0,3}[=:]\s{0,3}["']?)[A-Za-z0-9._~+/-]{12,}/gi,
];
export const redact = (s) => SECRETS.reduce((t, re) => t.replace(re, "[REDACTED]"), String(s));

const git = (dir, args) => {
  const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
};

// Dirty files with a content hash, so a second edit to an already dirty file still counts.
function snapshot(dir) {
  const status = git(dir, ["status", "--porcelain=v1", "-z", "-uall", "--no-renames"]);
  if (status === null) return null;
  const top = git(dir, ["rev-parse", "--show-toplevel"]).trim();
  const files = new Map();
  for (const entry of status.split("\0").filter(Boolean)) {
    const path = entry.slice(3);
    if (path.startsWith(".dispatch/")) continue;
    const hash = existsSync(join(top, path)) ? git(top, ["hash-object", "--", path]) : "deleted";
    files.set(path, `${entry.slice(0, 2)} ${hash}`);
  }
  return { head: git(dir, ["rev-parse", "-q", "--verify", "HEAD"])?.trim() ?? "", files };
}

function changesBetween(dir, before, after) {
  if (!before || !after) return null;
  const changed = new Set();
  for (const p of new Set([...before.files.keys(), ...after.files.keys()])) {
    if (before.files.get(p) !== after.files.get(p)) changed.add(p);
  }
  if (before.head !== after.head && before.head) {
    for (const p of (git(dir, ["diff", "--name-only", before.head, after.head]) ?? "").split("\n")) {
      if (p) changed.add(p);
    }
  }
  return [...changed].sort();
}

const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => (typeof x === "string" ? x : JSON.stringify(x)));

function shapeReport(r) {
  const status = String(r?.status ?? "").trim().toLowerCase();
  if (!STATUSES.includes(status)) return null;
  return {
    ...(r.ticket_id ? { ticket_id: String(r.ticket_id) } : {}),
    status,
    summary: String(r.summary ?? ""),
    changed_files: list(r.changed_files),
    tests: { passed: list(r.tests?.passed), failed: list(r.tests?.failed), skipped: list(r.tests?.skipped) },
    blockers: list(r.blockers),
    review_required: list(r.review_required),
    artifacts: list(r.artifacts),
    evidence: list(r.evidence),
  };
}

// The report that ends the answer wins: fenced JSON, bare JSON or "STATUS: x" lines.
export function extractReport(text) {
  const found = []; // [position, report]
  const keep = (at, json) => {
    try {
      const shaped = shapeReport(JSON.parse(json));
      if (shaped) found.push([at, shaped]);
      return !!shaped;
    } catch {
      return false;
    }
  };
  for (const m of text.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)) keep(m.index + m[0].length, m[1]);
  const end = text.lastIndexOf("}");
  for (let i = text.lastIndexOf("{"); i >= 0 && end > i; i = i === 0 ? -1 : text.lastIndexOf("{", i - 1)) {
    if (keep(end, text.slice(i, end + 1))) break;
  }
  const hit = (name) => [...text.matchAll(new RegExp(`^${name}:[ \\t]*(.*)$`, "gim"))].at(-1);
  const field = (name) => hit(name)?.[1].trim();
  const split = (v) => (v && !/^(none|-)$/i.test(v) ? v.split(/\s*;\s*/) : []);
  const lines = shapeReport({
    ticket_id: field("TICKET"),
    status: field("STATUS"),
    summary: field("SUMMARY"),
    changed_files: split(field("CHANGED")),
    tests: { passed: split(field("TESTS_PASSED")), failed: split(field("TESTS_FAILED")), skipped: split(field("TESTS_SKIPPED")) },
    blockers: split(field("BLOCKERS")),
    evidence: split(field("EVIDENCE")),
  });
  if (lines) found.push([hit("STATUS").index, lines]);
  return found.sort((a, b) => a[0] - b[0]).at(-1)?.[1] ?? null;
}

export function classifyError(text) {
  if (/quota|rate.?limit|\b429\b|insufficient.{0,20}(credit|balance|fund)|usage limit|limit exceeded|out of credits|max.?budget/i.test(text)) return "quota_exceeded";
  if (/\b401\b|\b403\b|unauthorized|not logged in|log ?in required|api key.{0,30}(expired|invalid|missing)|invalid.{0,10}api key|authentication|no longer supported/i.test(text)) return "auth";
  if (/command not found|ENOENT|cannot find (module|package)|module not found|not installed|ECONNREFUSED/i.test(text)) return "missing_dependency";
  if (/context (length|window)|too many tokens|prompt is too long|maximum context/i.test(text)) return "invalid_context";
  return null;
}

const covers = (owner, path) => path === owner || path.startsWith(owner.endsWith("/") ? owner : `${owner}/`);
const fileList = (s) => (s ?? "").split(",").map((f) => f.trim().replace(/^\.\//, "")).filter(Boolean);

export function judge({ exitCode, timedOut, text, errors, report, mode, changed, headMoved, owned, ticket }) {
  const base = report ?? shapeReport({ status: "failed" });
  const claimed = base.changed_files.map((f) => posixPath.normalize(f));
  const out = { ...base, changed_files: changed ?? [], review_required: [...base.review_required] };
  const done = (status, failure_class = null) => ({ ...out, status, failure_class });

  const unproven = changed ? claimed.filter((c) => !changed.includes(c)) : [];
  if (unproven.length) out.review_required.push(`claimed but unchanged: ${unproven.join(", ")}`);
  if (headMoved) out.review_required.push("worker moved HEAD (commit/checkout is forbidden)");
  if (mode === "read" && changed?.length) out.review_required.push("files changed during a read-only ticket");
  const outside = owned?.length && changed ? changed.filter((f) => !owned.some((o) => covers(o, f))) : [];
  if (outside.length) out.review_required.push(`changed outside ticket files: ${outside.join(", ")}`);

  if (timedOut) return done("failed", "timeout");
  if (!report) {
    const cls = classifyError(errors) ?? "no_report";
    out.summary = redact((errors || text || "empty output").trim().slice(-400));
    return done(cls === "quota_exceeded" ? "quota_exceeded" : "failed", cls);
  }
  if (report.status === "quota_exceeded") return done("quota_exceeded", "quota_exceeded");
  const detail = `${report.summary}\n${report.blockers.join("\n")}`;
  if (report.status === "blocked") {
    return done("blocked", classifyError(detail) === "missing_dependency" ? "missing_dependency" : "invalid_context");
  }
  if (report.status !== "success") {
    return done(report.status, report.tests.failed.length ? "test_failure" : classifyError(detail) ?? "capability");
  }
  // A success claim has to survive these checks.
  if (ticket && report.ticket_id !== ticket) {
    out.review_required.push(`report names ticket ${report.ticket_id ?? "(none)"}`);
    return done("failed", "no_evidence");
  }
  if (report.tests.failed.length) return done("partial", "test_failure");
  if (mode === "edit" && changed && !changed.length) return done("failed", "no_evidence");
  const proof = report.evidence.some((e) => /[^\s:]+:\d+|https?:\/\/\S+/.test(e));
  if (mode === "read" && !proof) return done("failed", "no_evidence");
  if (mode === "edit" && !changed) {
    out.changed_files = claimed;
    out.review_required.push("not a git tree: changes unproven");
    return done("partial", "no_evidence");
  }
  if (exitCode !== 0) {
    out.review_required.push(`worker exited ${exitCode}`);
    return done("partial", classifyError(errors) ?? "capability");
  }
  if (headMoved || outside.length || (mode === "read" && changed?.length)) return done("partial", "rule_violation");
  if (mode === "edit" && unproven.length) return done("partial", "no_evidence");
  return done("success");
}

const total = (u) => {
  const parts = [u?.input_tokens, u?.cached_input_tokens, u?.cache_write_tokens, u?.output_tokens].filter((v) => typeof v === "number");
  return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
};

export function capReport(report, max) {
  const r = structuredClone(report);
  const size = () => JSON.stringify(r).length;
  const arrays = () => [r.changed_files, r.tests.passed, r.tests.failed, r.tests.skipped, r.blockers, r.review_required, r.artifacts, r.evidence];
  if (size() <= max) return r;
  r.truncated = true;
  r.summary = r.summary.slice(0, 400);
  for (const keep of [10, 4, 2, 1]) {
    if (size() <= max) break;
    for (const a of arrays()) {
      for (let i = 0; i < a.length; i++) a[i] = a[i].slice(0, keep > 2 ? 200 : 100);
      const extra = a.length - keep;
      if (extra > 0 && !(extra === 1 && /^\+\d+ more$/.test(a[keep]))) {
        const dropped = a.splice(keep);
        const prior = /^\+(\d+) more$/.exec(dropped.at(-1));
        a.push(`+${dropped.length + (prior ? Number(prior[1]) - 1 : 0)} more`);
      }
    }
  }
  if (size() > max) r.summary = r.summary.slice(0, 100);
  return r;
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};

const readJson = (p) => {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
};

const subdirs = (p) => (existsSync(p) ? readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []);

function allAttempts(state) {
  const runs = join(state, "runs");
  return subdirs(runs).flatMap((task) =>
    subdirs(join(runs, task)).flatMap((ticket) =>
      subdirs(join(runs, task, ticket)).map((n) => {
        const dir = join(runs, task, ticket, n);
        const meta = readJson(join(dir, "meta.json"));
        const result = readJson(join(dir, "result.json"));
        const worker = readJson(join(dir, "worker.json"))?.pid;
        // Negative pid = the whole process group, which outlives a killed runner.
        const running = !result && !!meta && (alive(meta.pid) || (!!worker && alive(process.platform === "win32" ? worker : -worker)));
        return { task, ticket, n: Number(n), dir, meta, result, running };
      }),
    ),
  );
}

function ensureState(root) {
  const state = join(root, ".dispatch");
  mkdirSync(state, { recursive: true });
  if (!existsSync(join(state, ".gitignore"))) writeFileSync(join(state, ".gitignore"), "*\n");
  return state;
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Short critical section so two parallel dispatches cannot both pass the same limit.
// A lock is never taken over: stealing one safely is harder than asking for it to be removed.
function withLock(state, fn) {
  const lock = join(state, "lock");
  for (let i = 0; ; i++) {
    try {
      mkdirSync(lock);
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      if (i >= 200) throw new Refused(`${lock} is held; if no dispatch is starting, remove that directory`);
      sleep(50);
    }
  }
  try {
    return fn();
  } finally {
    rmdirSync(lock);
  }
}

function reserve(state, cfg, meta, reason) {
  return withLock(state, () => {
    const all = allAttempts(state);
    const running = all.filter((a) => a.running);
    const task = all.filter((a) => a.task === meta.task);
    const ticket = task.filter((a) => a.ticket === meta.ticket);
    if (ticket.some((a) => a.running)) throw new Refused(`ticket ${meta.ticket} is already running`);
    if (running.length >= cfg.maxParallel) throw new Refused(`parallel limit ${cfg.maxParallel} reached; wait for a worker to finish`);
    const clash = running.find((a) => a.meta.dir === meta.dir && (a.meta.mode === "edit" || meta.mode === "edit"));
    if (clash) throw new Refused(`ticket ${clash.ticket} is running in this tree and one of the two edits; wait, or use a --dir worktree`);
    const tickets = new Set(task.map((a) => a.ticket));
    if (!tickets.has(meta.ticket) && tickets.size >= cfg.maxWorkersPerTask) {
      throw new Refused(`task ${meta.task} already used ${tickets.size} workers (maxWorkersPerTask)`);
    }
    const infra = ticket.filter((a) => INFRA.includes(a.result?.failure_class)).length;
    if (ticket.length - infra >= 1 + cfg.maxRetries || ticket.length >= 1 + cfg.maxRetries + cfg.maxFallbacks) {
      throw new Refused(`ticket ${meta.ticket} hit its retry limit after ${ticket.length} attempt(s); split it, rewrite it, or ask the user`);
    }
    const same = ticket.find((a) => a.meta?.hash === meta.hash && a.result?.status !== "success");
    if (same && !reason) {
      throw new Refused(`identical retry of failed attempt ${same.n} (${same.result?.failure_class ?? "crashed"}); change the ticket, worker, model or timeout, or pass --reason "<what was fixed>"`);
    }
    const usages = task.map((a) => a.result?.usage);
    const tokens = usages.reduce((s, u) => s + (total(u) ?? 0), 0);
    const cost = usages.reduce((s, u) => s + (u?.estimated_cost ?? 0), 0);
    if (cfg.tokenBudget !== null && tokens >= cfg.tokenBudget) throw new Refused(`token budget spent: ${tokens}/${cfg.tokenBudget}`);
    if (cfg.costBudgetUsd !== null && cost >= cfg.costBudgetUsd) throw new Refused(`cost budget spent: $${cost.toFixed(4)}/$${cfg.costBudgetUsd}`);
    const n = Math.max(0, ...ticket.map((a) => a.n)) + 1;
    const dir = join(state, "runs", meta.task, meta.ticket, String(n));
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeFileSync(join(dir, "meta.json"), JSON.stringify(meta));
    const failures = ticket.filter((a) => ["capability", "test_failure", "no_report", "no_evidence"].includes(a.result?.failure_class)).length;
    return {
      n,
      dir,
      failures,
      used: ticket.length + 1,
      infra,
      remainingCost: cfg.costBudgetUsd === null ? null : cfg.costBudgetUsd - cost,
    };
  });
}

function nextStep(cls, { failures, used, infra }, cfg) {
  if (!cls) return "verify";
  const infraNow = infra + (INFRA.includes(cls) ? 1 : 0);
  if (used - infraNow >= 1 + cfg.maxRetries || used >= 1 + cfg.maxRetries + cfg.maxFallbacks) return "stop_retry_limit";
  if (INFRA.includes(cls)) return "switch_worker";
  if (cls === "timeout") return "split_ticket_or_raise_timeout";
  if (cls === "invalid_context") return "fix_ticket";
  if (cls === "rule_violation") return "inspect_diff";
  return failures + 1 >= cfg.escalateAfterFailures ? "escalate_model" : "retry_with_failure_details";
}

const contract = (ticket, mode, max) => `

---
## Worker rules
Reply terse. Smallest working change. No git add/commit/push/checkout/stash/clean/reset, no ssh, no rm -rf, no deploy. ${mode === "read" ? "Read-only ticket: change no files." : "Edit only the files this ticket names."} Never print secrets. Put large output in a file and list it under artifacts.

## Report (required, last thing you write)
One fenced json block, under ${max} characters, no source code in it:
\`\`\`json
{"ticket_id":"${ticket}","status":"<success|partial|failed|blocked|quota_exceeded>","summary":"","changed_files":[],"tests":{"passed":[],"failed":[],"skipped":[]},"blockers":[],"review_required":[],"artifacts":[],"evidence":[]}
\`\`\`
success only if the work is really done: ${mode === "read" ? 'give proof in evidence ("path:line - finding")' : "files changed on disk"}. List a test under passed only if you ran it. If you cannot write JSON, end with lines "TICKET: ${ticket}", "STATUS: ...", "SUMMARY: ...", "TESTS_FAILED: a; b", "EVIDENCE: a; b".
`;

function execute(cmd, args, { cwd, stdin, timeoutMs, outFile, errFile, pidFile }) {
  return new Promise((done) => {
    const out = openSync(outFile, "w", 0o600);
    const err = openSync(errFile, "w", 0o600);
    const posix = process.platform !== "win32";
    const child = spawn(cmd, args, { cwd, detached: posix, stdio: [stdin === undefined ? "ignore" : "pipe", out, err] });
    if (child.pid) writeFileSync(pidFile, JSON.stringify({ pid: child.pid }));
    let timedOut = false;
    let spawnError = "";
    const kill = (signal) => {
      try {
        if (posix) process.kill(-child.pid, signal);
        else spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"]);
      } catch {}
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill("SIGTERM");
      setTimeout(() => kill("SIGKILL"), 3000).unref();
    }, timeoutMs);
    const onSignal = () => {
      kill("SIGKILL");
      spawnError = "interrupted";
    };
    process.once("SIGINT", onSignal);
    process.once("SIGTERM", onSignal);
    let settled = false;
    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
      if (child.pid) kill("SIGKILL"); // stray grandchildren
      closeSync(out);
      closeSync(err);
      done({ exitCode: code, timedOut, spawnError });
    };
    child.on("error", (e) => {
      spawnError = e.message;
      finish(127);
    });
    child.on("exit", (code) => finish(code ?? 1));
    if (stdin !== undefined) {
      child.stdin.on("error", () => {});
      child.stdin.end(stdin);
    }
  });
}

const MODEL = /^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/;
const ALLOW = /^(write|shell\([^()]+\)|command\([^()]+\))$/;

const commonDir = (dir) => {
  const out = git(dir, ["rev-parse", "--git-common-dir"])?.trim();
  return out ? realpathSync(resolve(dir, out)) : null;
};

// Limits and logs live in the main worktree, so every linked worktree shares them.
function stateRoot(here) {
  const common = commonDir(here);
  return common?.endsWith(".git") ? dirname(common) : here;
}

function ownedFiles(value) {
  return fileList(value).map((f) => {
    const clean = posixPath.normalize(f.replaceAll("\\", "/"));
    if (posixPath.isAbsolute(clean) || clean === "." || clean === ".." || clean.startsWith("../")) {
      throw new Refused(`--files takes paths inside the repository, relative to its top: ${f}`, 2);
    }
    return clean;
  });
}

const need = (o, ...keys) => {
  for (const k of keys) if (!o[k]) throw new Refused(`missing --${k}`, 2);
  for (const k of ["task", "ticket"]) if (o[k] && !ID.test(o[k])) throw new Refused(`--${k} may use letters, digits, . _ - (max 64)`, 2);
};

const append = (state, record) => appendFileSync(join(state, "usage.jsonl"), `${redact(JSON.stringify({ ts: new Date().toISOString(), ...record }))}\n`);

async function run(o, root, here) {
  need(o, "task", "ticket", "prompt");
  const mode = o.mode ?? "edit";
  if (!["read", "edit"].includes(mode)) throw new Refused("--mode is read or edit", 2);
  if (o.model !== undefined && !MODEL.test(o.model)) throw new Refused(`bad --model: ${o.model}`, 2);
  const bad = o.allow?.find((a) => !ALLOW.test(a));
  if (bad) throw new Refused(`--allow takes write, shell(<command>) or command(<target>): ${bad}`, 2);
  const files = ownedFiles(o.files);
  const cfg = loadConfig(root, o.config);
  if (o.timeout !== undefined) {
    cfg.timeoutSec = Number(o.timeout);
    if (!(cfg.timeoutSec > 0)) throw new Refused("--timeout must be seconds > 0", 2);
  }
  if (o.prompt !== "-" && !existsSync(o.prompt)) throw new Refused(`prompt file not found: ${o.prompt}`, 2);
  const ticketText = readFileSync(o.prompt === "-" ? 0 : o.prompt, "utf8"); // "-" = stdin, so a heredoc can hold the ticket
  if (!ticketText.trim()) throw new Refused("prompt is empty", 2);
  const wanted = resolve(o.dir ?? here);
  if (!existsSync(wanted)) throw new Refused(`--dir not found: ${wanted}`, 2);
  const dir = realpathSync(wanted);
  if (commonDir(root)) {
    const top = git(dir, ["rev-parse", "--show-toplevel"])?.trim();
    if (commonDir(dir) !== commonDir(root) || !top || realpathSync(top) !== dir) {
      throw new Refused("--dir must be the top of this repository or of one of its worktrees", 2);
    }
  }
  // A leading "-" would be read as an option by CLIs that take the prompt as an argument.
  const prompt = `${ticketText.startsWith("-") ? "Ticket:\n" : ""}${ticketText}${contract(o.ticket, mode, cfg.reportMaxChars)}`;
  const state = ensureState(root);
  const auto = !o.worker || o.worker === "auto";
  const roster = auto ? cfg.roster.map((e) => ({ worker: e.split(":")[0], model: e.includes(":") ? e.slice(e.indexOf(":") + 1) : undefined })) : [{ worker: o.worker, model: o.model }];
  if (!roster.length) throw new Refused('no worker: pass --worker, or set "roster" in .dispatch/config.json (see config.example.json)', 2);
  for (const e of roster) {
    if (!ADAPTERS[e.worker]) throw new Refused(`unknown worker ${e.worker}; known: ${Object.keys(ADAPTERS).join(", ")}`, 2);
  }
  let safe;
  for (const entry of roster) {
    try {
      safe = await attempt({ o, root, cfg, state, dir, files, mode, prompt, ...entry, auto });
    } catch (e) {
      if (!(e instanceof Refused) || !safe) throw e;
      safe.next = "stop_retry_limit"; // limit hit while falling back: report the last real result
      break;
    }
    if (!INFRA.includes(safe.failure_class)) break;
  }
  console.log(JSON.stringify(capReport(safe, cfg.reportMaxChars)));
  return safe.status === "success" ? 0 : 1;
}

function runCheck(cmd, dir, timeoutSec) {
  const r = spawnSync(cmd, { cwd: dir, shell: true, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: timeoutSec * 1000, maxBuffer: 64 * 1024 * 1024 });
  const lines = redact(`${r.stdout ?? ""}\n${r.stderr ?? ""}`).split("\n").map((l) => l.trimEnd()).filter(Boolean);
  const exit = r.status ?? 1;
  return { cmd: cmd.slice(0, 120), exit, tail: lines.slice(exit === 0 ? -2 : -12).join("\n").slice(-600) };
}

async function attempt({ o, root, cfg, state, dir, files, mode, prompt, worker, model, auto }) {
  const adapter = ADAPTERS[worker];
  if (mode === "edit" && adapter.unattendedEdit && !o["allow-unattended"]) {
    if (auto) return { ...skipped(o, worker, model), summary: `${worker} needs --allow-unattended to edit` };
    throw new Refused(`${worker} cannot edit headless without ${adapter.unattendedEdit}; get the user's OK, then pass --allow-unattended`, 2);
  }
  const hash = createHash("sha256").update(JSON.stringify([worker, model ?? "", mode, cfg.timeoutSec, prompt])).digest("hex");
  const meta = { task: o.task, ticket: o.ticket, pid: process.pid, hash, dir, mode };
  const slot = reserve(state, cfg, meta, o.reason);

  const file = (name) => join(slot.dir, name);
  writeFileSync(file("prompt.md"), prompt, { mode: 0o600 });
  const built = adapter.build({
    prompt, promptFile: file("prompt.md"), usageFile: file("usage.json"), model, mode, dir,
    network: o.network, allow: o.allow, maxCostUsd: slot.remainingCost,
  });
  const started = Date.now();
  const configFile = join(root, ".dispatch", "config.json");
  const configBefore = existsSync(configFile) ? readFileSync(configFile, "utf8") : null;
  const before = snapshot(dir);
  const exec = await execute(worker, built.args, {
    cwd: dir, stdin: built.stdin, timeoutMs: cfg.timeoutSec * 1000, outFile: file("raw.txt"), errFile: file("err.txt"), pidFile: file("worker.json"),
  });
  const after = snapshot(dir);
  const stdout = readFileSync(file("raw.txt"), "utf8");
  const stderr = readFileSync(file("err.txt"), "utf8");
  const parsed = adapter.parse(stdout, { usageJson: readJson(file("usage.json")) });
  // stderr is noisy even on success, so it only feeds classification when something failed.
  const errors = [exec.spawnError, parsed.errors, exec.exitCode !== 0 || !parsed.text ? stderr.slice(-4000) : ""].filter(Boolean).join("\n");
  const verdict = judge({
    ...exec, text: parsed.text, errors, report: extractReport(parsed.text), mode,
    changed: changesBetween(dir, before, after),
    headMoved: !!before && !!after && before.head !== after.head,
    owned: files,
    ticket: o.ticket,
  });
  if ((existsSync(configFile) ? readFileSync(configFile, "utf8") : null) !== configBefore) {
    verdict.review_required.push(".dispatch/config.json changed during the run");
    if (verdict.status === "success") Object.assign(verdict, { status: "partial", failure_class: "rule_violation" });
  }
  // The runner runs the ticket's check itself, so the orchestrator does not need extra turns to do it.
  let check;
  if (o.check && mode === "edit" && ["success", "partial"].includes(verdict.status)) {
    check = runCheck(o.check, dir, cfg.timeoutSec);
    if (check.exit !== 0 && verdict.status === "success") Object.assign(verdict, { status: "partial", failure_class: "test_failure" });
  }

  // Keep full output on disk, minus anything that looks like a secret.
  for (const name of ["prompt.md", "raw.txt", "err.txt"]) writeFileSync(file(name), redact(readFileSync(file(name), "utf8")));
  writeFileSync(file("answer.md"), redact(parsed.text));

  const spent = total(parsed.usage);
  const report = {
    ticket_id: o.ticket,
    ...verdict,
    next: nextStep(verdict.failure_class, slot, cfg),
    ...(check ? { check } : {}),
    worker,
    model: model ?? null,
    attempt: slot.n,
    duration_ms: Date.now() - started,
    usage: parsed.usage,
    ...(parsed.quota ? { quota: parsed.quota } : {}),
    run_dir: slot.dir,
  };
  const safe = JSON.parse(redact(JSON.stringify(report)));
  writeFileSync(file("result.json"), JSON.stringify(safe, null, 2));
  append(state, {
    type: "attempt", task: o.task, ticket: o.ticket, tier: o.tier ?? null, worker, model: safe.model, mode,
    attempt: slot.n, duration_ms: safe.duration_ms, status: safe.status, failure_class: safe.failure_class,
    changed: safe.changed_files.length, usage: parsed.usage, total_tokens: spent, quota: parsed.quota ?? null,
    check_exit: check ? check.exit : null,
  });
  return safe;
}

const skipped = (o, worker, model) => ({
  ticket_id: o.ticket, status: "failed", failure_class: "auth", next: "switch_worker", worker, model: model ?? null,
  changed_files: [], tests: { passed: [], failed: [], skipped: [] }, blockers: [], review_required: [], artifacts: [], evidence: [],
});

const optionalNumber = (o, key) => {
  if (o[key] === undefined) return null;
  const n = Number(o[key]);
  if (!Number.isFinite(n) || n < 0) throw new Refused(`--${key} must be a non-negative number`, 2);
  return n;
};

// Orchestrator and subagent usage, which no adapter run can see.
function record(o, root) {
  need(o, "task", "role");
  if (!["orchestrator", "worker"].includes(o.role)) throw new Refused("--role is orchestrator or worker", 2);
  let usage = emptyUsage();
  if (o.file) {
    if (!ADAPTERS[o.worker]) throw new Refused("--file needs --worker to pick a parser", 2);
    usage = ADAPTERS[o.worker].parse(readFileSync(o.file, "utf8"), { usageJson: o["usage-file"] ? readJson(o["usage-file"]) : null }).usage;
  } else {
    usage.input_tokens = optionalNumber(o, "input");
    usage.cached_input_tokens = optionalNumber(o, "cached");
    usage.cache_write_tokens = optionalNumber(o, "cache-write");
    usage.output_tokens = optionalNumber(o, "output");
    usage.estimated_cost = optionalNumber(o, "cost");
    if (usage.estimated_cost !== null) usage.cost_source = "estimate";
  }
  const source = o.file ? "measured" : o.source ?? "estimated";
  if (!["measured", "estimated"].includes(source)) throw new Refused("--source is measured or estimated", 2);
  append(ensureState(root), {
    type: "usage", task: o.task, ticket: o.ticket ?? null, tier: o.tier ?? null, role: o.role, worker: o.worker ?? null,
    model: o.model ?? null, duration_ms: optionalNumber(o, "duration-ms"), source, usage, total_tokens: total(usage),
  });
  console.log(`recorded ${o.role} usage (${total(usage) === null ? "unavailable" : source})`);
  return 0;
}

function verify(o, root) {
  need(o, "task", "ticket", "result");
  if (!["pass", "fail"].includes(o.result)) throw new Refused("--result is pass or fail", 2);
  append(ensureState(root), {
    type: "verify", task: o.task, ticket: o.ticket, result: o.result,
    tests_passed: optionalNumber(o, "tests-passed"), tests_total: optionalNumber(o, "tests-total"), note: o.note ?? null,
  });
  console.log(`verification ${o.result} recorded for ${o.ticket}`);
  return 0;
}

export function aggregate(records) {
  const attempts = records.filter((r) => r.type === "attempt");
  const extra = records.filter((r) => r.type === "usage");
  const verifies = records.filter((r) => r.type === "verify");
  const lastBy = (rows) => [...new Map(rows.map((r) => [`${r.task}/${r.ticket}`, r])).values()];
  const finals = lastBy(attempts);
  const checks = lastBy(verifies);
  // Sum of measured values, or "unavailable"; says how many rows had a number.
  const sum = (rows, pick) => {
    const values = rows.map(pick).filter((v) => typeof v === "number");
    if (!values.length) return "unavailable";
    const s = Math.round(values.reduce((a, b) => a + b, 0) * 1e6) / 1e6;
    return values.length === rows.length ? s : `${s} (partial ${values.length}/${rows.length})`;
  };
  const measured = (r) => r.type === "attempt" || r.source === "measured";
  const orchestrator = extra.filter((r) => r.role === "orchestrator");
  const workers = [...attempts, ...extra.filter((r) => r.role === "worker")];
  const real = (r) => (measured(r) ? r.total_tokens : null);
  const rate = (rows, ok) => (rows.length ? `${rows.filter(ok).length}/${rows.length}` : "unavailable");
  const tests = checks.filter((r) => r.tests_total > 0 && r.tests_passed !== null);
  const history = {};
  for (const r of attempts) {
    const k = `${r.worker} ${r.model ?? "(default)"}`;
    history[k] ??= { ok: 0, n: 0 };
    history[k].n++;
    if (r.status === "success") history[k].ok++;
  }
  return {
    metrics: {
      "tiers": [...new Set(records.map((r) => r.tier).filter((t) => t !== null && t !== undefined))].join(",") || "unavailable",
      "orchestrator tokens (measured)": sum(orchestrator, real),
      "worker tokens (measured)": sum(workers, real),
      "total tokens (measured)": orchestrator.length ? sum([...orchestrator, ...workers], real) : "unavailable",
      "uncached input": sum([...orchestrator, ...workers], (r) => (measured(r) ? r.usage?.input_tokens : null)),
      "cached input": sum([...orchestrator, ...workers], (r) => (measured(r) ? r.usage?.cached_input_tokens : null)),
      "estimated cost USD": sum([...orchestrator, ...workers], (r) => r.usage?.estimated_cost),
      "worker time ms": sum(attempts, (r) => r.duration_ms),
      "attempts": attempts.length,
      "retries": attempts.length - finals.length,
      "reported success": rate(finals, (r) => r.status === "success"),
      "verified pass": rate(checks, (r) => r.result === "pass"),
      "tests passed": tests.length ? `${tests.reduce((s, r) => s + r.tests_passed, 0)}/${tests.reduce((s, r) => s + r.tests_total, 0)}` : "unavailable",
    },
    history,
  };
}

function summary(o, root) {
  const read = (path) => {
    if (!existsSync(path)) throw new Refused(`no log at ${path}`, 2);
    return readFileSync(path, "utf8").split("\n").filter(Boolean).flatMap((l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return [];
      }
    }).filter((r) => !o.task || r.task === o.task);
  };
  const a = aggregate(read(o.log ?? join(root, ".dispatch", "usage.jsonl")));
  const b = o.compare ? aggregate(read(o.compare)) : null;
  if (b) console.log("metric | log | compare");
  for (const [k, v] of Object.entries(a.metrics)) console.log(b ? `${k} | ${v} | ${b.metrics[k]}` : `${k}: ${v}`);
  for (const [label, h] of [["history", a.history], ...(b ? [["history (compare)", b.history]] : [])]) {
    for (const [k, v] of Object.entries(h)) console.log(`${label}: ${k} -> ${v.ok}/${v.n} success`);
  }
  return 0;
}

const HELP = `dispatch.mjs <command>
  run     --task ID --ticket ID --worker ${Object.keys(ADAPTERS).join("|")}|auto --prompt FILE|-   (- = ticket on stdin)
          [--check "node --test"] (runner runs it after the worker and reports exit + tail)
          [--model M] [--mode edit|read] [--dir WORKTREE] [--files a,b/] [--tier 0-3] [--timeout SEC]
          [--network (codex)] [--allow-unattended (muse, copilot edit)] [--allow 'shell(npm)' (copilot) | 'command(node)' (agy)]
          [--reason TEXT (identical retry)] [--config FILE]
  verify  --task ID --ticket ID --result pass|fail [--tests-passed N --tests-total N] [--note TEXT]
  record  --task ID --role orchestrator|worker (--worker W --file OUTPUT | --input N --output N [--cached N]
          [--cache-write N] [--cost USD] [--source measured|estimated]) [--model M] [--tier N] [--duration-ms N]
  summary [--task ID] [--log FILE] [--compare FILE]
Exit: 0 success, 1 worker not successful, 2 bad input, 3 refused by a limit.`;

export async function main(argv) {
  const text = [
    "task", "ticket", "worker", "prompt", "model", "mode", "dir", "files", "tier", "timeout", "reason", "config",
    "result", "tests-passed", "tests-total", "note", "role", "file", "usage-file", "input", "cached", "cache-write",
    "output", "cost", "source", "duration-ms", "log", "compare", "check",
  ];
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        ...Object.fromEntries(text.map((k) => [k, { type: "string" }])),
        network: { type: "boolean" },
        "allow-unattended": { type: "boolean" },
        allow: { type: "string", multiple: true },
      },
    });
    const command = { run, record, verify, summary }[positionals[0]];
    if (!command) {
      console.log(HELP);
      return positionals[0] === "help" ? 0 : 2;
    }
    const here = git(process.cwd(), ["rev-parse", "--show-toplevel"])?.trim() || process.cwd();
    return await command(values, stateRoot(here), here);
  } catch (e) {
    if (e instanceof Refused || e.code?.startsWith?.("ERR_PARSE_ARGS")) {
      console.error(`refused: ${e.message}`);
      return e.code === 3 ? 3 : 2;
    }
    throw e;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
