#!/usr/bin/env node
// Preflight for the dispatch-workers skill.
// Checks that required skills are installed and lists optional skills and worker CLIs.
// Exit 0 = all required skills present, 1 = something required is missing.
// Cross-platform (macOS, Linux, Windows). Needs only Node, which `npx` already requires.

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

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

const OPTIONAL = {
  wayfinder: "npx skills add mattpocock/skills@wayfinder",
  implement: "npx skills add mattpocock/skills@implement",
  "diagnosing-bugs": "npx skills add mattpocock/skills@diagnosing-bugs",
  tdd: "npx skills add mattpocock/skills@tdd",
};

const CLIS = ["muse", "codex", "copilot", "opencode"];

const home = homedir();
const DIRS = [
  join(".claude", "skills"),
  join(".agents", "skills"),
  join(home, ".claude", "skills"),
  join(home, ".agents", "skills"),
];

const haveSkill = (name) => DIRS.some((d) => existsSync(join(d, name, "SKILL.md")));

const haveCli = (name) => {
  const finder = process.platform === "win32" ? "where" : "which";
  return spawnSync(finder, [name], { stdio: "ignore" }).status === 0;
};

let missing = 0;

console.log("== required skills");
for (const [name, cmd] of Object.entries(REQUIRED)) {
  if (haveSkill(name)) console.log(`  ok       ${name}`);
  else {
    console.log(`  MISSING  ${name}   ->  ${cmd}`);
    missing++;
  }
}

console.log("== optional skills");
for (const [name, cmd] of Object.entries(OPTIONAL)) {
  console.log(haveSkill(name) ? `  ok       ${name}` : `  absent   ${name}   ->  ${cmd}`);
}

console.log("== worker CLIs (optional, order = cheapest first is your choice)");
for (const c of CLIS) console.log(`  ${haveCli(c) ? "ok      " : "absent  "} ${c}`);

console.log();
if (missing > 0) {
  console.log(`FAIL: ${missing} required skill(s) missing. Install them, then rerun.`);
  process.exit(1);
}
console.log("PASS: all required skills present.");
