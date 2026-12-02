// Worker adapters: how to call each CLI and how to read what comes back.
// Verified on 2026-12-01/02 with a one-line probe: codex 0.144.6, opencode 1.18.25,
// claude 2.1.220, muse 1.4.25, copilot 1.0.116, agy 1.5.18. Edit modes are built from `--help`
// and were not all exercised; see references/workers.md.

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const add = (a, b) => (a === null ? b : b === null ? a : a + b);

// null means "not reported", never zero.
export const emptyUsage = () => ({
  input_tokens: null, // uncached input
  cached_input_tokens: null,
  cache_write_tokens: null,
  output_tokens: null, // includes reasoning
  estimated_cost: null, // USD, only when the CLI reports one
  cost_source: null,
});

const jsonLines = (s) =>
  s.split("\n").flatMap((line) => {
    if (!line.startsWith("{")) return [];
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });

const COPILOT_DENY = ["shell(git push)", "shell(git commit)", "shell(ssh)", "shell(rm)"];
const CLAUDE_DENY = ["Bash(git push:*)", "Bash(git commit:*)", "Bash(ssh:*)", "Bash(rm -rf:*)"];

export const ADAPTERS = {
  codex: {
    // Flags the adapter depends on; preflight checks them against `--help`.
    help: [["exec", "--help"], ["--sandbox", "--json", "--cd", "--config"]],
    build: ({ prompt, model, mode, dir, network }) => ({
      args: [
        "exec", "-c", "mcp_servers={}", "--cd", dir, "--json",
        "--sandbox", mode === "edit" ? "workspace-write" : "read-only",
        ...(mode === "edit" && network ? ["-c", "sandbox_workspace_write.network_access=true"] : []),
        ...(model ? ["-m", model] : []),
        "-",
      ],
      stdin: prompt,
    }),
    parse: (stdout) => {
      const out = { text: "", usage: emptyUsage(), errors: "" };
      for (const e of jsonLines(stdout)) {
        if (e.type === "item.completed" && e.item?.type === "agent_message") out.text = e.item.text ?? "";
        if (e.type === "turn.completed" && e.usage) {
          const u = out.usage;
          const cached = num(e.usage.cached_input_tokens) ?? 0;
          const input = num(e.usage.input_tokens);
          u.input_tokens = add(u.input_tokens, input === null ? null : input - cached);
          u.cached_input_tokens = add(u.cached_input_tokens, num(e.usage.cached_input_tokens));
          u.output_tokens = add(u.output_tokens, num(e.usage.output_tokens));
        }
        if (e.type === "error" || e.type === "turn.failed") out.errors += `${e.message ?? e.error?.message ?? ""}\n`;
      }
      return out;
    },
  },

  opencode: {
    help: [["run", "--help"], ["--format", "--dir", "--agent"]],
    build: ({ prompt, model, mode, dir }) => ({
      args: [
        "run", "--format", "json", "--dir", dir,
        ...(mode === "read" ? ["--agent", "plan"] : []),
        ...(model ? ["-m", model] : []),
        prompt,
      ],
    }),
    parse: (stdout) => {
      const out = { text: "", usage: emptyUsage(), errors: "" };
      for (const e of jsonLines(stdout)) {
        if (e.type === "text") out.text += `${e.part?.text ?? ""}\n`;
        if (e.type === "step_finish" && e.part?.tokens) {
          const t = e.part.tokens;
          const u = out.usage;
          u.input_tokens = add(u.input_tokens, num(t.input));
          u.cached_input_tokens = add(u.cached_input_tokens, num(t.cache?.read));
          u.cache_write_tokens = add(u.cache_write_tokens, num(t.cache?.write));
          const o = num(t.output);
          u.output_tokens = add(u.output_tokens, o === null ? null : o + (num(t.reasoning) ?? 0));
          u.estimated_cost = add(u.estimated_cost, num(e.part.cost));
          if (u.estimated_cost !== null) u.cost_source = "cli_estimate";
        }
        if (e.type === "error") out.errors += `${JSON.stringify(e.error ?? e)}\n`;
      }
      return out;
    },
  },

  claude: {
    help: [["--help"], ["--output-format", "--max-budget-usd", "--permission-mode", "--tools", "--strict-mcp-config", "--disallowedTools"]],
    build: ({ prompt, model, mode, maxCostUsd }) => ({
      args: [
        "-p", "--output-format", "json", "--strict-mcp-config",
        ...(model ? ["--model", model] : []),
        ...(mode === "edit"
          ? ["--permission-mode", "acceptEdits", "--disallowedTools", ...CLAUDE_DENY]
          : ["--tools", "Read,Grep,Glob"]),
        ...(maxCostUsd ? ["--max-budget-usd", String(maxCostUsd)] : []),
      ],
      stdin: prompt,
    }),
    parse: (stdout) => {
      const out = { text: "", usage: emptyUsage(), errors: "" };
      const r = jsonLines(stdout).findLast((e) => e.type === "result");
      if (!r) return out;
      if (r.is_error) out.errors = `${r.subtype ?? ""} ${r.api_error_status ?? ""} ${r.result ?? ""}`;
      else out.text = r.result ?? "";
      out.usage = {
        input_tokens: num(r.usage?.input_tokens),
        cached_input_tokens: num(r.usage?.cache_read_input_tokens),
        cache_write_tokens: num(r.usage?.cache_creation_input_tokens),
        output_tokens: num(r.usage?.output_tokens),
        estimated_cost: num(r.total_cost_usd),
        cost_source: num(r.total_cost_usd) === null ? null : "cli_estimate",
      };
      return out;
    },
  },

  muse: {
    help: [["exec", "--help"], ["--json", "--prompt-file", "--workspace", "--disable-write", "--disable-shell", "--disable-approval"]],
    unattendedEdit: "--disable-approval",
    build: ({ promptFile, model, mode, dir }) => ({
      args: [
        "exec", "--workspace", dir, "--json", "--prompt-file", promptFile,
        ...(mode === "edit" ? ["--disable-approval"] : ["--disable-write", "--disable-shell"]),
        ...(model ? ["--model", model] : []),
      ],
    }),
    parse: (stdout) => {
      const out = { text: "", usage: emptyUsage(), errors: "" };
      for (const e of jsonLines(stdout)) {
        const p = e.payload ?? {};
        if (e.payload_type?.startsWith("run.terminal.")) {
          if (p.terminal === "completed") out.text = p.text ?? "";
          else out.errors += `${p.terminal} ${p.reason ?? ""}\n`;
        }
        if (e.payload_type === "run.usage") {
          const u = out.usage;
          for (const m of p.models ?? []) {
            const cached = num(m.cached_tokens);
            const input = num(m.input_tokens);
            u.input_tokens = add(u.input_tokens, input === null ? null : input - (cached ?? 0));
            u.cached_input_tokens = add(u.cached_input_tokens, cached);
            u.output_tokens = add(u.output_tokens, num(m.output_tokens));
          }
          if (p.allowance) {
            out.quota = {
              window_used_percent: num(p.allowance.window?.used_percent),
              weekly_used_percent: num(p.allowance.weekly?.used_percent),
            };
          }
        }
      }
      return out;
    },
  },

  // Antigravity CLI, the successor of the Gemini CLI (which no longer serves individual accounts).
  agy: {
    help: [["--help"], ["--print", "--output-format", "--mode", "--model"]],
    // accept-edits lets it change files; shell commands are denied unless you pass --allow 'command(<target>)'.
    build: ({ prompt, model, mode, allow = [] }) => ({
      args: [
        "-p", prompt, "--output-format", "json",
        "--mode", mode === "edit" ? "accept-edits" : "plan",
        ...(model ? ["--model", model] : []),
        ...(mode === "edit" && allow.length ? ["--settings", JSON.stringify({ permissions: { allow } })] : []),
      ],
    }),
    parse: (stdout) => {
      const out = { text: "", usage: emptyUsage(), errors: "" };
      const r = jsonLines(stdout).findLast((e) => "status" in e);
      if (!r) return out;
      if (r.status === "SUCCESS") out.text = r.response ?? "";
      else out.errors = `${r.status} ${r.response ?? r.error ?? ""}`;
      if (r.denied_actions?.length && !out.text.trim()) {
        out.errors += `denied: ${r.denied_actions.map((a) => a.action).join(", ")}; pass --allow 'command(<target>)' for what the ticket must run`;
      }
      const u = r.usage ?? {};
      out.usage.input_tokens = num(u.input_tokens);
      out.usage.cached_input_tokens = num(u.cache_read_tokens);
      out.usage.output_tokens = num(u.output_tokens); // already includes thinking tokens
      return out;
    },
  },

  copilot: {
    help: [["--help"], ["--usage-output-file", "--allow-tool", "--deny-tool", "--silent", "--no-ask-user"]],
    unattendedEdit: "--allow-tool",
    build: ({ prompt, model, mode, usageFile, allow = [] }) => ({
      args: [
        "-p", prompt, "--silent", "--no-ask-user", "--usage-output-file", usageFile,
        ...(model ? ["--model", model] : []),
        ...(mode === "edit"
          ? ["write", ...allow].map((t) => `--allow-tool=${t}`)
          : ["--deny-tool=write", "--deny-tool=shell"]),
        ...COPILOT_DENY.map((t) => `--deny-tool=${t}`),
      ],
    }),
    parse: (stdout, { usageJson } = {}) => {
      const out = { text: stdout.trim(), usage: emptyUsage(), errors: "" };
      const d = usageJson?.tokenDetails;
      if (d) {
        out.usage.input_tokens = num(d.input?.tokenCount);
        out.usage.cached_input_tokens = num(d.cache_read?.tokenCount);
        out.usage.cache_write_tokens = num(d.cache_write?.tokenCount);
        out.usage.output_tokens = num(d.output?.tokenCount);
        // Copilot bills in premium requests, not dollars.
        out.quota = { premium_requests: num(usageJson.totalPremiumRequestCost) };
      }
      return out;
    },
  },
};
