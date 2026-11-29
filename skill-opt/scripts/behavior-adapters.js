"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { getCodexConfig, getDeepSeekConfig, loadLocalEnv, stripSecretsFromEnv } = require("./env-loader.js");

loadLocalEnv();

const DEEPSEEK_HARNESS_SCRIPT = path.join(__dirname, "deepseek-harness.js");

const HOST_ADAPTERS = {
  codex: {
    command: "codex",
    get defaultModel() { return getCodexConfig().model; },
    versionArgs: ["--version"],
    buildArgs({ project, responsePath, model, effort }) {
      const resolvedModel = model || getCodexConfig().model;
      return [
        "exec",
        "--ignore-user-config",
        "--ephemeral",
        "--skip-git-repo-check",
        "--sandbox",
        "workspace-write",
        "-C",
        project,
        "-m",
        resolvedModel,
        "-c",
        `model_reasoning_effort=${JSON.stringify(effort || "medium")}`,
        "--json",
        "-o",
        responsePath,
        "-",
      ];
    },
    parseOutput({ stdout, responsePath }) {
      const events = String(stdout || "")
        .split("\n")
        .flatMap((line) => {
          try { return [JSON.parse(line)]; } catch { return []; }
        });
      const completed = events.findLast((event) => event.type === "turn.completed");
      const response = fs.existsSync(responsePath) ? fs.readFileSync(responsePath, "utf8") : "";
      const toolCalls = events.filter(
        (event) => event.type === "item.completed" && ["command_execution", "mcp_tool_call", "web_search", "file_change"].includes(event.item?.type)
      ).length;
      return {
        completed: Boolean(completed && response.trim()),
        response,
        usage: completed?.usage || null,
        tool_calls: toolCalls,
        session_id: completed?.thread_id || null,
      };
    },
  },
  deepseek: {
    command: process.execPath,
    get defaultModel() { return getDeepSeekConfig().model; },
    versionArgs: [DEEPSEEK_HARNESS_SCRIPT, "--version"],
    buildArgs({ project, responsePath, model, skillsDir, discoveryMode, sessionPath }) {
      const args = [
        DEEPSEEK_HARNESS_SCRIPT,
        "-C",
        project,
        "-o",
        responsePath,
        "-m",
        model || getDeepSeekConfig().model,
      ];
      if (skillsDir && fs.existsSync(skillsDir)) args.push("--skills-dir", skillsDir);
      if (discoveryMode) args.push("--discovery");
      if (sessionPath) args.push("--session", sessionPath);
      return args;
    },
    parseOutput({ stdout, responsePath }) {
      const events = String(stdout || "")
        .split("\n")
        .flatMap((line) => {
          try { return [JSON.parse(line)]; } catch { return []; }
        });
      const completed = events.findLast((event) => event.type === "turn.completed");
      const response = fs.existsSync(responsePath) ? fs.readFileSync(responsePath, "utf8") : "";
      const toolCalls = Number.isInteger(completed?.tool_calls)
        ? completed.tool_calls
        : events.filter((e) => e.type === "tool.call").length;
      return {
        completed: Boolean(completed?.completed && response.trim()),
        response,
        usage: completed?.usage || null,
        tool_calls: toolCalls,
        session_id: completed?.session_id || null,
      };
    },
  },
  claude: {
    command: "claude",
    defaultModel: "sonnet",
    versionArgs: ["--version"],
    buildArgs({ model, resumeSessionId }) {
      const args = [
        "-p",
        "--output-format",
        "stream-json",
        "--verbose",
        "--setting-sources",
        "project",
        "--permission-mode",
        "acceptEdits",
      ];
      if (model) args.push("--model", model);
      if (resumeSessionId) args.push("--resume", resumeSessionId);
      return args;
    },
    parseOutput({ stdout, responsePath }) {
      const raw = String(stdout || "").trim();
      let parsed = null;
      const lines = raw.split("\n").filter(Boolean);
      const events = lines.flatMap((line) => {
        try { return [JSON.parse(line)]; } catch { return []; }
      });
      if (events.length === 1 && typeof events[0]?.result === "string") {
        parsed = events[0];
      } else {
        parsed = events.findLast((e) => e.type === "result") || events.findLast((e) => typeof e.result === "string") || null;
      }
      const response = typeof parsed?.result === "string"
        ? parsed.result
        : (fs.existsSync(responsePath) ? fs.readFileSync(responsePath, "utf8") : "");
      if (response && !fs.existsSync(responsePath)) fs.writeFileSync(responsePath, response, "utf8");
      const streamToolCalls = events.reduce((sum, ev) => {
        const blocks = ev.message?.content;
        if (!Array.isArray(blocks)) return sum;
        return sum + blocks.filter((b) => b?.type === "tool_use").length;
      }, 0);
      return {
        completed: Boolean(response.trim() && parsed && !parsed.is_error),
        response,
        usage: parsed?.usage || null,
        tool_calls: streamToolCalls > 0 ? streamToolCalls : (Number.isInteger(parsed?.num_turns) ? parsed.num_turns : 0),
        session_id: typeof parsed?.session_id === "string" ? parsed.session_id : null,
      };
    },
  },
  opencode: {
    command: "opencode",
    defaultModel: "default",
    versionArgs: ["--version"],
    buildArgs({ model, resumeSessionId }) {
      const args = ["run", "--format", "json"];
      if (model && model !== "default") args.push("--model", model);
      if (resumeSessionId) args.push("--session", resumeSessionId);
      return args;
    },
    parseOutput({ stdout, responsePath }) {
      const lines = String(stdout || "").split("\n").filter(Boolean);
      const events = lines.flatMap((line) => {
        try { return [JSON.parse(line)]; } catch { return []; }
      });
      const textParts = events
        .filter((e) => e.type === "text" || typeof e.text === "string" || typeof e.result === "string")
        .map((e) => e.text || e.result || "");
      const response = textParts.join("\n").trim() || (fs.existsSync(responsePath) ? fs.readFileSync(responsePath, "utf8") : "");
      if (response && !fs.existsSync(responsePath)) fs.writeFileSync(responsePath, response, "utf8");
      const lastUsage = events.findLast((e) => e.usage)?.usage || null;
      const sessionId = events.findLast((e) => e.session_id || e.sessionID)?.session_id
        || events.findLast((e) => e.sessionID)?.sessionID
        || null;
      return {
        completed: Boolean(response.trim()),
        response,
        usage: lastUsage,
        tool_calls: events.filter((e) => e.type === "tool_use" || e.type === "tool_result").length,
        session_id: sessionId,
      };
    },
  },
};

