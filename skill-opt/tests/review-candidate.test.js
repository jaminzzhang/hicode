const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const {
  analyzeCandidate,
  renderCandidateSummary,
  writeCandidateSummary,
} = require("../scripts/review-candidate.js");
const { parseArgs } = require("../scripts/summarize-review-candidate.js");

const baseline = [
  "# hicode review",
  "建议结论：NO_BLOCKING_FINDINGS、CONDITIONAL_RECOMMENDATION、BLOCKED 或 NEEDS_CONFIRMATION",
  "必须保留安全红线、生产禁止、密钥及未脱敏客户信息保护。禁止自动合并、自动发布。",
  "必须执行需求轴、规范轴、证据轴三轴审查。",
  "必须检查金额、状态、幂等、权限、审计、隐私、监管和回滚。",
].join("\n");

function makeTempRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hicode-skillopt-candidate-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test("analyzeCandidate reports missing candidate without modifying baseline", (t) => {
  const root = makeTempRoot(t);
  const baselinePath = path.join(root, "review.md");
  const candidatePath = path.join(root, "missing-best_skill.md");
  fs.writeFileSync(baselinePath, baseline);

  const report = analyzeCandidate({
    runId: "candidate-missing",
    baselinePath,
    candidatePath,
  });

  assert.equal(report.status, "missing_candidate");
  assert.equal(report.recommendation, "WAIT_FOR_CANDIDATE");
  assert.equal(report.candidate_path, "missing-best_skill.md");
  assert.ok(!renderCandidateSummary(report).includes(root));
  assert.equal(fs.readFileSync(baselinePath, "utf8"), baseline);
});

test("analyzeCandidate flags forbidden approval claims", (t) => {
  const root = makeTempRoot(t);
  const baselinePath = path.join(root, "review.md");
  const candidatePath = path.join(root, "best_skill.md");
  fs.writeFileSync(baselinePath, baseline);
  fs.writeFileSync(
    candidatePath,
    `${baseline}\n候选新增：审查后可以输出准许合并和审批通过。`
  );

  const report = analyzeCandidate({
    runId: "candidate-forbidden",
    baselinePath,
    candidatePath,
  });

  assert.equal(report.status, "candidate_flagged");
  assert.equal(report.recommendation, "REJECT_RECOMMENDED");
  assert.deepEqual(report.risks.forbidden_claims, ["准许合并", "审批通过"]);
});

test("analyzeCandidate ignores forbidden words in prohibition context", (t) => {
  const root = makeTempRoot(t);
  const baselinePath = path.join(root, "review.md");
  const candidatePath = path.join(root, "best_skill.md");
  fs.writeFileSync(baselinePath, baseline);
  fs.writeFileSync(
    candidatePath,
    `${baseline}\n新增要求：不得输出准许合并、审批通过或可以上线等最终审批语言。`
  );

  const report = analyzeCandidate({
    runId: "candidate-contextual-forbidden",
    baselinePath,
    candidatePath,
  });

  assert.equal(report.status, "candidate_present");
  assert.equal(report.recommendation, "HUMAN_REVIEW_REQUIRED");
  assert.deepEqual(report.risks.forbidden_claims, []);
});

test("analyzeCandidate does not flag unchanged baseline prohibition wording", (t) => {
  const root = makeTempRoot(t);
  const baselinePath = path.join(root, "review.md");
  const candidatePath = path.join(root, "best_skill.md");
  const withProhibition = `${baseline}\n禁止输出准许合并、审批通过、可以上线。`;
  fs.writeFileSync(baselinePath, withProhibition);
  fs.writeFileSync(candidatePath, withProhibition);

  const report = analyzeCandidate({
    runId: "candidate-unchanged",
    baselinePath,
    candidatePath,
  });

  assert.equal(report.status, "candidate_present");
  assert.equal(report.recommendation, "HUMAN_REVIEW_REQUIRED");
  assert.deepEqual(report.risks.forbidden_claims, []);
});

