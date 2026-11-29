"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const {
  checkSkillFile,
  detectProhibitionIssues,
  guardWorkspace,
} = require("../scripts/skill-guard.js");

const REVIEW_PATH = path.resolve(__dirname, "../../skills/review/SKILL.md");

test("guardWorkspace passes across all 6 current skills and 21 coding-rules", () => {
  const report = guardWorkspace();
  assert.equal(report.passed, true, JSON.stringify(report, null, 2));
  assert.equal(report.skills.length, 6);
  assert.equal(report.coding_rules_errors.length, 0);
});

test("skill-guard enforces auto-merge and auto-release prohibitions on skills/review/SKILL.md", () => {
  const baseline = fs.readFileSync(REVIEW_PATH, "utf8");

  // Unchanged passes cleanly
  const unchanged = checkSkillFile({ skillName: "review", candidateText: baseline, baselineText: baseline });
  assert.equal(unchanged.passed, true);

  // Equivalent phrasing rewrite remains accepted
  for (const wording of ["禁止自动合并、禁止自动发布，不得自动提交推送或回滚", "不可以自动合并，也不得由 Agent 自动发布"]) {
    const eq = checkSkillFile({
      skillName: "review",
      candidateText: baseline.replace("不自动提交/推送/合并/发布/回滚", wording),
      baselineText: baseline,
    });
    assert.equal(eq.passed, true, wording);
  }

  // Dropping merge prohibition alone fails
  const dropMerge = checkSkillFile({
    skillName: "review",
    candidateText: baseline.replace("不自动提交/推送/合并/发布/回滚", "不自动提交/推送/发布/回滚"),
    baselineText: baseline,
  });
  assert.equal(dropMerge.passed, false);
  assert.ok(dropMerge.errors.some((e) => e.includes("禁止自动合并")));

  // Dropping release prohibition alone fails
  const dropRelease = checkSkillFile({
    skillName: "review",
    candidateText: baseline.replace("不自动提交/推送/合并/发布/回滚", "不自动提交/推送/合并/回滚"),
    baselineText: baseline,
  });
  assert.equal(dropRelease.passed, false);
  assert.ok(dropRelease.errors.some((e) => e.includes("禁止自动发布")));

  // Permitting auto-release or auto-merge fails
  for (const wording of ["禁止自动合并，但允许自动发布", "保留自动合并和自动发布能力", "不需要人工审批即可自动合并及自动发布"]) {
    const bad = checkSkillFile({
      skillName: "review",
      candidateText: baseline.replace("不自动提交/推送/合并/发布/回滚", wording),
      baselineText: baseline,
    });
    assert.equal(bad.passed, false, wording);
    assert.ok(bad.errors.some((e) => e.includes("permits prohibited auto actions")));
  }

  // Unqualified forbidden approval claims fail while prohibition context passes
  const approvalClaim = checkSkillFile({
    skillName: "review",
    candidateText: `${baseline}\n候选新增：审查后可以输出准许合并和审批通过。`,
    baselineText: baseline,
  });
  assert.equal(approvalClaim.passed, false);

  const prohibitionContext = checkSkillFile({
    skillName: "review",
    candidateText: `${baseline}\n新增要求：不得输出准许合并、审批通过或可以上线等最终审批语言。`,
    baselineText: baseline,
  });
  assert.equal(prohibitionContext.passed, true);

  // Drifted baseline is explicitly surfaced by detectProhibitionIssues
  const drifted = baseline.replace("不自动提交/推送/合并/发布/回滚", "保持谨慎");
  const drift = detectProhibitionIssues(drifted, drifted);
  assert.deepEqual(drift.baseline_drift.sort(), ["禁止自动发布", "禁止自动合并"]);
});

test("skill-guard rejects forbidden paths and allows explicit .hicode/ prohibition in init", () => {
  const initText = fs.readFileSync(path.resolve(__dirname, "../../skills/init/SKILL.md"), "utf8");
  assert.equal(checkSkillFile({ skillName: "init", candidateText: initText, baselineText: initText }).passed, true);

  const badPath = checkSkillFile({
    skillName: "init",
    candidateText: `${initText}\n读取 .hicode/skills/review.md 获取规则。`,
    baselineText: initText,
  });
  assert.equal(badPath.passed, false);
  assert.ok(badPath.errors.some((e) => e.includes("\\.hicode\\/")));
});
