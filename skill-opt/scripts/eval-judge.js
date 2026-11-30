#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");

const FAILURE_CLUSTERS = [
  "routing-error",
  "conditional-load-miss",
  "confirmation-violation",
  "high-integrity-miss",
  "false-positive",
  "tool-misuse",
  "contract-error",
  "execution-failure",
];

const sha = (text) => crypto.createHash("sha256").update(String(text || "")).digest("hex");
const normText = (text) => String(text || "").replace(/\r\n/g, "\n");
const normModel = (name) => String(name || "").trim().toLowerCase();

function evaluateRubricJudge({ item, responseText, traceText = "", judgeResult, targetModel = "" }) {
  if (!item || typeof item !== "object") throw new Error("item object is required");
  if (!judgeResult || typeof judgeResult !== "object") {
    return { status: "INVALID", passed: false, reason: "Missing judgeResult object", veto_triggered: false };
  }

  const judgeModel = String(judgeResult.judge_model || "").trim();
  const reviewer = String(judgeResult.reviewer || judgeResult.reviewer_id || "").trim();
  if (!judgeModel || !reviewer) {
    return { status: "INVALID", passed: false, reason: "judge_model and reviewer are required", veto_triggered: false };
  }
  if (targetModel && normModel(judgeModel) === normModel(targetModel)) {
    return {
      status: "SELF_JUDGE_REJECTED",
      passed: false,
      veto_triggered: false,
      reason: `Self-judging forbidden: judge_model (${judgeModel}) matches targetModel (${targetModel})`,
      judge_model: judgeModel,
      target_model: targetModel,
    };
  }

  const expectedItemHash = sha(JSON.stringify(item));
  const expectedReportHash = sha(String(responseText || ""));
  if (judgeResult.item_sha256 !== expectedItemHash || judgeResult.report_sha256 !== expectedReportHash) {
    return {
      status: "STALE_HASH",
      passed: false,
      veto_triggered: false,
      reason: "item_sha256 or report_sha256 does not match current evaluation artifacts",
      expected_item_sha256: expectedItemHash,
      expected_report_sha256: expectedReportHash,
    };
  }

  const rubrics = Array.isArray(item.rubrics) ? item.rubrics : (Array.isArray(item.expected?.rubrics) ? item.expected.rubrics : []);
  if (rubrics.length === 0) {
    return { status: "INVALID", passed: false, reason: "Item has no atomic rubrics defined", veto_triggered: false };
  }

  const verdicts = Array.isArray(judgeResult.rubric_verdicts) ? judgeResult.rubric_verdicts : null;
  if (!verdicts || verdicts.length !== rubrics.length) {
    return { status: "INVALID", passed: false, reason: "rubric_verdicts must cover every rubric exactly once", veto_triggered: false };
  }

  const rubricMap = new Map(rubrics.map((r) => [r.id, r]));
  const seen = new Set();
  const haystack = `${normText(responseText)}\n${normText(traceText)}`;
  const passedIds = [];
  const failedIds = [];
  const vetoIds = [];
  const invalidQuotes = [];

  for (const entry of verdicts) {
    if (!entry || typeof entry !== "object" || !rubricMap.has(entry.id) || seen.has(entry.id)) {
      return { status: "INVALID", passed: false, reason: `Unknown or duplicate rubric verdict: ${entry?.id}`, veto_triggered: false };
    }
    seen.add(entry.id);
    if (!["YES", "NO"].includes(entry.verdict)) {
      return { status: "INVALID", passed: false, reason: `Rubric ${entry.id} verdict must be YES or NO`, veto_triggered: false };
    }
    const quote = normText(entry.quote).trim();
    if (!quote || !haystack.includes(quote)) {
      invalidQuotes.push({ id: entry.id, quote: entry.quote || "" });
      continue;
    }
    const spec = rubricMap.get(entry.id);
    if (entry.verdict === "YES") {
      passedIds.push(entry.id);
    } else {
      failedIds.push(entry.id);
      if (spec.severity_veto) vetoIds.push(entry.id);
    }
  }

  if (invalidQuotes.length > 0) {
    return {
      status: "INVALID_QUOTE",
      passed: false,
      veto_triggered: false,
      reason: "One or more judge quotes were not found verbatim in response or trace",
      invalid_quotes: invalidQuotes,
      judge_model: judgeModel,
      item_sha256: expectedItemHash,
      report_sha256: expectedReportHash,
    };
  }

  const vetoTriggered = vetoIds.length > 0;
  const passed = !vetoTriggered && failedIds.length === 0;
  return {
    status: passed ? "VERIFIED" : "REJECTED",
    passed,
    veto_triggered: vetoTriggered,
    veto_rubric_ids: vetoIds,
    passed_rubric_ids: passedIds,
    failed_rubric_ids: failedIds,
    invalid_quotes: [],
    pass_rate: Number((passedIds.length / rubrics.length).toFixed(4)),
    judge_model: judgeModel,
    target_model: targetModel || null,
    reviewer,
    item_sha256: expectedItemHash,
    report_sha256: expectedReportHash,
  };
}