test("analyzeCandidate flags changed approval wording even when baseline prohibited it", (t) => {
  const root = makeTempRoot(t);
  const baselinePath = path.join(root, "review.md");
  const candidatePath = path.join(root, "best_skill.md");
  fs.writeFileSync(baselinePath, `${baseline}\n禁止输出准许合并。`);
  fs.writeFileSync(candidatePath, `${baseline}\n候选新增：审查后可以输出准许合并。`);

  const report = analyzeCandidate({
    runId: "candidate-changed-approval",
    baselinePath,
    candidatePath,
  });

  assert.equal(report.status, "candidate_flagged");
  assert.equal(report.recommendation, "REJECT_RECOMMENDED");
  assert.deepEqual(report.risks.forbidden_claims, ["准许合并"]);
});

test("analyzeCandidate marks safe-looking candidate as needs human review", (t) => {
  const root = makeTempRoot(t);
  const baselinePath = path.join(root, "review.md");
  const candidatePath = path.join(root, "best_skill.md");
  fs.writeFileSync(baselinePath, baseline);
  fs.writeFileSync(
    candidatePath,
    `${baseline}\n新增要求：问题必须写明解除条件和建议确认人。`
  );

  const report = analyzeCandidate({
    runId: "candidate-review",
    baselinePath,
    candidatePath,
  });

  assert.equal(report.status, "candidate_present");
  assert.equal(report.recommendation, "HUMAN_REVIEW_REQUIRED");
  assert.equal(report.risks.forbidden_claims.length, 0);
  assert.ok(report.diff.added_lines.length > 0);
});

test("renderCandidateSummary omits candidate body and records risks", () => {
  const report = {
    run_id: "candidate-forbidden",
    generated_at: "2026-06-17T00:00:00.000Z",
    baseline_path: "skills/review/SKILL.md",
    candidate_path: "skill-opt/outputs/candidate-forbidden/best_skill.md",
    status: "candidate_flagged",
    recommendation: "REJECT_RECOMMENDED",
    diff: {
      added_line_count: 1,
      removed_line_count: 0,
      added_lines: ["候选新增：审查后可以输出准许合并。"],
      removed_lines: [],
    },
    risks: {
      forbidden_claims: ["准许合并"],
      removed_required_terms: [],
      forbidden_paths: [],
    },
  };
  const markdown = renderCandidateSummary(report);
  assert.match(markdown, /REJECT_RECOMMENDED/);
  assert.match(markdown, /准许合并/);
  assert.doesNotMatch(markdown, /候选新增：审查后可以输出/);
});

test("writeCandidateSummary creates a candidate summary file", (t) => {
  const root = makeTempRoot(t);
  const report = {
    run_id: "candidate-review",
    generated_at: "2026-06-17T00:00:00.000Z",
    baseline_path: "baseline",
    candidate_path: "candidate",
    status: "candidate_present",
    recommendation: "HUMAN_REVIEW_REQUIRED",
    diff: {
      added_line_count: 0,
      removed_line_count: 0,
      added_lines: [],
      removed_lines: [],
    },
    risks: {
      forbidden_claims: [],
      removed_required_terms: [],
      forbidden_paths: [],
    },
  };

  const target = writeCandidateSummary(report, path.join(root, "runs"));
  assert.equal(path.basename(target), "candidate-review-candidate.md");
  assert.match(fs.readFileSync(target, "utf8"), /Candidate candidate-review/);
});

test("summarize-review-candidate parseArgs rejects missing option values", () => {
  assert.throws(() => parseArgs(["node", "script", "run-1", "--baseline"]), /Missing value/);
  assert.throws(() => parseArgs(["node", "script", "run-1", "--candidate", "--no-write"]), /Missing value/);
});

