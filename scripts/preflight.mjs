#!/usr/bin/env node
// Preflight for the dispatch-workers skill. Read-only: installs nothing, edits no config.
// Overall status: READY | OPTIONAL_MISSING | DEGRADED | BLOCKED. Exit 1 only when BLOCKED.
// `--brief` prints only problems. `--probe codex,opencode:provider/model` also sends a one-line prompt (spends tokens).
// Cross-platform. Needs only Node, which `npx` already requires.

import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { ADAPTERS } from "./adapters.mjs";
import { loadConfig } from "./dispatch.mjs";

// name -> install command (source found with `npx skills find <name>`)
const REQUIRED = {
  caveman: "npx skills add juliusbrussee/caveman@caveman",
  ponytail: "npx skills add dietrichgebert/ponytail@ponytail",
  grilling: "npx skills add mattpocock/skills@grilling",
  "domain-modeling": "npx skills add mattpocock/skills@domain-modeling",
  "grill-with-docs": "npx skills add mattpocock/skills@grill-with-docs",
  "to-spec": "npx skills add mattpocock/skills@to-spec",
  "to-tickets": "npx skills add mattpocock/skills@to-tickets",
  handoff: "npx skills add mattpocock/skills@handoff",
  "code-review": "npx skills add mattpocock/skills@code-review",
};
const OPTIONAL = ["wayfinder", "implement", "diagnosing-bugs", "tdd"];

const home = homedir();
const DIRS = [
  join(".claude", "skills"),
  join(".agents", "skills"),
  join(home, ".claude", "skills"),
  join(home, ".agents", "skills"),
];
const skillFile = (name) => DIRS.map((d) => join(d, name, "SKILL.md")).find((f) => existsSync(f));

const haveCli = (name) =>
  spawnSync(process.platform === "win32" ? "where" : "which", [name], { stdio: "ignore" }).status === 0;

// Run a command and return its output, or null on any failure. Never waits on stdin.
const run = (cmd, args, { timeout = 15000, input, cwd } = {}) => {
  const r = spawnSync(cmd, args, {
    encoding: "utf8",
    input,
    cwd,
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    timeout,
    maxBuffer: 16 * 1024 * 1024,
  });
  const clean = (s) => String(s ?? "").replace(/\x1b\[[0-9;]*m/g, "");
  return r.status === 0 ? { out: clean(r.stdout), all: clean(`${r.stdout}\n${r.stderr}`) } : null;
};

const read = (path) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
};

const RANK = ["READY", "OPTIONAL_MISSING", "DEGRADED", "BLOCKED"];
let overall = "READY";
const brief = process.argv.includes("--brief"); // only problems, plus the usable workers: for the orchestrator
const line = (status, text) => {
  if (RANK.indexOf(status) > RANK.indexOf(overall)) overall = status;
  if (!brief || status !== "READY") console.log(`${status.padEnd(16)} ${text}`);
};
const note = (text) => brief || console.log(`${"note".padEnd(16)} ${text}`);

// config and git
const top = run("git", ["rev-parse", "--show-toplevel"])?.out.trim();
try {
  loadConfig(top || process.cwd());
  line("READY", `config: ${existsSync(join(top || ".", ".dispatch", "config.json")) ? ".dispatch/config.json valid" : "defaults"}`);
} catch (e) {
  line("BLOCKED", `config: ${e.message}`);
}
if (!top) line("DEGRADED", "git: not a repository (worker changes cannot be proven, no worktrees)");
else if (!run("git", ["rev-parse", "--verify", "HEAD"])) line("DEGRADED", "git: no commit yet (worktrees unavailable)");
else {
  const dirty = (run("git", ["status", "--porcelain"])?.out ?? "").split("\n").filter(Boolean).length;
  const worktrees = run("git", ["worktree", "list"]);
  if (!worktrees) line("DEGRADED", "git: worktree command failed");
  else line("READY", `git: repo, ${dirty} dirty path(s)${dirty ? " (worktrees start from HEAD, without them)" : ""}, worktrees ok`);
}

// skills
const missing = Object.keys(REQUIRED).filter((n) => !skillFile(n));
const present = Object.keys(REQUIRED).filter((n) => skillFile(n));
if (present.length) line("READY", `required skills: ${present.join(" ")}`);
for (const n of missing) line("BLOCKED", `required skill ${n} missing  ->  ${REQUIRED[n]}`);
const absent = OPTIONAL.filter((n) => !skillFile(n));
if (absent.length) line("OPTIONAL_MISSING", `optional skills: ${absent.join(" ")}`);
const userOnly = [...present, ...OPTIONAL].filter((n) => /^disable-model-invocation:\s*true/m.test(read(skillFile(n) ?? "")));
if (userOnly.length) note(`user-invoked only (read their SKILL.md or ask the user to run them): ${userOnly.join(" ")}`);

// workers
const hint = (name) => {
  if (name === "codex") {
    const r = run("codex", ["login", "status"]);
    return r ? r.all.trim().split("\n").find((l) => /logged in/i.test(l)) ?? "login ok" : null;
  }
  if (name === "opencode") {
    const providers = [...(run("opencode", ["auth", "list"])?.all ?? "").matchAll(/^●\s+(.+?)\s+(?:oauth|api)\s*$/gm)].map((m) => m[1]);
    const free = (run("opencode", ["models"])?.out ?? "").split("\n").filter((l) => /free/i.test(l)).length;
    return `providers: ${providers.join(", ") || "none"}; free models: ${free}`;
  }
  return "login not checked (use --probe)";
};