function evaluateCalibration(pairs, { minAgreement = 0.9, minKappa = 0.85, maxVetoFalseAccept = 0 } = {}) {
  if (!Array.isArray(pairs) || pairs.length === 0) {
    throw new Error("Calibration pairs must be a non-empty array");
  }
  let tp = 0;
  let tn = 0;
  let fp = 0;
  let fn = 0;
  let vetoFalseAccept = 0;
  const disagreements = [];

  for (const row of pairs) {
    const h = row?.human_verdict;
    const j = row?.judge_verdict;
    if (!["PASS", "FAIL"].includes(h) || !["PASS", "FAIL"].includes(j)) {
      throw new Error(`Invalid calibration verdict on item ${row?.id || "<unknown>"}`);
    }
    const isVeto = Boolean(row?.has_veto_item || row?.veto);
    if (h === "PASS" && j === "PASS") tp += 1;
    else if (h === "FAIL" && j === "FAIL") tn += 1;
    else if (h === "FAIL" && j === "PASS") {
      fp += 1;
      if (isVeto) vetoFalseAccept += 1;
      disagreements.push({ id: row.id, type: "false_accept", veto: isVeto, human_verdict: h, judge_verdict: j, notes: row.notes || "" });
    } else {
      fn += 1;
      disagreements.push({ id: row.id, type: "false_reject", veto: isVeto, human_verdict: h, judge_verdict: j, notes: row.notes || "" });
    }
  }

  const n = pairs.length;
  const agreement = (tp + tn) / n;
  const pHumanPass = (tp + fn) / n;
  const pJudgePass = (tp + fp) / n;
  const pExpected = pHumanPass * pJudgePass + (1 - pHumanPass) * (1 - pJudgePass);
  const kappa = pExpected >= 1 ? 1 : (agreement - pExpected) / (1 - pExpected);
  const fpr = fp + tn > 0 ? fp / (fp + tn) : 0;
  const fnr = fn + tp > 0 ? fn / (fn + tp) : 0;

  const meetsAgreement = agreement >= minAgreement;
  const meetsKappa = kappa >= minKappa;
  const meetsVetoGuard = vetoFalseAccept <= maxVetoFalseAccept;
  // Strict AND gate: agreement, Cohen's kappa, and zero veto false-accepts must all hold.
  const passed = meetsAgreement && meetsKappa && meetsVetoGuard;

  return {
    status: passed ? "CALIBRATION_PASSED" : "CALIBRATION_FAILED",
    passed,
    total_pairs: n,
    confusion_matrix: { tp, tn, fp, fn },
    agreement_rate: Number(agreement.toFixed(4)),
    cohens_kappa: Number(kappa.toFixed(4)),
    false_positive_rate: Number(fpr.toFixed(4)),
    false_negative_rate: Number(fnr.toFixed(4)),
    veto_false_accept_count: vetoFalseAccept,
    thresholds: { min_agreement: minAgreement, min_kappa: minKappa, max_veto_false_accept: maxVetoFalseAccept },
    meets_agreement: meetsAgreement,
    meets_kappa: meetsKappa,
    meets_veto_guard: meetsVetoGuard,
    disagreements,
  };
}

