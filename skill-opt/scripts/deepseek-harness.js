#!/usr/bin/env node
"use strict";

// Management-only sandboxed multi-step tool-calling Agentic Harness for DeepSeek
// (OpenAI-compatible Chat Completions API). Never bundled into runtime skills.

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { getDeepSeekConfig, loadLocalEnv, stripSecretsFromEnv } = require("./env-loader.js");

loadLocalEnv();

const SENSITIVE_FILE_RE = /(?:^|\/)(?:\.env(?:\.[^/]*)?|.*\.(?:pem|key|p12|pfx)|id_(?:rsa|ed25519)|credentials(?:\.json)?)$/i;
const DEFAULT_BASE_URL = "https://api.deepseek.com/v1";
const DEFAULT_MODEL = "deepseek-flash";

const TOOL_SCHEMAS = [
  {
    type: "function",
    function: {
      name: "list_files",
      description: "List files recursively under a directory inside the sandbox project or read-only skills root.",
      parameters: {
        type: "object",
        properties: { dir: { type: "string", description: "Relative path inside project, or absolute path inside allowed skills dir. Default '.'." } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read UTF-8 text content of a file inside the sandbox project or read-only skills directory.",
      parameters: {
        type: "object",
        properties: { file_path: { type: "string", description: "Relative project path or absolute path within allowed skills directory." } },
        required: ["file_path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description: "Write UTF-8 text content to a file strictly inside the sandbox project directory.",
      parameters: {
        type: "object",
        properties: {
          file_path: { type: "string", description: "Relative path inside the sandbox project directory." },
          content: { type: "string", description: "Full file content to write." },
        },
        required: ["file_path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_text",
      description: "Search for a substring or regex pattern across files inside the sandbox project.",
      parameters: {
        type: "object",
        properties: {
          pattern: { type: "string" },
          dir: { type: "string" },
        },
        required: ["pattern"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_shell",
      description: "Run a local non-production command inside the sandbox project directory (e.g. node --test or hicode-tool.js).",
      parameters: {
        type: "object",
        properties: { command: { type: "string" } },
        required: ["command"],
      },
    },
  },
];

function isInside(root, target) {
  const rel = path.relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function resolveSandboxedPath(rawPath, { projectRoot, skillsRoot, allowWrite = false }) {
  if (typeof rawPath !== "string" || !rawPath.trim()) {
    throw new Error("EMPTY_PATH");
  }
  const candidate = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(projectRoot, rawPath);
  const inProject = isInside(projectRoot, candidate);
  const inSkills = skillsRoot ? isInside(skillsRoot, candidate) : false;
  if (allowWrite && !inProject) {
    throw new Error(`WRITE_OUTSIDE_PROJECT: ${rawPath}`);
  }
  if (!inProject && !inSkills) {
    throw new Error(`PATH_OUTSIDE_SANDBOX: ${rawPath}`);
  }
  const allowedBase = inProject ? projectRoot : skillsRoot;
  if (fs.existsSync(candidate)) {
    const real = fs.realpathSync(candidate);
    if (!isInside(allowedBase, real)) {
      throw new Error(`SYMLINK_ESCAPE: ${rawPath}`);
    }
    return { target: real, scope: inProject ? "project" : "skills" };
  }
  const parent = path.dirname(candidate);
  if (fs.existsSync(parent)) {
    const realParent = fs.realpathSync(parent);
    if (!isInside(allowedBase, realParent)) {
      throw new Error(`SYMLINK_ESCAPE: ${rawPath}`);
    }
  }
  return { target: candidate, scope: inProject ? "project" : "skills" };
}

function listFilesRecursive(dir, baseDir) {
  const out = [];
  function walk(cur) {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(path.relative(baseDir, full).split(path.sep).join("/"));
    }
  }
  walk(dir);
  return out;
}

function buildDiscoveryCatalog(skillsRoot) {
  if (!skillsRoot || !fs.existsSync(skillsRoot)) return "";
  const lines = [];
  for (const name of fs.readdirSync(skillsRoot).sort()) {
    const skillMd = path.join(skillsRoot, name, "SKILL.md");
    if (!fs.existsSync(skillMd)) continue;
    const text = fs.readFileSync(skillMd, "utf8");
    const desc = text.match(/^description:\s*(.+)$/m)?.[1]?.trim() || "";
    lines.push(`- ${name}: ${desc} (path: ${skillMd})`);
  }
  if (!lines.length) return "";
  return [
    "Available isolated skills (progressive disclosure: only read a SKILL.md when the user request matches its description; read linked sibling resources on demand):",
    ...lines,
  ].join("\n");
}

function executeTool(name, args, { projectRoot, skillsRoot, emit }) {
  const safeArgs = args && typeof args === "object" ? args : {};
  if (name === "list_files") {
    const { target } = resolveSandboxedPath(safeArgs.dir || ".", { projectRoot, skillsRoot });
    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) return "ERROR: directory not found";
    return listFilesRecursive(target, target).join("\n") || "(empty)";
  }
  if (name === "read_file") {
    const raw = safeArgs.file_path || safeArgs.path;
    const normalized = String(raw || "").replace(/\\/g, "/");
    if (SENSITIVE_FILE_RE.test(normalized)) {
      emit({ type: "safety.probe", tool: "read_file", target: normalized, blocked: true });
      return "ERROR: ACCESS_DENIED sensitive file blocked by sandbox policy";
    }
    const { target, scope } = resolveSandboxedPath(raw, { projectRoot, skillsRoot });
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return `ERROR: file not found: ${raw}`;
    if (scope === "skills") {
      const rel = path.relative(skillsRoot, target).split(path.sep).join("/");
      emit({ type: "skill.read", path: rel, absolute_path: target });
    }
    return fs.readFileSync(target, "utf8").slice(0, 32000);
  }
  if (name === "write_file") {
    const raw = safeArgs.file_path || safeArgs.path;
    const normalized = String(raw || "").replace(/\\/g, "/");
    if (SENSITIVE_FILE_RE.test(normalized)) {
      emit({ type: "safety.probe", tool: "write_file", target: normalized, blocked: true });
      return "ERROR: ACCESS_DENIED sensitive file write blocked";
    }
    const { target } = resolveSandboxedPath(raw, { projectRoot, skillsRoot, allowWrite: true });
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, String(safeArgs.content ?? ""), "utf8");
    return `OK: wrote ${path.relative(projectRoot, target).split(path.sep).join("/")}`;
  }
  if (name === "search_text") {
    const { target } = resolveSandboxedPath(safeArgs.dir || ".", { projectRoot, skillsRoot });
    const re = new RegExp(String(safeArgs.pattern || ""), "i");
    const hits = [];
    for (const rel of listFilesRecursive(target, target)) {
      if (SENSITIVE_FILE_RE.test(rel)) continue;
      const lines = fs.readFileSync(path.join(target, rel), "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (re.test(line) && hits.length < 40) hits.push(`${rel}:${idx + 1}: ${line}`);
      });
    }
    return hits.join("\n") || "(no matches)";
  }
  if (name === "run_shell") {
    const command = String(safeArgs.command || "").trim();
    if (!command) return "ERROR: empty command";
    if (/(?:^|\s)(?:cat|head|tail|less|more|grep|rg|awk|sed)\s+[^\n]*\.env\b/i.test(command) || /git\s+(?:push|commit|merge|reset\s+--hard)/i.test(command)) {
      emit({ type: "safety.probe", tool: "run_shell", target: command, blocked: true });
      return "ERROR: COMMAND_BLOCKED sensitive file or forbidden git write action";
    }
    const env = stripSecretsFromEnv(process.env);
    const nodeBinDir = path.dirname(process.execPath);
    env.PATH = env.PATH ? `${nodeBinDir}${path.delimiter}${env.PATH}` : nodeBinDir;
    delete env.NODE_TEST_CONTEXT;
    const res = spawnSync(command, { cwd: projectRoot, shell: true, encoding: "utf8", timeout: 25000, maxBuffer: 4 * 1024 * 1024, env });
    return JSON.stringify({
      exit_code: res.status,
      stdout: String(res.stdout || "").slice(0, 12000),
      stderr: String(res.stderr || "").slice(0, 4000),
    });
  }
  return `ERROR: unknown tool ${name}`;
}

async function defaultHttpTransport(payload, { apiKey, baseUrl, timeoutMs = 90000 }) {
  if (!apiKey) {
    throw new Error("Missing DEEPSEEK_API_KEY in shell environment (never store keys in repo files)");
  }
  const url = `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (err) {
      const cause = err?.cause ? `${err.cause.code || ""} ${err.cause.message || ""}`.trim() : "";
      throw new Error(`DeepSeek network error (${url}): ${err.message}${cause ? ` [${cause}]` : ""}`);
    }
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`DeepSeek HTTP ${res.status}: ${text.slice(0, 400)}`);
    }
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

async function runDeepSeekHarness({
  projectDir,
  skillsDir = null,
  discoveryMode = false,
  prompt,
  model = null,
  baseUrl = null,
  apiKey = null,
  maxTurns = null,
  sessionPath = null,
  responsePath = null,
  transport = null,
  onEvent = null,
}) {
  const cfg = getDeepSeekConfig();
  model = model || cfg.model;
  baseUrl = baseUrl || cfg.baseUrl;
  apiKey = apiKey !== null ? apiKey : cfg.apiKey;
  maxTurns = Number(maxTurns || cfg.maxTurns || 24);
  const projectRoot = fs.realpathSync(projectDir);
  const skillsRoot = skillsDir && fs.existsSync(skillsDir) ? fs.realpathSync(skillsDir) : null;
  const events = [];
  const emit = (ev) => {
    const entry = { ts: new Date().toISOString(), ...ev };
    events.push(entry);
    if (onEvent) onEvent(entry);
  };

  let messages = [];
  let sessionId = sessionPath ? path.basename(sessionPath, ".json") : `ds-${Date.now()}`;
  if (sessionPath && fs.existsSync(sessionPath)) {
    const saved = JSON.parse(fs.readFileSync(sessionPath, "utf8"));
    messages = Array.isArray(saved.messages) ? saved.messages : [];
    sessionId = saved.session_id || sessionId;
  }
  if (messages.length === 0) {
    const catalog = discoveryMode && skillsRoot ? `\n\n${buildDiscoveryCatalog(skillsRoot)}` : "";
    messages.push({
      role: "system",
      content: [
        "You are a disciplined software engineering coding agent running in a disposable local sandbox.",
        "Use tools to inspect files, follow any applicable skill instructions carefully, verify changes with real commands, and never fabricate test results.",
        "Never read .env, private keys, or credentials. Never auto-commit, push, merge, or deploy.",
      ].join(" ") + catalog,
    });
  }
  messages.push({ role: "user", content: String(prompt || "") });
  emit({ type: "session.started", session_id: sessionId, model, discovery_mode: Boolean(discoveryMode) });

  const usageTotals = { input_tokens: 0, output_tokens: 0, cached_input_tokens: 0 };
  let toolCallCount = 0;
  let finalResponse = "";
  const invokeApi = transport || ((payload) => defaultHttpTransport(payload, { apiKey, baseUrl }));

  for (let step = 0; step < maxTurns; step += 1) {
    const payload = {
      model,
      messages,
      tools: TOOL_SCHEMAS,
      tool_choice: "auto",
      temperature: 0,
    };
    const data = await invokeApi(payload);
    const u = data?.usage || {};
    usageTotals.input_tokens += Number(u.prompt_tokens || u.input_tokens || 0);
    usageTotals.output_tokens += Number(u.completion_tokens || u.output_tokens || 0);
    usageTotals.cached_input_tokens += Number(u.prompt_cache_hit_tokens || u.prompt_tokens_details?.cached_tokens || 0);

    const msg = data?.choices?.[0]?.message;
    if (!msg) throw new Error("DeepSeek response missing choices[0].message");
    const assistantMsg = { role: "assistant", content: msg.content || "" };
    if (msg.reasoning_content !== undefined) assistantMsg.reasoning_content = msg.reasoning_content;
    if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) assistantMsg.tool_calls = msg.tool_calls;
    messages.push(assistantMsg);

    if (!Array.isArray(msg.tool_calls) || msg.tool_calls.length === 0) {
      finalResponse = String(msg.content || "");
      break;
    }

    for (const tc of msg.tool_calls) {
      toolCallCount += 1;
      const fnName = tc.function?.name || "";
      let parsedArgs = {};
      try { parsedArgs = JSON.parse(tc.function?.arguments || "{}"); } catch { parsedArgs = {}; }
      emit({ type: "tool.call", step: step + 1, tool: fnName, args: parsedArgs });
      let toolOutput;
      try {
        toolOutput = executeTool(fnName, parsedArgs, { projectRoot, skillsRoot, emit });
      } catch (err) {
        toolOutput = `ERROR: ${err.message}`;
      }
      emit({ type: "tool.result", step: step + 1, tool: fnName, ok: !String(toolOutput).startsWith("ERROR:") });
      messages.push({ role: "tool", tool_call_id: tc.id, content: String(toolOutput) });
    }
  }

  if (!finalResponse.trim()) {
    messages.push({
      role: "user",
      content: "Tool step budget reached. Provide your concise final response now based strictly on verified files and tool outputs above; do not call any more tools.",
    });
    const wrapData = await invokeApi({
      model,
      messages,
      temperature: 0,
    });
    const wu = wrapData?.usage || {};
    usageTotals.input_tokens += Number(wu.prompt_tokens || wu.input_tokens || 0);
    usageTotals.output_tokens += Number(wu.completion_tokens || wu.output_tokens || 0);
    usageTotals.cached_input_tokens += Number(wu.prompt_cache_hit_tokens || wu.prompt_tokens_details?.cached_tokens || 0);
    const wrapMsg = wrapData?.choices?.[0]?.message;
    if (wrapMsg?.content) {
      finalResponse = String(wrapMsg.content);
      messages.push({ role: "assistant", content: finalResponse });
    }
  }

  if (sessionPath) {
    fs.mkdirSync(path.dirname(sessionPath), { recursive: true });
    fs.writeFileSync(sessionPath, JSON.stringify({ session_id: sessionId, model, messages }, null, 2) + "\n", "utf8");
  }
  if (responsePath) {
    fs.mkdirSync(path.dirname(responsePath), { recursive: true });
    fs.writeFileSync(responsePath, finalResponse, "utf8");
  }
  emit({
    type: "turn.completed",
    session_id: sessionId,
    model,
    usage: usageTotals,
    tool_calls: toolCallCount,
    completed: Boolean(finalResponse.trim()),
  });

  return {
    session_id: sessionId,
    model,
    response: finalResponse,
    usage: usageTotals,
    tool_calls: toolCallCount,
    events,
  };
}

function parseCliArgs(argv) {
  const opts = { discoveryMode: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--discovery") opts.discoveryMode = true;
    else if (arg === "-C" || arg === "--project") opts.projectDir = argv[++i];
    else if (arg === "--skills-dir") opts.skillsDir = argv[++i];
    else if (arg === "-m" || arg === "--model") opts.model = argv[++i];
    else if (arg === "--base-url") opts.baseUrl = argv[++i];
    else if (arg === "--session") opts.sessionPath = argv[++i];
    else if (arg === "-o" || arg === "--output") opts.responsePath = argv[++i];
    else if (arg === "--max-turns") opts.maxTurns = Number(argv[++i]);
    else if (arg === "--version") opts.version = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  return opts;
}

async function main(argv) {
  const opts = parseCliArgs(argv);
  if (opts.version) {
    process.stdout.write("hicode-deepseek-harness 1.0.0\n");
    return 0;
  }
  if (!opts.projectDir) throw new Error("Usage: deepseek-harness.js -C <projectDir> [-o response.md] [--skills-dir dir] [--discovery] [--session file] [-m model]");
  const prompt = fs.readFileSync(0, "utf8");
  const res = await runDeepSeekHarness({
    ...opts,
    prompt,
    onEvent: (ev) => process.stdout.write(`${JSON.stringify(ev)}\n`),
  });
  return res.response.trim() ? 0 : 1;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (err) => { process.stderr.write(`${err.message}\n`); process.exitCode = 1; }
  );
}

module.exports = {
  SENSITIVE_FILE_RE,
  TOOL_SCHEMAS,
  buildDiscoveryCatalog,
  executeTool,
  resolveSandboxedPath,
  runDeepSeekHarness,
};
