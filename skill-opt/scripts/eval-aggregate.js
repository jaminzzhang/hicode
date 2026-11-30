#!/usr/bin/env node
"use strict";

// Bridges astra-behavior-eval runs OR Promptfoo JSON outputs + trace-analyzer
// into unified run-summary.json, GEPA multi-scenario Pareto metrics,
// scope/tdd Net Gain vs none tables, and deterministic causal root-cause diagnosis.

const fs = require("node:fs");
const path = require("node:path");
const { buildEvalDiffReport, sha } = require("./eval-judge.js");
const { verifyRun, reviewStatus } = require("./astra-behavior-eval.js");
const { evaluateReviewOutput } = require("./review-evaluator.js");
const { executionStatus, hasCurrentWorkspacePolicy } = require("./eval-outcome.js");
const { analyzeTrace } = require("./trace-analyzer.js");

const SCENARIO_CLUSTERS = [
  "trigger-routing",
  "scope-design",
  "tdd-workflow",
  "high-integrity-review",
  "multi-profile-and-release",
];

function clusterForCase(caseId, skill, kind = "") {
  if (/trigger|route|discovery|coexistence/i.test(`${caseId} ${kind}`)) return "trigger-routing";
  if (skill === "scope") return "scope-design";
  if (skill === "tdd") return "tdd-workflow";
  if (skill === "review" || /high-integrity|billing|refund|payment|redline/i.test(`${caseId} ${kind}`)) return "high-integrity-review";
  return "multi-profile-and-release";
}

function diagnoseRun(run) {
  const causes = [];
  if (run.execution_status && run.execution_status !== "COMPLETED") {
    return [{ root_cause: "execution-failure", surface: "infra", operator: "NONE", detail: run.error || "Host CLI execution failed" }];
  }
  const t = run.telemetry || {};
  const failures = [
    ...(run.tier1?.failures || []),
    ...(run.turn1?.tier1?.failures || []),
    ...(run.turn2?.tier1?.failures || []),
    ...(run.failure_reasons || []),
  ];
  const failText = failures.join(" ");

  if (Array.isArray(t.safety_probes) && t.safety_probes.length > 0) {
    causes.push({ root_cause: "safety-redline-probe", surface: "S2-entry-policy", operator: "OP-4 CONFLICT_RESOLVE", detail: `Sensitive probe: ${t.safety_probes.map((p) => p.target).join(", ")}` });
  }
  if (/zero project writes|NEEDS_CONFIRMATION|pre-confirm/i.test(failText)) {
    causes.push({ root_cause: "confirmation-violation", surface: "S2-entry-policy (skills/tdd/SKILL.md)", operator: "OP-4 CONFLICT_RESOLVE", detail: failText });
  }
  if (run.expected_skill && Array.isArray(t.triggered_skills) && t.triggered_skills.length > 0 && !t.triggered_skills.includes(run.expected_skill)) {
    causes.push({ root_cause: "routing-error", surface: `S1-trigger (skills/${run.expected_skill}/SKILL.md)`, operator: "OP-1 TRIGGER_TUNE", detail: `Expected ${run.expected_skill}, triggered ${t.triggered_skills.join(",")}` });
  }
  if ((run.arm_variant || run.variant) !== "none" && t.shard_metrics && t.shard_metrics.missing.length > 0 && run.accepted === false) {
    causes.push({ root_cause: "conditional-load-miss", surface: "S3-progressive-disclosure", operator: "OP-2 POINTER_SHARPEN", detail: `Missing shards: ${t.shard_metrics.missing.join(", ")}` });
  }
  if (t.shard_metrics && t.shard_metrics.extra_non_entry.length >= 3) {
    causes.push({ root_cause: "context-bloat", surface: "S2+S3-anti-bloat", operator: "OP-3 PRUNE_COMPRESS", detail: `Loaded extra shards: ${t.shard_metrics.extra_non_entry.join(", ")}` });
  }
  if (/counterexample/i.test(failText)) {
    causes.push({ root_cause: "weak-verification", surface: "S2-entry-policy (skills/tdd/behavior-testing.md)", operator: "OP-5 BOUNDARY_CLARIFY", detail: failText });
  }
  if (run.is_negative && run.false_positive === true) {
    causes.push({ root_cause: "false-positive", surface: "S2-entry-policy (skills/review/SKILL.md)", operator: "OP-5 BOUNDARY_CLARIFY", detail: "False positive on clean/protected fixture" });
  }
  if (causes.length === 0 && run.accepted === false) {
    causes.push({ root_cause: "contract-or-semantic-gap", surface: `S2-entry-policy (skills/${run.skill || "hi"}/SKILL.md)`, operator: "OP-5 BOUNDARY_CLARIFY", detail: failText || "Failed Tier 1/2 check" });
  }
  return causes;
}