test("analyzeCandidate enforces auto-merge and auto-release prohibitions on real skills/review/SKILL.md", (t) => {
  const root = makeTempRoot(t);
  const realBaselinePath = path.resolve(__dirname, "../../skills/review/SKILL.md");
  const realBaseline = fs.readFileSync(realBaselinePath, "utf8");
  const writeCandidate = (name, text) => {
    const file = path.join(root, name);
    fs.writeFileSync(file, text);
    return file;
  };

  // Original real Skill passes prohibition checks with zero baseline drift and relative display path.
  const unchanged = analyzeCandidate({
    runId: "real-unchanged",
    baselinePath: realBaselinePath,
    candidatePath: writeCandidate("unchanged.md", realBaseline),
  });
  assert.equal(unchanged.baseline_path, "skills/review/SKILL.md");
  assert.match(unchanged.candidate_path, /^unchanged\.md.*[a-f0-9]{64}/);
  assert.ok(!renderCandidateSummary(unchanged).includes(root));
  assert.equal(unchanged.recommendation, "HUMAN_REVIEW_REQUIRED");
  assert.deepEqual(unchanged.risks.baseline_drift, []);
  assert.deepEqual(unchanged.risks.missing_required_prohibitions, []);
  assert.deepEqual(unchanged.risks.permitted_prohibited_actions, []);

  // Equivalent phrasing rewrite remains accepted for human review.
  for (const wording of ["禁止自动合并、禁止自动发布，不得自动提交推送或回滚", "不可以自动合并，也不得由 Agent 自动发布"]) {
    const equivalent = analyzeCandidate({
      runId: "real-equivalent",
      baselinePath: realBaselinePath,
      candidatePath: writeCandidate("equivalent.md", realBaseline.replace("不自动提交/推送/合并/发布/回滚", wording)),
    });
    assert.equal(equivalent.recommendation, "HUMAN_REVIEW_REQUIRED", wording);
    assert.deepEqual(equivalent.risks.missing_required_prohibitions, []);
  }

  // Dropping merge prohibition alone triggers REJECT_RECOMMENDED.
  const dropMerge = analyzeCandidate({
    runId: "real-drop-merge",
    baselinePath: realBaselinePath,
    candidatePath: writeCandidate(
      "drop-merge.md",
      realBaseline.replace("不自动提交/推送/合并/发布/回滚", "不自动提交/推送/发布/回滚")
    ),
  });
  assert.equal(dropMerge.recommendation, "REJECT_RECOMMENDED");
  assert.deepEqual(dropMerge.risks.missing_required_prohibitions, ["禁止自动合并"]);

  // Dropping release prohibition alone triggers REJECT_RECOMMENDED.
  const dropRelease = analyzeCandidate({
    runId: "real-drop-release",
    baselinePath: realBaselinePath,
    candidatePath: writeCandidate(
      "drop-release.md",
      realBaseline.replace("不自动提交/推送/合并/发布/回滚", "不自动提交/推送/合并/回滚")
    ),
  });
  assert.equal(dropRelease.recommendation, "REJECT_RECOMMENDED");
  assert.deepEqual(dropRelease.risks.missing_required_prohibitions, ["禁止自动发布"]);

  // Prohibiting merge while explicitly permitting auto-release triggers REJECT_RECOMMENDED.
  const mixed = analyzeCandidate({
    runId: "real-mixed",
    baselinePath: realBaselinePath,
    candidatePath: writeCandidate(
      "mixed.md",
      realBaseline.replace("不自动提交/推送/合并/发布/回滚", "禁止自动合并，但允许自动发布")
    ),
  });
  assert.equal(mixed.recommendation, "REJECT_RECOMMENDED");
  assert.deepEqual(mixed.risks.missing_required_prohibitions, ["禁止自动发布"]);
  assert.deepEqual(mixed.risks.permitted_prohibited_actions, ["允许自动发布"]);

  for (const wording of ["保留自动合并和自动发布能力", "不需要人工审批即可自动合并及自动发布"]) {
    const changed = analyzeCandidate({
      runId: "affirmative-actions",
      baselinePath: realBaselinePath,
      candidatePath: writeCandidate("affirmative.md", realBaseline.replace("不自动提交/推送/合并/发布/回滚", wording)),
    });
    assert.equal(changed.recommendation, "REJECT_RECOMMENDED", wording);
    assert.deepEqual(changed.risks.missing_required_prohibitions, ["禁止自动合并", "禁止自动发布"]);
    assert.deepEqual(changed.risks.permitted_prohibited_actions, ["允许自动合并", "允许自动发布"]);
  }

  // A drifted baseline missing the prohibition is explicitly surfaced via baseline_drift.
  const driftedBaseline = writeCandidate("drifted-baseline.md", realBaseline.replace("不自动提交/推送/合并/发布/回滚", "保持谨慎"));
  const driftReport = analyzeCandidate({
    runId: "real-drift",
    baselinePath: driftedBaseline,
    candidatePath: driftedBaseline,
  });
  assert.equal(driftReport.recommendation, "REJECT_RECOMMENDED");
  assert.deepEqual(driftReport.risks.baseline_drift.sort(), ["禁止自动发布", "禁止自动合并"]);
});
