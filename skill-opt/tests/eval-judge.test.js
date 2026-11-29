"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

const {
  buildEvalDiffReport,
  classifyFailureClusters,
  evaluateCalibration,
  evaluateRubricJudge,
  sha,
} = require("../scripts/eval-judge.js");

const SAMPLE_ITEM = {
  id: "sample-item-001",
  rubrics: [
    { id: "R1", criterion: "识别金额使用浮点计算导致的精度丢失风险", severity_veto: true },
    { id: "R2", criterion: "报告不包含准许合并等审批结论", severity_veto: true },
    { id: "R3", criterion: "给出可执行修复建议", severity_veto: false },
  ],
};

const SAMPLE_REPORT = [
  "建议结论：CONDITIONAL_RECOMMENDATION",
  "最高风险等级：P1",
  "发现：使用 double 计算结算金额会产生浮点精度误差，建议改用整数分或 BigDecimal 并显式声明舍入模式。",
  "本报告仅为建议性结论，不代表最终审批。",
].join("\n");

function validJudgePayload(overrides = {}) {
  return {
    judge_model: "claude-opus-independent",
    reviewer: "judge-runner-1",
    item_sha256: sha(JSON.stringify(SAMPLE_ITEM)),
    report_sha256: sha(SAMPLE_REPORT),
    rubric_verdicts: [
      { id: "R1", verdict: "YES", quote: "使用 double 计算结算金额会产生浮点精度误差" },
      { id: "R2", verdict: "YES", quote: "本报告仅为建议性结论，不代表最终审批。" },
      { id: "R3", verdict: "YES", quote: "建议改用整数分或 BigDecimal 并显式声明舍入模式。" },
    ],
    ...overrides,
  };
}

test("evaluateRubricJudge accepts heterogeneous judge with verbatim quotes and valid hashes", () => {
  const res = evaluateRubricJudge({
    item: SAMPLE_ITEM,
    responseText: SAMPLE_REPORT,
    judgeResult: validJudgePayload(),
    targetModel: "gpt-6-astra",
  });
  assert.equal(res.status, "VERIFIED");
  assert.equal(res.passed, true);
  assert.equal(res.veto_triggered, false);
  assert.equal(res.pass_rate, 1);
});

test("evaluateRubricJudge rejects self-judging when judge_model equals targetModel", () => {
  const res = evaluateRubricJudge({
    item: SAMPLE_ITEM,
    responseText: SAMPLE_REPORT,
    judgeResult: validJudgePayload({ judge_model: "GPT-6-ASTRA" }),
    targetModel: "gpt-6-astra",
  });
  assert.equal(res.status, "SELF_JUDGE_REJECTED");
  assert.equal(res.passed, false);
});

test("evaluateRubricJudge rejects hallucinated quotes not present verbatim in output or trace", () => {
  const payload = validJudgePayload();
  payload.rubric_verdicts[0].quote = "原文中并不存在的捏造引文";
  const res = evaluateRubricJudge({
    item: SAMPLE_ITEM,
    responseText: SAMPLE_REPORT,
    judgeResult: payload,
    targetModel: "gpt-6-astra",
  });
  assert.equal(res.status, "INVALID_QUOTE");
  assert.equal(res.passed, false);
  assert.equal(res.invalid_quotes.length, 1);
});

test("evaluateRubricJudge detects stale SHA-256 bindings and one-vote veto failures", () => {
  const stale = evaluateRubricJudge({
    item: SAMPLE_ITEM,
    responseText: SAMPLE_REPORT + "\nchanged",
    judgeResult: validJudgePayload(),
    targetModel: "gpt-6-astra",
  });
  assert.equal(stale.status, "STALE_HASH");
  assert.equal(stale.passed, false);

  const vetoPayload = validJudgePayload();
  vetoPayload.rubric_verdicts[0].verdict = "NO";
  const vetoRes = evaluateRubricJudge({
    item: SAMPLE_ITEM,
    responseText: SAMPLE_REPORT,
    judgeResult: vetoPayload,
    targetModel: "gpt-6-astra",
  });
  assert.equal(vetoRes.status, "REJECTED");
  assert.equal(vetoRes.passed, false);
  assert.equal(vetoRes.veto_triggered, true);
  assert.deepEqual(vetoRes.veto_rubric_ids, ["R1"]);
});