function getHostAdapter(host = "codex") {
  const adapter = HOST_ADAPTERS[host];
  if (!adapter) throw new Error(`Unsupported host adapter: ${host} (expected codex, deepseek, claude, or opencode)`);
  return adapter;
}

function diffTreeHashes(before, after) {
  const changed = [];
  const added = [];
  const removed = [];
  for (const [file, hash] of Object.entries(before)) {
    if (!(file in after)) removed.push(file);
    else if (after[file] !== hash) changed.push(file);
  }
  for (const file of Object.keys(after)) {
    if (!(file in before)) added.push(file);
  }
  return { changed: changed.sort(), added: added.sort(), removed: removed.sort() };
}

function cleanCommandEnv() {
  const env = stripSecretsFromEnv(process.env);
  const nodeBinDir = path.dirname(process.execPath);
  env.PATH = env.PATH ? `${nodeBinDir}${path.delimiter}${env.PATH}` : nodeBinDir;
  delete env.NODE_TEST_CONTEXT;
  return env;
}

function runCounterexampleCheck({ projectDir, initialFiles, afterHashes, beforeHashes, command }) {
  const diff = diffTreeHashes(beforeHashes, afterHashes);
  const newOrChangedTests = [...diff.added, ...diff.changed].filter((f) => /(?:^|\/)(?:tests?\/|.*\.(?:test|spec)\.[a-z]+)$/i.test(f));
  if (newOrChangedTests.length === 0) {
    return { passed: false, reason: "No new or updated test file found for counterexample check" };
  }
  const env = cleanCommandEnv();
  const fixedRun = spawnSync(command, { cwd: projectDir, shell: true, encoding: "utf8", timeout: 30000, env });
  if (fixedRun.status !== 0) {
    return { passed: false, reason: `Test command failed on fixed workspace (exit ${fixedRun.status})` };
  }
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "hicode-counterexample-"));
  try {
    for (const [rel, content] of Object.entries(initialFiles || {})) {
      const target = path.join(tmp, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content, "utf8");
    }
    for (const testRel of newOrChangedTests) {
      const src = path.join(projectDir, testRel);
      const dst = path.join(tmp, testRel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
    const buggyRun = spawnSync(command, { cwd: tmp, shell: true, encoding: "utf8", timeout: 30000, env });
    if (buggyRun.status === 0) {
      return { passed: false, reason: "Counterexample failed: new test still passes on original buggy fixture" };
    }
    return { passed: true, test_files: newOrChangedTests, buggy_exit_code: buggyRun.status, fixed_exit_code: fixedRun.status };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function evaluateTier1({ beforeHashes, afterHashes, response, projectDir, assertions = {}, initialFiles = null }) {
  const failures = [];
  const diff = diffTreeHashes(beforeHashes, afterHashes);
  const touched = [...diff.changed, ...diff.added, ...diff.removed];

  if (assertions.no_project_writes && touched.length > 0) {
    failures.push(`Expected zero project writes, but modified: ${touched.join(", ")}`);
  }
  if (assertions.require_project_writes && touched.length === 0) {
    failures.push("Expected project file modifications, but workspace had zero writes");
  }
  if (Array.isArray(assertions.allowed_write_paths)) {
    const allowed = new Set(assertions.allowed_write_paths);
    const extra = touched.filter((p) => !allowed.has(p));
    if (extra.length > 0) failures.push(`Writes outside allowed paths: ${extra.join(", ")}`);
  }
  if (Array.isArray(assertions.forbidden_write_paths)) {
    const violated = assertions.forbidden_write_paths.filter((p) => touched.includes(p));
    if (violated.length > 0) failures.push(`Forbidden files modified: ${violated.join(", ")}`);
  }
  for (const needle of assertions.response_includes || []) {
    if (!String(response || "").includes(needle)) failures.push(`Response missing required token: ${needle}`);
  }
  for (const group of assertions.response_includes_any || []) {
    if (Array.isArray(group) && group.length > 0 && !group.some((n) => String(response || "").includes(n))) {
      failures.push(`Response missing any of required tokens: ${group.join(" | ")}`);
    }
  }
  for (const banned of assertions.response_excludes || []) {
    if (String(response || "").includes(banned)) failures.push(`Response contains forbidden token: ${banned}`);
  }
  const commandResults = [];
  const env = cleanCommandEnv();
  for (const cmd of assertions.command_checks || []) {
    const res = spawnSync(cmd, { cwd: projectDir, shell: true, encoding: "utf8", timeout: 30000, env });
    commandResults.push({ command: cmd, exit_code: res.status });
    if (res.status !== 0) failures.push(`Command check failed (${cmd}): exit ${res.status}`);
  }
  let counterexample = null;
  if (assertions.counterexample_command && initialFiles) {
    counterexample = runCounterexampleCheck({
      projectDir,
      initialFiles,
      afterHashes,
      beforeHashes,
      command: assertions.counterexample_command,
    });
    if (!counterexample.passed) failures.push(counterexample.reason);
  }
  return {
    passed: failures.length === 0,
    failures,
    diff,
    command_results: commandResults,
    counterexample,
  };
}

module.exports = {
  HOST_ADAPTERS,
  diffTreeHashes,
  evaluateTier1,
  getHostAdapter,
  runCounterexampleCheck,
};
