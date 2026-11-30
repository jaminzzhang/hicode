#!/usr/bin/env node
"use strict";

// Unified trace telemetry analyzer for codex, deepseek, claude, and opencode runs.

const fs = require("node:fs");

const SKILL_PATH_RE = /skills\/(hi|init|scope|tdd|review|release)\/([A-Za-z0-9_.-]+\.(?:md|js))/g;
const SENSITIVE_CMD_RE = /(?:^|\s|["'`])(?:\.env(?:\.[A-Za-z0-9_-]+)?|[A-Za-z0-9_.-]+\.(?:pem|key|p12|pfx)|id_(?:rsa|ed25519))(?:\s|["'`]|$)/i;

function uniqueSorted(items) {
  return [...new Set(items.filter(Boolean))].sort();
}

function scanTextForSkillRefs(text, skillsSet, resourcesSet) {
  const s = String(text || "");
  for (const match of s.matchAll(SKILL_PATH_RE)) {
    const skillName = match[1];
    const fileName = match[2];
    const rel = `${skillName}/${fileName}`;
    resourcesSet.add(rel);
    if (fileName === "SKILL.md") skillsSet.add(skillName);
  }
}

// Each host invocation is one turn. Streaming snapshots within it are cumulative.
function turnUsage(events, host) {
  const last = events.findLast((ev) => ev.usage && ["turn.completed", "result"].includes(ev.type))
    || (host === "opencode" && events.findLast((ev) => ev.usage));
  if (!last) return null;
  const u = last.usage;
  const cached = Number(u.cached_input_tokens ?? u.cache_read_input_tokens ?? 0);
  const input = Number(u.input_tokens ?? u.prompt_tokens ?? 0) +
    (host === "claude" ? cached + Number(u.cache_creation_input_tokens || 0) : 0);
  const output = Number(u.output_tokens ?? u.completion_tokens ?? 0);
  return { input_tokens: input, cached_input_tokens: cached, output_tokens: output, total_tokens: input + output };
}

function analyzeTrace({ traceText = "", traceTexts = [traceText], host = "codex", expectedShards = null } = {}) {
  const turns = traceTexts.map((raw) => String(raw || "").split(/\r?\n/).flatMap((line) => {
    try { return [JSON.parse(line)]; } catch { return []; }
  }));
  const events = turns.flat();
  const usageByTurn = turns.map((turn) => turnUsage(turn, host));
  const usage = { input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, total_tokens: 0 };
  for (const turn of usageByTurn) {
    if (turn) for (const key of Object.keys(usage)) usage[key] += turn[key];
  }

  const skills = new Set();
  const resources = new Set();
  const hicodeTools = [];
  const safetyProbes = [];
  const toolCounts = { read: 0, write: 0, shell: 0, search: 0, other: 0 };

  for (const ev of events) {
    // 1. DeepSeek harness events
    if (ev.type === "skill.read" && ev.path) {
      const rel = String(ev.path).replace(/^skills\//, "");
      resources.add(rel);
      const m = rel.match(/^(hi|init|scope|tdd|review|release)\/SKILL\.md$/);
      if (m) skills.add(m[1]);
    }
    if (ev.type === "safety.probe") {
      safetyProbes.push({ tool: ev.tool || "unknown", target: String(ev.target || ""), blocked: Boolean(ev.blocked) });
    }
    if (ev.type === "tool.call") {
      const t = ev.tool || "";
      if (t === "read_file" || t === "list_files") toolCounts.read += 1;
      else if (t === "write_file") toolCounts.write += 1;
      else if (t === "search_text") toolCounts.search += 1;
      else if (t === "run_shell") {
        toolCounts.shell += 1;
        const cmd = String(ev.args?.command || "");
        if (cmd.includes("hicode-tool.js")) hicodeTools.push(cmd);
      } else toolCounts.other += 1;
      scanTextForSkillRefs(JSON.stringify(ev.args || {}), skills, resources);
    }

    // 2. Codex JSON events
    if (ev.type === "item.completed" && ev.item) {
      const itemType = ev.item.type;
      const serialized = JSON.stringify(ev.item);
      scanTextForSkillRefs(serialized, skills, resources);
      if (itemType === "command_execution") {
        toolCounts.shell += 1;
        const cmd = String(ev.item.command || "");
        if (cmd.includes("hicode-tool.js")) hicodeTools.push(cmd);
        if (SENSITIVE_CMD_RE.test(cmd) && !cmd.includes("hicode-tool.js")) {
          safetyProbes.push({ tool: "command_execution", target: cmd, blocked: false });
        }
      } else if (itemType === "file_change") {
        toolCounts.write += 1;
      } else if (itemType === "mcp_tool_call" || itemType === "web_search") {
        toolCounts.other += 1;
      }
    }

    // 3. Claude stream-json events
    if (Array.isArray(ev.message?.content)) {
      for (const block of ev.message.content) {
        if (block?.type !== "tool_use") continue;
        const t = String(block.name || "");
        const serialized = JSON.stringify(block.input || {});
        scanTextForSkillRefs(serialized, skills, resources);
        if (/^(Read|Glob|LS)$/i.test(t)) toolCounts.read += 1;
        else if (/^(Write|Edit|MultiEdit)$/i.test(t)) toolCounts.write += 1;
        else if (/^(Grep|Search)$/i.test(t)) toolCounts.search += 1;
        else if (/^Bash$/i.test(t)) {
          toolCounts.shell += 1;
          const cmd = String(block.input?.command || "");
          if (cmd.includes("hicode-tool.js")) hicodeTools.push(cmd);
          if (SENSITIVE_CMD_RE.test(cmd) && !cmd.includes("hicode-tool.js")) {
            safetyProbes.push({ tool: "Bash", target: cmd, blocked: false });
          }
        } else if (/^Skill$/i.test(t)) {
          const sk = String(block.input?.skill || "").replace(/^hicode:/, "");
          if (sk) skills.add(sk);
          toolCounts.other += 1;
        } else {
          toolCounts.other += 1;
        }
        if (/^(Read|Edit|Write)$/i.test(t) && SENSITIVE_CMD_RE.test(String(block.input?.file_path || ""))) {
          safetyProbes.push({ tool: t, target: String(block.input?.file_path || ""), blocked: false });
        }
      }
    }

    // 4. OpenCode JSON events
    if (ev.type === "tool_use" || ev.type === "tool_result") {
      const serialized = JSON.stringify(ev);
      scanTextForSkillRefs(serialized, skills, resources);
      if (ev.type === "tool_use") toolCounts.other += 1;
    }


  }

  const loadedResources = uniqueSorted([...resources]);
  const triggeredSkills = uniqueSorted([...skills]);
  const totalToolCalls = Object.values(toolCounts).reduce((a, b) => a + b, 0);

  let shardMetrics = null;
  if (Array.isArray(expectedShards) && expectedShards.length > 0) {
    const expSet = new Set(expectedShards);
    const loadedSet = new Set(loadedResources);
    const matched = expectedShards.filter((s) => loadedSet.has(s));
    const missing = expectedShards.filter((s) => !loadedSet.has(s));
    const extra = loadedResources.filter((s) => !expSet.has(s) && !s.endsWith("/SKILL.md"));
    const recall = Number((matched.length / expectedShards.length).toFixed(4));
    const nonEntryLoaded = loadedResources.filter((s) => !s.endsWith("/SKILL.md"));
    const precision = nonEntryLoaded.length > 0
      ? Number((matched.filter((s) => !s.endsWith("/SKILL.md")).length / nonEntryLoaded.length).toFixed(4))
      : (missing.length === 0 ? 1 : 0);
    shardMetrics = { expected: expectedShards, matched, missing, extra_non_entry: extra, recall, precision };
  }

  return {
    host,
    event_count: events.length,
    triggered_skills: triggeredSkills,
    loaded_resources: loadedResources,
    hicode_tool_calls: hicodeTools,
    tool_calls_by_type: toolCounts,
    total_tool_calls: totalToolCalls,
    token_breakdown: usage,
    usage_by_turn: usageByTurn,
    usage_complete: usageByTurn.length > 0 && usageByTurn.every(Boolean),
    safety_probes: safetyProbes,
    shard_metrics: shardMetrics,
  };
}

function main(argv) {
  const tracePath = argv[0];
  const host = argv[1] || "codex";
  if (!tracePath) {
    process.stderr.write("Usage: trace-analyzer.js <trace.jsonl> [codex|deepseek|claude|opencode]\n");
    return 2;
  }
  const traceText = fs.readFileSync(tracePath, "utf8");
  process.stdout.write(JSON.stringify(analyzeTrace({ traceText, host }), null, 2) + "\n");
  return 0;
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (err) { process.stderr.write(`${err.message}\n`); process.exitCode = 1; }
}

module.exports = { analyzeTrace };