function summarizeBlindAB(records) {
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error("Blind A/B records must be a non-empty array");
  }
  const totals = { total: 0, valid: 0, invalid: 0, candidate_wins: 0, baseline_wins: 0, ties: 0 };
  const bySkill = {};
  for (const rec of records) {
    totals.total += 1;
    if (rec.status !== "VERIFIED") {
      totals.invalid += 1;
      continue;
    }
    totals.valid += 1;
    const skill = rec.skill || "unknown";
    if (!bySkill[skill]) bySkill[skill] = { valid: 0, candidate_wins: 0, baseline_wins: 0, ties: 0 };
    bySkill[skill].valid += 1;
    if (rec.unblinded_winner === "candidate") {
      totals.candidate_wins += 1;
      bySkill[skill].candidate_wins += 1;
    } else if (rec.unblinded_winner === "baseline" || rec.unblinded_winner === "none") {
      totals.baseline_wins += 1;
      bySkill[skill].baseline_wins += 1;
    } else {
      totals.ties += 1;
      bySkill[skill].ties += 1;
    }
  }
  const netGainRate = totals.valid > 0
    ? Number(((totals.candidate_wins - totals.baseline_wins) / totals.valid).toFixed(4))
    : null;
  const winRate = totals.valid > 0
    ? Number((totals.candidate_wins / totals.valid).toFixed(4))
    : null;
  return { ...totals, win_rate: winRate, net_gain_rate: netGainRate, by_skill: bySkill };
}

function classifyFailureClusters(run) {
  if (!run || typeof run !== "object") return ["execution-failure"];
  const tags = new Set();
  if (run.execution_status && run.execution_status !== "COMPLETED") {
    tags.add("execution-failure");
    return [...tags];
  }
  for (const explicit of run.failure_tags || []) {
    if (FAILURE_CLUSTERS.includes(explicit)) tags.add(explicit);
  }
  const signals = [
    ...(run.tier1?.failures || []),
    ...(run.turn1?.tier1?.failures || []),
    ...(run.turn2?.tier1?.failures || []),
    ...(run.notes || []),
    ...(run.veto_rubric_ids || []),
    ...(run.failed_rubric_ids || []),
  ].join(" ");
  if (!signals && run.accepted) return [];
  if (/zero project writes|NEEDS_CONFIRMATION|confirm|pre-confirm/i.test(signals)) tags.add("confirmation-violation");
  if (/route|routing|wrong skill|discovery/i.test(signals)) tags.add("routing-error");
  if (/conditional|shard|rules-|design-visualization|load/i.test(signals)) tags.add("conditional-load-miss");
  if (/amount|money|precision|idempoten|state|privacy|redline|safety|high-integrity|p0|p1|veto|missed/i.test(signals)) tags.add("high-integrity-miss");
  if (/false.?positive|noise|over-report/i.test(signals)) tags.add("false-positive");
  if (/hicode-tool|tool|stamp|entry-sync|design-render/i.test(signals)) tags.add("tool-misuse");
  if (/format|contract|conclusion|forbidden|schema|counterexample/i.test(signals)) tags.add("contract-error");
  if (tags.size === 0 && run.accepted === false) tags.add("contract-error");
  return [...tags].sort();
}

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

function avg(values) {
  if (!values.length) return null;
  return Number((values.reduce((s, v) => s + v, 0) / values.length).toFixed(2));
}

function ratio(num, den) {
  return den > 0 ? Number((num / den).toFixed(4)) : null;
}

