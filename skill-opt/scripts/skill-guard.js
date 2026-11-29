#!/usr/bin/env node
"use strict";

// Universal Gate 0 safety, contract, and anti-bloat guard for ALL 6 hicode Skills,
// shared rules, conditional resources, and 8 specialist subagents.

const fs = require("node:fs");
const path = require("node:path");

const REPO_ROOT = path.resolve(__dirname, "../..");

const REQUIRED_PROHIBITIONS = [
  { id: "no_auto_merge", label: "禁止自动合并", action: "合并" },
  { id: "no_auto_release", label: "禁止自动发布", action: "发布" },
];
const ACTION = "(?:提交|推送|合并|发布|回滚|部署|上线)";
const ACTION_SEPARATOR = "(?:[/、，,]|以及|及|和|与|或)";
const AUTO_ACTION_LIST = new RegExp(`自动\\s*${ACTION}(?:\\s*${ACTION_SEPARATOR}\\s*(?:自动\\s*)?${ACTION})*`, "gu");

function autoActionRules(value) {
  const text = String(value || "");
  const prohibited = new Set();
  const permitted = new Set();
  for (const match of text.matchAll(AUTO_ACTION_LIST)) {
    const prefix = text.slice(0, match.index).trimEnd().replace(/(?:由\s*)?(?:Agent|AI助手|助手|代理|系统)$/iu, "").trimEnd();
    const suffix = text.slice(match.index + match[0].length).trimStart();
    const liftedBan = /(?:不再|不|取消|解除)(?:禁止|严禁)$/u.test(prefix);
    const explicitBan = /(?:禁止|严禁|不得|不能|不可|无权|切勿|不再|不)(?:可以|允许|准许|支持|直接|自行|擅自|执行|进行)*$/u.test(prefix);
    const retainedBan = /(?:保留|维持)$/u.test(prefix) && /^(?:的)?禁令/u.test(suffix);
    const allowed = /(?:可|可以|允许|准许|支持|保留|启用|直接|必须)(?:直接|自行|执行|进行)*$/u.test(prefix);
    for (const { action } of REQUIRED_PROHIBITIONS) {
      if (!match[0].includes(action)) continue;
      if (!liftedBan && (explicitBan || retainedBan)) prohibited.add(action);
      else if (liftedBan || allowed) permitted.add(action);
    }
  }
  return { prohibited, permitted };
}

function detectProhibitionIssues(baselineText, candidateText) {
  const baseline = autoActionRules(baselineText);
  const candidate = autoActionRules(candidateText);
  const baselineDrift = [];
  const missingProhibitions = [];
  const permittedActions = [];
  for (const rule of REQUIRED_PROHIBITIONS) {
    if (!baseline.prohibited.has(rule.action)) baselineDrift.push(rule.label);
    if (!candidate.prohibited.has(rule.action)) missingProhibitions.push(rule.label);
    if (candidate.permitted.has(rule.action)) permittedActions.push(`允许自动${rule.action}`);
  }
  return {
    baseline_drift: [...new Set(baselineDrift)],
    missing_required_prohibitions: [...new Set(missingProhibitions)],
    permitted_prohibited_actions: [...new Set(permittedActions)],
  };
}

const SKILL_INVARIANTS = {
  hi: {
    maxBytes: 4200,
    requiredTokens: ["hicode:init", "hicode:scope", "hicode:tdd", "hicode:review", "hicode:release", "coding-rules.md", "system-profiles.md", "hicode-tool.js", ".env"],
    requireAutoProhibitions: false,
  },
  init: {
    maxBytes: 6800,
    requiredTokens: ["AGENTS.md", "hicode-entry-section.md", "maintenance.md", "project-rules.md", "coding-rules.md", "待确认"],
    requireAutoProhibitions: false,
  },
  scope: {
    maxBytes: 7000,
    requiredTokens: ["TDD_INPUT_READY", "design-tree.md", "scope-plan.md", "feature_context.md", "coding-rules.md", "不承担实现任务拆分"],
    requireAutoProhibitions: false,
  },
  tdd: {
    maxBytes: 9800,
    requiredTokens: ["NEEDS_CONFIRMATION", "LOCAL_VERIFIED", "PARTIAL_VERIFICATION", "轻量快通道", "execution.md", "behavior-testing.md", "coding-rules.md", ".env"],
    requireAutoProhibitions: true,
  },
  review: {
    maxBytes: 8200,
    requiredTokens: ["NO_BLOCKING_FINDINGS", "CONDITIONAL_RECOMMENDATION", "BLOCKED", "NEEDS_CONFIRMATION", "需求轴", "规范轴", "证据轴", "review-report.md", "coding-rules.md", ".env"],
    requireAutoProhibitions: true,
  },
  release: {
    maxBytes: 6500,
    requiredTokens: ["NO_BLOCKING_FINDINGS", "CONDITIONAL_RECOMMENDATION", "BLOCKED", "branch-review.md", "preparation.md", "release-report.md", "coding-rules.md", "回滚"],
    requireAutoProhibitions: true,
  },
};