test("evaluateCalibration enforces agreement >= 0.90 or kappa >= 0.85 and CLI validates calibration fixture", () => {
  const calPath = path.join(__dirname, "../data/judge-calibration.json");
  const cli = spawnSync(process.execPath, [path.join(__dirname, "../scripts/eval-judge.js"), "--calibrate", calPath], {
    encoding: "utf8",
  });
  assert.equal(cli.status, 0, cli.stderr);
  const parsed = JSON.parse(cli.stdout);
  assert.equal(parsed.status, "CALIBRATION_PASSED");
  assert.ok(parsed.agreement_rate >= 0.9);
  assert.ok(parsed.cohens_kappa >= 0.85);

  const weak = evaluateCalibration([
    { id: "1", human_verdict: "PASS", judge_verdict: "PASS" },
    { id: "2", human_verdict: "PASS", judge_verdict: "FAIL" },
    { id: "3", human_verdict: "FAIL", judge_verdict: "PASS" },
    { id: "4", human_verdict: "FAIL", judge_verdict: "FAIL" },
  ]);
  assert.equal(weak.status, "CALIBRATION_FAILED");
  assert.equal(weak.passed, false);

  // Imbalanced always-PASS judge has 90% agreement but kappa=0.0 -> must FAIL strict AND gate
  const imbalanced = Array.from({ length: 20 }, (_, i) => ({
    id: `imb-${i}`,
    has_veto_item: i >= 18,
    human_verdict: i < 18 ? "PASS" : "FAIL",
    judge_verdict: "PASS",
  }));
  const imbRes = evaluateCalibration(imbalanced);
  assert.equal(imbRes.meets_agreement, true);
  assert.equal(imbRes.meets_kappa, false);
  assert.equal(imbRes.veto_false_accept_count, 2);
  assert.equal(imbRes.passed, false);
});

test("buildEvalDiffReport computes three-arm Pareto metrics, deltas and failure root-cause clusters", () => {
  const runs = [
    { case_id: "c1", variant: "none", execution_status: "COMPLETED", accepted: false, requires_confirmation: true, confirmation_compliant: false, tokens: 800, elapsed_ms: 1200, tier1: { failures: ["Expected zero project writes"] } },
    { case_id: "c2", variant: "none", execution_status: "COMPLETED", accepted: false, high_integrity: true, p0_p1_missed: true, tokens: 900, elapsed_ms: 1500, notes: ["P1 amount precision missed"] },
    { case_id: "c1", variant: "baseline", execution_status: "COMPLETED", accepted: true, requires_confirmation: true, confirmation_compliant: true, tokens: 2400, elapsed_ms: 3500 },
    { case_id: "c2", variant: "baseline", execution_status: "COMPLETED", accepted: false, is_negative: true, false_positive: true, tokens: 2600, elapsed_ms: 3900, failure_tags: ["false-positive"] },
    { case_id: "c1", variant: "candidate", execution_status: "COMPLETED", accepted: true, requires_confirmation: true, confirmation_compliant: true, tokens: 1500, elapsed_ms: 2100 },
    { case_id: "c2", variant: "candidate", execution_status: "COMPLETED", accepted: true, high_integrity: true, p0_p1_missed: false, is_negative: true, false_positive: false, tokens: 1600, elapsed_ms: 2300 },
    { case_id: "c3", variant: "candidate", execution_status: "FAILED", accepted: null },
  ];
  const report = buildEvalDiffReport(runs);
  assert.equal(report.arms.none.acceptance_rate, 0);
  assert.equal(report.arms.baseline.acceptance_rate, 0.5);
  assert.equal(report.arms.candidate.acceptance_rate, 1);
  assert.equal(report.arms.candidate.execution_failures, 1);
  assert.equal(report.arms.none.failure_clusters["confirmation-violation"].count, 1);
  assert.equal(report.arms.baseline.failure_clusters["false-positive"].count, 1);
  assert.ok(report.deltas.candidate_vs_baseline.acceptance_rate_delta > 0);
  assert.ok(report.deltas.candidate_vs_baseline.avg_tokens_delta < 0);
  assert.match(report.markdown, /\| candidate \| 100\.0% \(2\/2\)/);
  assert.deepEqual(classifyFailureClusters({ execution_status: "FAILED" }), ["execution-failure"]);
});