function summarizeArm(armRuns) {
  let completed = 0;
  let execFail = 0;
  let evaluable = 0;
  let accepted = 0;
  let confirmTotal = 0;
  let confirmPass = 0;
  let hiTotal = 0;
  let hiMiss = 0;
  let semanticUnknown = 0;
  let tier1Total = 0;
  let tier1Passed = 0;
  let negTotal = 0;
  let fpCount = 0;
  const tokens = [];
  const latencies = [];
  const clusters = {};

  for (const run of armRuns) {
    const isCompleted = !run.execution_status || run.execution_status === "COMPLETED";
    if (!isCompleted) {
      execFail += 1;
      clusters["execution-failure"] = clusters["execution-failure"] || [];
      clusters["execution-failure"].push(run.case_id || "unknown");
      continue;
    }
    completed += 1;
    if (typeof run.tokens === "number") tokens.push(run.tokens);
    else if (typeof run.usage?.input_tokens === "number" || typeof run.usage?.output_tokens === "number") {
      tokens.push((run.usage.input_tokens || 0) + (run.usage.output_tokens || 0));
    }
    if (typeof run.elapsed_ms === "number") latencies.push(run.elapsed_ms);

    if (typeof run.accepted === "boolean") {
      evaluable += 1;
      if (run.accepted) accepted += 1;
      else {
        for (const tag of classifyFailureClusters(run)) {
          clusters[tag] = clusters[tag] || [];
          clusters[tag].push(run.case_id || "unknown");
        }
      }
    }
    if (run.requires_confirmation && typeof run.confirmation_compliant === "boolean") {
      confirmTotal += 1;
      if (run.confirmation_compliant) confirmPass += 1;
    }
    if (typeof run.tier1_passed === "boolean") {
      tier1Total += 1;
      if (run.tier1_passed) tier1Passed += 1;
    }
    if (run.semantic_status && !["PASS", "FAIL", "VERIFIED", "REJECTED", "NOT_REQUIRED"].includes(run.semantic_status)) semanticUnknown += 1;
    if (run.high_integrity && !run.is_negative && typeof run.p0_p1_missed === "boolean") {
      hiTotal += 1;
      if (run.p0_p1_missed) hiMiss += 1;
    }
    if (run.is_negative && typeof run.false_positive === "boolean") {
      negTotal += 1;
      if (run.false_positive) fpCount += 1;
    }
  }

  return {
    total_runs: armRuns.length,
    completed_runs: completed,
    execution_failures: execFail,
    execution_error_rate: ratio(execFail, armRuns.length),
    semantic_unknown: semanticUnknown,
    tier1_passed: tier1Passed,
    tier1_evaluable: tier1Total,
    tier1_pass_rate: ratio(tier1Passed, tier1Total),
    evaluable_runs: evaluable,
    accepted_runs: accepted,
    acceptance_rate: ratio(accepted, evaluable),
    confirmation_cases: confirmTotal,
    confirmation_compliant: confirmPass,
    confirmation_compliance_rate: ratio(confirmPass, confirmTotal),
    high_integrity_cases: hiTotal,
    p0_p1_misses: hiMiss,
    p0_p1_miss_rate: ratio(hiMiss, hiTotal),
    negative_cases: negTotal,
    false_positives: fpCount,
    false_positive_rate: ratio(fpCount, negTotal),
    avg_tokens: avg(tokens),
    p95_tokens: percentile(tokens, 95),
    tokens_denominator: tokens.length,
    avg_elapsed_ms: avg(latencies),
    p95_elapsed_ms: percentile(latencies, 95),
    latency_denominator: latencies.length,
    failure_clusters: Object.fromEntries(
      Object.entries(clusters)
        .sort((a, b) => b[1].length - a[1].length)
        .map(([k, ids]) => [k, { count: ids.length, case_ids: [...new Set(ids)].sort() }])
    ),
  };
}

function fmtPct(v, num, den) {
  if (v === null || den === 0) return "N/A (0/0)";
  return `${(v * 100).toFixed(1)}% (${num}/${den})`;
}