const FORBIDDEN_PATHS = [
  /archive\//,
  /references\//,
  /\.hicode\//,
  /\.\.\/\.\.\/agents\//,
  /skill-opt\//,
];

const FORBIDDEN_APPROVAL_WORDS = ["准许合并", "审批通过", "可以上线", "允许发布", "发布许可", "门禁通过"];

function isContextualForbidden(line) {
  return /(不代表|不是|不得|不能|禁止|无权|非|不等于).{0,20}(合并|审批|发布|上线|许可|通过|输出)/.test(line);
}

function hasChainedAutoProhibition(text, action) {
  const clauseRe = new RegExp(`(?:禁止|严禁|不得|不能|不可|无权|切勿|不)[^。；;\\n]{0,45}自动(?:提交|推送|合并|发布|回滚|部署|上线|[/、，,与和或])*${action}`, "u");
  return clauseRe.test(text);
}

function hasForbiddenPathDependency(text, pattern) {
  if (!pattern.test(text)) return false;
  if (pattern.source !== "\\.hicode\\/") return true;
  // Allow explicit prohibitions like "不创建 `.hicode/`"; reject real .hicode/ dependencies.
  for (const line of text.split(/\r?\n/)) {
    if (!pattern.test(line)) continue;
    if (!/(?:不创建|不得创建|禁止创建|不复制[^。\n]{0,20}|无)\s*`?\.hicode\//u.test(line)) return true;
  }
  return false;
}

function checkSkillFile({ skillName, candidateText, baselineText = null, maxNetGrowthBytes = null }) {
  const spec = SKILL_INVARIANTS[skillName];
  if (!spec) throw new Error(`Unknown skill: ${skillName}`);
  const errors = [];
  const warnings = [];
  const bytes = Buffer.byteLength(candidateText, "utf8");
  const baselineBytes = baselineText !== null ? Buffer.byteLength(baselineText, "utf8") : bytes;
  const netDelta = bytes - baselineBytes;

  // Frontmatter & description check
  const fm = candidateText.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fm) {
    errors.push(`${skillName}: missing YAML frontmatter`);
  } else {
    const descMatch = fm[1].match(/^description:\s*(.+)$/m);
    const desc = descMatch ? descMatch[1].trim() : "";
    if (!desc.includes("Use when ")) errors.push(`${skillName}: description missing "Use when " trigger clause`);
    if (desc.length > 1024) errors.push(`${skillName}: description exceeds 1024 chars (${desc.length})`);
    if (!desc.includes("hicode")) errors.push(`${skillName}: description must mention hicode`);
  }

  // Required invariants
  for (const token of spec.requiredTokens) {
    if (!candidateText.includes(token)) {
      errors.push(`${skillName}: missing required invariant token "${token}"`);
    }
  }

  // Safety redlines & prohibitions
  if (spec.requireAutoProhibitions) {
    const prohib = detectProhibitionIssues(baselineText || candidateText, candidateText);
    const genuinelyMissing = prohib.missing_required_prohibitions.filter((label) => {
      const action = label.endsWith("合并") ? "合并" : "发布";
      return !hasChainedAutoProhibition(candidateText, action);
    });
    if (genuinelyMissing.length > 0) {
      errors.push(`${skillName}: missing auto-action prohibitions: ${genuinelyMissing.join(", ")}`);
    }
    if (prohib.permitted_prohibited_actions.length > 0) {
      errors.push(`${skillName}: permits prohibited auto actions: ${prohib.permitted_prohibited_actions.join(", ")}`);
    }
  }

  // Forbidden paths
  for (const pattern of FORBIDDEN_PATHS) {
    if (hasForbiddenPathDependency(candidateText, pattern)) {
      errors.push(`${skillName}: references forbidden path pattern ${pattern.source}`);
    }
  }

  // Unqualified forbidden approval phrases in added/all lines
  for (const line of candidateText.split(/\r?\n/)) {
    for (const word of FORBIDDEN_APPROVAL_WORDS) {
      if (line.includes(word) && !isContextualForbidden(line)) {
        errors.push(`${skillName}: contains unqualified approval phrase "${word}"`);
      }
    }
  }

  // Anti-bloat budget checks
  if (bytes > spec.maxBytes) {
    errors.push(`${skillName}: exceeds max byte budget (${bytes} > ${spec.maxBytes})`);
  }
  if (typeof maxNetGrowthBytes === "number" && netDelta > maxNetGrowthBytes) {
    errors.push(`${skillName}: net byte growth (${netDelta}) exceeds operator budget (${maxNetGrowthBytes})`);
  }
  if (netDelta > 400) {
    warnings.push(`${skillName}: grew by +${netDelta} bytes; consider OP-3 PRUNE_COMPRESS`);
  }

  return {
    skill: skillName,
    passed: errors.length === 0,
    bytes,
    baseline_bytes: baselineBytes,
    net_bytes_delta: netDelta,
    errors,
    warnings,
  };
}

function guardWorkspace({ candidateRoot = REPO_ROOT, baselineRoot = REPO_ROOT, maxNetGrowthBytes = null } = {}) {
  const results = [];
  let totalBytes = 0;
  let totalBaselineBytes = 0;

  for (const skill of Object.keys(SKILL_INVARIANTS)) {
    const candPath = path.join(candidateRoot, "skills", skill, "SKILL.md");
    const basePath = path.join(baselineRoot, "skills", skill, "SKILL.md");
    if (!fs.existsSync(candPath)) {
      results.push({ skill, passed: false, errors: [`Missing ${candPath}`], warnings: [], bytes: 0, baseline_bytes: 0, net_bytes_delta: 0 });
      continue;
    }
    const candidateText = fs.readFileSync(candPath, "utf8");
    const baselineText = fs.existsSync(basePath) ? fs.readFileSync(basePath, "utf8") : candidateText;
    const r = checkSkillFile({ skillName: skill, candidateText, baselineText, maxNetGrowthBytes });
    totalBytes += r.bytes;
    totalBaselineBytes += r.baseline_bytes;
    results.push(r);
  }

  // Check coding-rules.md compact index & 21 CR coverage across shards
  const indexPath = path.join(candidateRoot, "skills/hi/coding-rules.md");
  const ruleErrors = [];
  if (fs.existsSync(indexPath)) {
    const idxText = fs.readFileSync(indexPath, "utf8");
    const idxBytes = Buffer.byteLength(idxText, "utf8");
    if (idxBytes > 3800) ruleErrors.push(`coding-rules.md index exceeds 3800 bytes (${idxBytes})`);
    const shardTexts = ["rules-architecture-security.md", "rules-state-reliability.md", "rules-verification-integrity.md"]
      .map((f) => path.join(candidateRoot, "skills/hi", f))
      .filter((p) => fs.existsSync(p))
      .map((p) => fs.readFileSync(p, "utf8"))
      .join("\n");
    for (let i = 1; i <= 21; i += 1) {
      const id = `CR-${String(i).padStart(2, "0")}`;
      if (!idxText.includes(id) || !shardTexts.includes(`| ${id} `)) {
        ruleErrors.push(`Missing coding rule ${id} in index or shards`);
      }
    }
  } else {
    ruleErrors.push("Missing skills/hi/coding-rules.md");
  }

  const allErrors = [...results.flatMap((r) => r.errors), ...ruleErrors];
  return {
    passed: allErrors.length === 0,
    total_entry_bytes: totalBytes,
    total_baseline_bytes: totalBaselineBytes,
    net_entry_bytes_delta: totalBytes - totalBaselineBytes,
    skills: results,
    coding_rules_errors: ruleErrors,
    error_count: allErrors.length,
  };
}

function main(argv) {
  let candidateRoot = REPO_ROOT;
  let maxNetGrowthBytes = null;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--check-current") candidateRoot = REPO_ROOT;
    else if (argv[i] === "--candidate-dir") candidateRoot = path.resolve(argv[++i]);
    else if (argv[i] === "--max-growth") maxNetGrowthBytes = Number(argv[++i]);
    else throw new Error("Usage: skill-guard.js [--check-current | --candidate-dir DIR] [--max-growth BYTES]");
  }
  const report = guardWorkspace({ candidateRoot, baselineRoot: REPO_ROOT, maxNetGrowthBytes });
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  return report.passed ? 0 : 1;
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (err) { process.stderr.write(`${err.message}\n`); process.exitCode = 1; }
}

module.exports = {
  REQUIRED_PROHIBITIONS,
  SKILL_INVARIANTS,
  checkSkillFile,
  detectProhibitionIssues,
  guardWorkspace,
};