const usable = [];
for (const [name, adapter] of Object.entries(ADAPTERS)) {
  if (!haveCli(name)) {
    line("OPTIONAL_MISSING", `worker ${name}: not installed`);
    continue;
  }
  const version = run(name, ["--version"])?.all.trim().split("\n")[0].replace(/\.$/, "") ?? "version unknown";
  const [helpArgs, flags] = adapter.help;
  const help = run(name, helpArgs)?.all ?? "";
  const lacking = flags.filter((f) => !help.includes(f));
  const account = hint(name);
  if (lacking.length) line("DEGRADED", `worker ${name} (${version}): help lacks ${lacking.join(" ")}; adapter may fail`);
  else if (account === null) line("DEGRADED", `worker ${name} (${version}): not logged in`);
  else {
    usable.push(name);
    line("READY", `worker ${name} (${version}): ${account}`);
  }
}
if (!usable.length) line("DEGRADED", "no usable worker CLI: do small work directly or use your own subagents");
const local = haveCli("ollama") ? (run("ollama", ["list"])?.out ?? "").split("\n").slice(1).filter(Boolean).length : null;
if (local !== null) line(local ? "READY" : "OPTIONAL_MISSING", `local models (ollama): ${local || "none listed"}`);

// optional tools. Only names are read from config files, never values.
const settings = [join(home, ".claude", "settings.json"), join(".claude", "settings.json"), join(".claude", "settings.local.json")];
const hookText = settings
  .map((f) => {
    try {
      return JSON.stringify(JSON.parse(read(f)).hooks ?? {});
    } catch {
      return "";
    }
  })
  .join(" ");
const mcpNames = (() => {
  const names = new Set();
  for (const f of [join(home, ".claude.json"), ".mcp.json"]) {
    try {
      const j = JSON.parse(read(f));
      for (const servers of [j.mcpServers, j.projects?.[process.cwd()]?.mcpServers]) {
        for (const n of Object.keys(servers ?? {})) names.add(n);
      }
    } catch {}
  }
  for (const m of read(join(home, ".codex", "config.toml")).matchAll(/^\[mcp_servers\.([A-Za-z0-9_-]+)\]/gm)) names.add(m[1]);
  return [...names];
})();

const rtk = haveCli("rtk");
const rtkRight = rtk && run("rtk", ["gain"]) !== null;
const rtkHook = /\brtk\b/.test(hookText);
const ctxHook = /context-mode/.test(hookText);
if (!rtk) line(rtkHook ? "DEGRADED" : "OPTIONAL_MISSING", `rtk: not installed${rtkHook ? " but a hook references it" : ""}`);
else if (!rtkRight) line("DEGRADED", "rtk: `rtk gain` fails, possibly a different program with the same name");
else line("READY", `rtk: ${run("rtk", ["--version"])?.all.trim()}; Claude hook: ${rtkHook ? "yes" : "no"}`);
const serena = [haveCli("serena") && "cli", mcpNames.some((n) => /serena/i.test(n)) && "mcp"].filter(Boolean);
line(serena.length ? "READY" : "OPTIONAL_MISSING", `serena: ${serena.join(" + ") || "not found"}`);
line(haveCli("ccusage") ? "READY" : "OPTIONAL_MISSING", `ccusage: ${haveCli("ccusage") ? "installed" : "not installed"}`);
const ctx = haveCli("context-mode") || ctxHook || mcpNames.some((n) => /context-mode/i.test(n));
if (ctx && (rtk || rtkHook)) line("DEGRADED", "context-mode and rtk both present: keep one, to avoid double compression");
else note(`context-mode (experimental, never enabled by this skill): ${ctx ? "present" : "absent"}`);
if (mcpNames.length) note(`MCP servers configured: ${mcpNames.join(" ")}`);

// opt-in probe
const probeAt = process.argv.indexOf("--probe");
if (probeAt !== -1) {
  const specs = (process.argv[probeAt + 1] ?? "").split(",").filter(Boolean);
  if (!specs.length) line("DEGRADED", "--probe needs worker names, e.g. --probe codex,opencode:provider/model");
  for (const spec of specs) {
    const [name, ...rest] = spec.split(":");
    const adapter = ADAPTERS[name];
    if (!adapter) {
      line("DEGRADED", `probe ${spec}: unknown worker`);
      continue;
    }
    const dir = mkdtempSync(join(tmpdir(), "dispatch-probe-"));
    const prompt = "Reply with exactly: PONG";
    writeFileSync(join(dir, "p.md"), prompt);
    const built = adapter.build({ prompt, promptFile: join(dir, "p.md"), usageFile: join(dir, "u.json"), model: rest.join(":"), mode: "read", dir });
    // codex refuses to run outside a git repository.
    run("git", ["init", "-q", dir]);
    const r = run(name, built.args, { timeout: 120000, input: built.stdin, cwd: dir });
    const answer = r ? adapter.parse(r.out).text.trim() : "";
    line(answer.includes("PONG") ? "READY" : "DEGRADED", `probe ${spec}: ${answer.includes("PONG") ? "PONG" : "no answer"}`);
  }
}

console.log(`${brief ? "" : "\n"}STATUS: ${overall}${brief ? `; workers: ${usable.join(" ") || "none"}` : ""}`);
process.exitCode = overall === "BLOCKED" ? 1 : 0;