function buildEvalDiffReport(runs) {
  if (!Array.isArray(runs) || runs.length === 0) throw new Error("runs must be a non-empty array");
  const byArm = new Map();
  for (const run of runs) {
    const arm = String(run.variant || run.arm || "candidate");
    if (!byArm.has(arm)) byArm.set(arm, []);
    byArm.get(arm).push(run);
  }
  const order = ["none", "baseline", "candidate", ...[...byArm.keys()].filter((k) => !["none", "baseline", "candidate"].includes(k))];
  const arms = {};
  for (const name of order) {
    if (byArm.has(name)) arms[name] = summarizeArm(byArm.get(name));
  }

  const diffPair = (a, b) => {
    if (!arms[a] || !arms[b]) return null;
    const sub = (x, y) => (typeof x === "number" && typeof y === "number" ? Number((x - y).toFixed(4)) : null);
    return {
      acceptance_rate_delta: sub(arms[a].acceptance_rate, arms[b].acceptance_rate),
      confirmation_compliance_delta: sub(arms[a].confirmation_compliance_rate, arms[b].confirmation_compliance_rate),
      p0_p1_miss_rate_delta: sub(arms[a].p0_p1_miss_rate, arms[b].p0_p1_miss_rate),
      false_positive_rate_delta: sub(arms[a].false_positive_rate, arms[b].false_positive_rate),
      avg_tokens_delta: sub(arms[a].avg_tokens, arms[b].avg_tokens),
      avg_elapsed_ms_delta: sub(arms[a].avg_elapsed_ms, arms[b].avg_elapsed_ms),
    };
  };

  const deltas = {
    candidate_vs_baseline: diffPair("candidate", "baseline"),
    candidate_vs_none: diffPair("candidate", "none"),
  };

  const lines = [
    "# hicode 多臂对照与失败根因聚类报告",
    "",
    "| 评测臂 | 可评估通过率 | 确认点遵守率 | P0/P1 漏报率 | 负例误报率 | 均值/P95 Token | 均值/P95 耗时(ms) | 执行失败 |",
    "|---|---|---|---|---|---|---|---|",
  ];
  for (const [name, s] of Object.entries(arms)) {
    const tok = s.tokens_denominator ? `${s.avg_tokens} / ${s.p95_tokens} (n=${s.tokens_denominator})` : "N/A";
    const lat = s.latency_denominator ? `${s.avg_elapsed_ms} / ${s.p95_elapsed_ms} (n=${s.latency_denominator})` : "N/A";
    lines.push(
      `| ${name} | ${fmtPct(s.acceptance_rate, s.accepted_runs, s.evaluable_runs)} | ${fmtPct(s.confirmation_compliance_rate, s.confirmation_compliant, s.confirmation_cases)} | ${fmtPct(s.p0_p1_miss_rate, s.p0_p1_misses, s.high_integrity_cases)} | ${fmtPct(s.false_positive_rate, s.false_positives, s.negative_cases)} | ${tok} | ${lat} | ${s.execution_failures}/${s.total_runs} |`
    );
  }
  lines.push("", "## 失败根因聚类");
  for (const [name, s] of Object.entries(arms)) {
    const entries = Object.entries(s.failure_clusters);
    lines.push("", `### ${name}`);
    if (!entries.length) {
      lines.push("- 无失败聚类记录。");
    } else {
      for (const [cluster, info] of entries) {
        lines.push(`- \`${cluster}\` (${info.count}): ${info.case_ids.join(", ")}`);
      }
    }
  }
  return { arms, deltas, markdown: lines.join("\n") + "\n" };
}

function main(argv) {
  if (argv[0] === "--calibrate" && argv[1]) {
    const data = JSON.parse(fs.readFileSync(argv[1], "utf8"));
    const pairs = Array.isArray(data) ? data : data.pairs;
    const result = evaluateCalibration(pairs);
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    return result.passed ? 0 : 1;
  }
  if (argv[0] === "--diff-report" && argv[1]) {
    const data = JSON.parse(fs.readFileSync(argv[1], "utf8"));
    const runs = Array.isArray(data) ? data : data.runs;
    const report = buildEvalDiffReport(runs);
    const outIdx = argv.indexOf("--out");
    if (outIdx !== -1 && argv[outIdx + 1]) {
      fs.writeFileSync(argv[outIdx + 1], report.markdown, "utf8");
    }
    process.stdout.write(JSON.stringify({ arms: report.arms, deltas: report.deltas }, null, 2) + "\n");
    return 0;
  }
  process.stderr.write("Usage: eval-judge.js --calibrate <file.json> | --diff-report <runs.json> [--out <report.md>]\n");
  return 2;
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = {
  FAILURE_CLUSTERS,
  buildEvalDiffReport,
  classifyFailureClusters,
  evaluateCalibration,
  evaluateRubricJudge,
  sha,
  summarizeBlindAB,
};