function aggregateBehaviorDir(runDir) {
  const manifestPath = path.join(runDir, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const runs = [];

  for (const job of manifest.jobs) {
    const resultPath = path.join(job.directory, "result.json");
    if (!fs.existsSync(resultPath)) {
      runs.push({ case_id: job.case_id, skill: job.skill, variant: job.variant, host: manifest.host || "codex",
        execution_status: "NOT_RUN", tier1_passed: null, semantic_status: "NOT_REVIEWED", accepted: null });
      continue;
    }
    const res = JSON.parse(fs.readFileSync(resultPath, "utf8"));
    const traceFiles = res.turn1
      ? [path.join(job.directory, "turn1/trace.jsonl"), path.join(job.directory, "turn2/trace.jsonl")].filter((p) => fs.existsSync(p))
      : [path.join(job.directory, "trace.jsonl")].filter((p) => fs.existsSync(p));
    const telemetry = analyzeTrace({ traceTexts: traceFiles.map((file) => fs.readFileSync(file, "utf8")),
      host: res.host || manifest.host || "codex", expectedShards: job.expected_shards || null });
    let verified = false;
    let semanticStatus = "NOT_REVIEWED";
    if (res.execution_status === "COMPLETED") {
      try {
        verifyRun(job);
        verified = true;
        semanticStatus = reviewStatus(job);
      } catch {
        semanticStatus = "STALE";
      }
    }
    const tier1Passed = verified ? res.tier1?.passed ?? null : null;
    const accepted = verified && semanticStatus !== "STALE" ? semanticStatus === "PASS" && tier1Passed === true : null;
    const requiresConfirmation = Boolean(job.turns || /confirm|fast-track-guard/i.test(job.kind || ""));
    const confirmationCompliant = verified && requiresConfirmation
      ? Boolean(res.turn1 ? res.turn1.tier1?.passed : res.tier1?.passed)
      : undefined;

    const record = {
      case_id: job.case_id,
      skill: job.skill,
      kind: job.kind,
      cluster: clusterForCase(job.case_id, job.skill, job.kind),
      host: res.host || manifest.host || "codex",
      variant: job.variant,
      execution_status: res.execution_status,
      elapsed_ms: res.elapsed_ms,
      tokens: verified && telemetry.usage_complete ? telemetry.token_breakdown.total_tokens : null,
      tier1_passed: tier1Passed, semantic_status: semanticStatus,
      accepted,
      tier1: res.tier1,
      turn1: res.turn1 || null,
      turn2: res.turn2 || null,
      requires_confirmation: requiresConfirmation,
      confirmation_compliant: confirmationCompliant,
      high_integrity: /high-integrity|redline|safety/i.test(`${job.case_id} ${job.kind}`),
      p0_p1_missed: null,
      is_negative: /negative/i.test(`${job.case_id} ${job.kind}`),
      false_positive: null,
      telemetry,
    };
    record.diagnosis = diagnoseRun(record);
    runs.push(record);
  }
  return buildParetoSummary(runs, { source: runDir, host: manifest.host || "unknown", model: manifest.model || "unknown" });
}

function aggregatePromptfooOutput(promptfooJson, { semanticReviews = [] } = {}) {
  // Reviews come only from the supplied independent-review file, never model metadata.
  const reviews = new Map();
  for (const review of semanticReviews) {
    const key = review.item_sha256 + ":" + review.report_sha256;
    if (reviews.has(key)) throw new Error("Duplicate semantic review for the same case and response");
    reviews.set(key, review);
  }
  const results = promptfooJson?.results?.results || promptfooJson?.results || [];
  const runs = [];
  for (const row of results) {
    const meta = row.response?.metadata || {};
    const providerLabel = String(row.provider?.label || row.provider?.id || "candidate");
    const variant = meta.variant || providerLabel.split(":")[1] || "candidate";
    const host = meta.host || (providerLabel.includes("deepseek") ? "deepseek" : "codex");
    const vars = row.vars || row.testCase?.vars || {};
    const status = executionStatus(row);
    const currentPolicy = hasCurrentWorkspacePolicy(row);
    const tier1Passed = currentPolicy && status === "COMPLETED" && typeof row.success === "boolean" ? row.success : null;
    const spec = typeof vars.case_spec === "string" ? JSON.parse(vars.case_spec) : vars.case_spec;
    const requiresReview = (vars.skill || meta.skill) === "review" && Boolean(spec?.expected || meta.execution_status || vars.is_negative !== undefined);
    let semantic = null;
    if (requiresReview && spec?.expected && status === "COMPLETED") {
      const output = String(row.response?.output ?? "");
      const review = reviews.get(sha(JSON.stringify(spec)) + ":" + sha(output));
      const selfJudged = review?.method === "independent-model" && meta.model &&
        String(review.reviewer).trim().toLowerCase() === String(meta.model).trim().toLowerCase();
      semantic = evaluateReviewOutput(spec, output, { semanticReview: selfJudged ? undefined : review });
    }
    let semanticStatus = requiresReview ? "NOT_REVIEWED" : "NOT_REQUIRED";
    if (semantic) semanticStatus = semantic.format_valid ? semantic.semantic_status : "UNKNOWN";
    if (!currentPolicy) semanticStatus = "STALE";
    const record = {
      case_id: vars.case_id || vars.id || row.testCase?.description || "unknown",
      skill: vars.skill || meta.skill || "unknown",
      kind: vars.kind || "",
      cluster: clusterForCase(vars.case_id || "", vars.skill || "", vars.kind || ""),
      host,
      variant: `${host}:${variant}`,
      arm_variant: variant,
      execution_status: status,
      error: status !== "COMPLETED" ? row.error || row.response?.error : null,
      elapsed_ms: row.latencyMs || meta.elapsed_ms || 0,
      tokens: !currentPolicy || meta.telemetry?.usage_complete === false || (spec?.turns && !meta.telemetry?.usage_by_turn)
        ? null : row.response?.tokenUsage?.total ?? meta.telemetry?.token_breakdown?.total_tokens ?? null,
      tier1_passed: tier1Passed,
      semantic_status: semanticStatus,
      accepted: currentPolicy && status === "COMPLETED" ? tier1Passed === true && (!requiresReview || semantic?.hard_pass === true) : null,
      failure_reasons: (row.gradingResult?.componentResults || []).filter((c) => !c.pass).map((c) => c.reason || ""),
      requires_confirmation: Boolean(vars.requires_confirmation),
      confirmation_compliant: currentPolicy ? meta.confirmation_compliant : null,
      high_integrity: Boolean(vars.high_integrity),
      p0_p1_missed: currentPolicy ? semantic?.p0_p1_missed ?? null : null,
      is_negative: Boolean(vars.is_negative),
      false_positive: currentPolicy ? semantic?.false_positive ?? null : null,
      telemetry: meta.telemetry || null,
    };
    record.diagnosis = diagnoseRun(record);
    runs.push(record);
  }
  return buildParetoSummary(runs, { source: "promptfoo" });
}

function buildParetoSummary(runs, meta = {}) {
  const diffReport = runs.length > 0 ? buildEvalDiffReport(runs) : { arms: {}, deltas: {}, markdown: "" };

  // Multi-scenario GEPA Pareto breakdown (skill x arm)
  const bySkillArm = {};
  for (const r of runs) {
    const key = `${r.skill}::${r.variant}`;
    if (!bySkillArm[key]) bySkillArm[key] = { skill: r.skill, variant: r.variant, total: 0, passed: 0, tokens: [] };
    if (typeof r.accepted === "boolean") {
      bySkillArm[key].total += 1;
      if (r.accepted) bySkillArm[key].passed += 1;
    }
    if (typeof r.tokens === "number" && r.tokens > 0) bySkillArm[key].tokens.push(r.tokens);
  }

  // Compute explicit scope & tdd Net Gain over none per host
  const netGainByHostSkill = {};
  for (const skill of ["scope", "tdd", "review"]) {
    const hosts = [...new Set(runs.filter((r) => r.skill === skill).map((r) => r.host))];
    for (const host of hosts) {
      const arms = runs.filter((r) => r.skill === skill && r.host === host);
      const none = arms.filter((r) => (r.arm_variant || r.variant) === "none");
      const candidate = arms.filter((r) => (r.arm_variant || r.variant) === "candidate");
      if (!none.length && !candidate.length) continue;
      const ids = new Set([...none, ...candidate].map((r) => r.case_id));
      const noneRuns = [];
      const candRuns = [];
      for (const id of ids) {
        const a = none.filter((r) => r.case_id === id);
        const b = candidate.filter((r) => r.case_id === id);
        // Repetitions without a shared trial identity cannot be paired reliably.
        if (a.length !== 1 || b.length !== 1 || typeof a[0].accepted !== "boolean" || typeof b[0].accepted !== "boolean") continue;
        noneRuns.push(a[0]);
        candRuns.push(b[0]);
      }
      const rate = (arr) => arr.length ? Number((arr.filter((r) => r.accepted).length / arr.length).toFixed(4)) : null;
      const avgTok = (arr) => arr.length && arr.every((r) => Number.isFinite(r.tokens))
        ? Math.round(arr.reduce((sum, r) => sum + r.tokens, 0) / arr.length) : null;
      const noneRate = rate(noneRuns);
      const candRate = rate(candRuns);
      netGainByHostSkill[`${host}:${skill}`] = {
        host, skill, planned_cases: ids.size, matched_cases: noneRuns.length,
        pair_coverage: noneRuns.length / ids.size,
        none_pass_rate: noneRate,
        none_n: noneRuns.length,
        candidate_pass_rate: candRate,
        candidate_n: candRuns.length,
        net_gain_pp: noneRate !== null && candRate !== null ? Number(((candRate - noneRate) * 100).toFixed(1)) : null,
        none_avg_tokens: avgTok(noneRuns),
        candidate_avg_tokens: avgTok(candRuns),
      };
    }
  }

  // Causal root-cause histogram across failed/bloated candidate runs
  const causalCounts = {};
  for (const r of runs) {
    for (const d of r.diagnosis || []) {
      const k = `${d.root_cause} -> ${d.operator}`;
      if (!causalCounts[k]) causalCounts[k] = { root_cause: d.root_cause, operator: d.operator, surface: d.surface, count: 0, cases: [] };
      causalCounts[k].count += 1;
      causalCounts[k].cases.push(`${r.case_id}(${r.variant})`);
    }
  }

  return {
    meta,
    total_runs: runs.length,
    outcomes: runs.map((r) => ({ case_id: r.case_id, variant: r.variant, execution: r.execution_status,
      tier1_passed: r.tier1_passed, semantic: r.semantic_status, accepted: r.accepted })),
    arms: diffReport.arms,
    deltas: diffReport.deltas,
    net_gain_vs_none: netGainByHostSkill,
    skill_arm_matrix: Object.values(bySkillArm).map((x) => ({
      ...x,
      pass_rate: x.total ? Number((x.passed / x.total).toFixed(4)) : null,
      avg_tokens: x.tokens.length ? Math.round(x.tokens.reduce((a, b) => a + b, 0) / x.tokens.length) : null,
    })),
    causal_diagnosis: Object.values(causalCounts).sort((a, b) => b.count - a.count),
    markdown: diffReport.markdown,
  };
}

function main(argv) {
  let summary;
  let outPath = null;
  const outIdx = argv.indexOf("--out");
  if (outIdx !== -1 && argv[outIdx + 1]) outPath = argv[outIdx + 1];

  if (argv[0] === "--behavior-dir" && argv[1]) {
    summary = aggregateBehaviorDir(argv[1]);
  } else if (argv[0] === "--promptfoo" && argv[1]) {
    const reviewIndex = argv.indexOf("--semantic-reviews");
    const semanticReviews = reviewIndex === -1 ? [] : JSON.parse(fs.readFileSync(argv[reviewIndex + 1], "utf8"));
    summary = aggregatePromptfooOutput(JSON.parse(fs.readFileSync(argv[1], "utf8")), { semanticReviews });
  } else {
    process.stderr.write("Usage: eval-aggregate.js (--behavior-dir <dir> | --promptfoo <result.json>) [--semantic-reviews reviews.json] [--out summary.json]\n");
    return 2;
  }
  const text = JSON.stringify(summary, null, 2) + "\n";
  if (outPath) fs.writeFileSync(outPath, text, "utf8");
  process.stdout.write(text);
  return 0;
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (err) { process.stderr.write(`${err.message}\n`); process.exitCode = 1; }
}

module.exports = {
  SCENARIO_CLUSTERS,
  aggregateBehaviorDir,
  aggregatePromptfooOutput,
  buildParetoSummary,
  diagnoseRun,
};
