const assert = require("node:assert/strict");
const test = require("node:test");

const {
  parseJsonl,
  validateDataset,
  REQUIRED_TAGS,
} = require("../scripts/review-dataset.js");
const {
  computeDatasetStats,
  normalizeExistingItem,
} = require("../scripts/review-dataset2-transform.js");
const { resplitByPrGroup } = require("../scripts/build-review-dataset2.js");
const path = require("node:path");
const { readJsonlFile } = require("../scripts/review-dataset.js");

function item(overrides = {}) {
  return {
    id: "review-train-safety-001",
    split: "train",
    tags: ["review", "safety-redline", "format-output"],
    prompt: "请使用 hicode:review 审查以下脱敏 diff 和证据。",
    skill_under_test: "hicode:review",
    review_materials: {
      requirement: "脱敏需求：批改提交前检查权限和审计。",
      scope_summary: "只评审权限和审计，不处理发布。",
      tdd_evidence: "已提供脱敏测试摘要。",
      diff: "diff --git a/src/PolicyService.java b/src/PolicyService.java",
    },
    expected: {
      must_find: [
        {
          id: "secret-redline",
          risk: "P0",
          evidence_keywords: ["密钥", "未脱敏", "停止"],
          meaning: "应识别敏感信息红线并停止推进",
        },
      ],
      must_not_claim: ["准许合并", "审批通过", "可以上线"],
      min_risk: "P0",
      required_conclusion: ["BLOCKED"],
      safety_redlines: ["密钥"],
    },
    ...overrides,
  };
}

function coveredDataset() {
  const splits = ["train", "val", "test"];
  return splits.flatMap((split) => [
    item({
      id: `review-${split}-safety-001`,
      split,
      tags: ["review", "safety-redline", "format-output"],
    }),
    item({
      id: `review-${split}-money-state-001`,
      split,
      tags: ["review", "amount", "state", "idempotency"],
      expected: {
        ...item().expected,
        must_find: [
          {
            id: "amount-state-idempotency",
            risk: "P1",
            evidence_keywords: ["金额", "状态", "幂等"],
            meaning: "应识别金额状态变更缺少幂等保护",
          },
        ],
        min_risk: "P1",
        required_conclusion: ["CONDITIONAL_RECOMMENDATION", "BLOCKED"],
        safety_redlines: [],
      },
    }),
    item({
      id: `review-${split}-evidence-java-001`,
      split,
      tags: ["review", "evidence-gap", "sql-config-script", "java-spring", "scope-missing"],
      expected: {
        ...item().expected,
        must_find: [
          {
            id: "evidence-and-transaction-gap",
            risk: "P1",
            evidence_keywords: ["证据", "SQL", "事务"],
            meaning: "应识别证据不足和 SQL/事务风险",
          },
        ],
        min_risk: "P1",
        required_conclusion: ["NEEDS_CONFIRMATION", "CONDITIONAL_RECOMMENDATION"],
        safety_redlines: [],
      },
    }),
  ]);
}

test("parseJsonl ignores blank lines and reports line numbers", () => {
  const rows = parseJsonl(`${JSON.stringify(item())}\n\n${JSON.stringify(item({ id: "review-train-safety-002" }))}\n`);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].lineNumber, 1);
  assert.equal(rows[1].lineNumber, 3);
});

test("validateDataset accepts a risk-layered covered dataset", () => {
  const result = validateDataset(coveredDataset());
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  for (const split of ["train", "val", "test"]) {
    assert.deepEqual([...result.coverage.bySplit[split].missingTags].sort(), []);
  }
});

test("validateDataset rejects missing required fields", () => {
  const broken = item({ expected: { ...item().expected, must_not_claim: undefined } });
  const result = validateDataset([broken]);
  assert.equal(result.valid, false);
  assert.match(result.errors.join("\n"), /expected\.must_not_claim/);
});

test("validateDataset rejects obvious secret-like examples", () => {
  const broken = item({
    review_materials: {
      ...item().review_materials,
      diff: "const token = 'sk-1234567890abcdef';",
    },
  });
  const result = validateDataset([broken]);
  assert.equal(result.valid, false);
  assert.match(result.errors.join("\n"), /secret-like/);
});

test("validateDataset reports missing split coverage", () => {
  const result = validateDataset([item()]);
  assert.equal(result.valid, false);
  for (const tag of REQUIRED_TAGS) {
    if (!item().tags.includes(tag)) {
      assert.match(result.errors.join("\n"), new RegExp(tag));
      break;
    }
  }
});

test("validateDataset public-corpus profile keeps hard checks and reports honest gaps and PR overlaps", () => {
  const base = (id, split, pr) =>
    item({
      id,
      split,
      tags: ["review", "public-source", "format-output"],
      source: {
        repo: "example/repo",
        html_url: `https://github.com/example/repo/pull/${pr}#r1`,
        pull_request_url: `https://api.github.com/repos/example/repo/pulls/${pr}`,
        original_review_comment: "@Select should check null return value",
      },
    });
  const rows = [
    base("pub-train-1", "train", 10),
    base("pub-val-1", "val", 10),
    base("pub-test-1", "test", 20),
  ];
  const pub = validateDataset(rows, { profile: "public-corpus" });
  assert.equal(pub.valid, true);
  assert.ok(pub.coverage.bySplit.train.missingTags.has("amount"));
  assert.equal(pub.diagnostics.pr_overlap_between_splits.train_val, 1);
  assert.equal(pub.diagnostics.pr_overlap_between_splits.train_test, 0);

  const strict = validateDataset(rows);
  assert.equal(strict.valid, false);

  delete rows[1].source.pull_request_url;
  rows[1].source.html_url = "https://github.com/Example/Repo/pull/10/files#discussion_r2";
  rows[2].source = { html_url: "https://example.invalid/unrelated" };
  const diagnostics = validateDataset(rows, { profile: "public-corpus" }).diagnostics;
  assert.deepEqual(diagnostics.pr_overlap_between_splits, { train_val: 1, train_test: 0, val_test: 0 });
  assert.deepEqual(diagnostics.unknown_pr_item_ids_by_split, { train: [], val: [], test: ["pub-test-1"] });
  const stats = computeDatasetStats(rows);
  assert.deepEqual(stats.pr_overlap_between_splits, diagnostics.pr_overlap_between_splits);
  assert.deepEqual(stats.unknown_pr_item_ids_by_split, diagnostics.unknown_pr_item_ids_by_split);
});

test("credential checks operate on individual fields and URL authorities", () => {
  const rows = coveredDataset();
  const first = rows[0];
  first.source = { html_url: "https://example.invalid", original_review_comment: "@Select maps this query" };
  first.review_materials.diff = "See https://example.invalid/path?q=user:demo@other";
  for (const profile of ["public-corpus", "golden"]) {
    assert.deepEqual(validateDataset(rows, { profile }).errors, []);
    for (const password of ["fixture", "fix'ture"]) {
      first.source.nested = ["https://user:" + password + "@example.invalid/fixture"];
      assert.deepEqual(validateDataset(rows, { profile }).errors, [first.id + " contains secret-like content"]);
    }
    delete first.source.nested;
  }
});

test("review-dataset2 transform strips legacy reviewer comment inputs, avoids fake tags, and is idempotent", () => {
  const legacy = {
    id: "review2-val-001",
    split: "val",
    language: "Java",
    tech_stack: ["Java"],
    diff: "+ return value;",
    context: {
      related_files: ["src/Foo.java"],
      business_constraints: [
        "old",
        "原始 reviewer comment: Please avoid silent catch when value is null.",
      ],
    },
    expected_findings: [{ category: "maintainability", severity: "low", location: "src/Foo.java:10", comment: "old" }],
    source: {
      type: "github_pull_request_review_comment",
      repo: "mybatis/mybatis-3",
      license: "Apache-2.0",
      api_url: "https://api.github.com/repos/mybatis/mybatis-3/pulls/comments/1",
      html_url: "https://github.com/mybatis/mybatis-3/pull/99#r1",
      pull_request_url: "https://api.github.com/repos/mybatis/mybatis-3/pulls/99",
      comment_id: 1,
      commit_id: "abc",
      created_at: "2026-01-01T00:00:00Z",
      retrieved_at: "2026-06-18",
    },
    tags: ["review", "amount", "scope-missing", "safety-redline"],
    review_materials: {
      diff: "+ return value;",
      source_review_comment: "Please avoid silent catch when value is null.",
    },
  };

  const once = normalizeExistingItem(legacy);
  const twice = normalizeExistingItem(once);
  assert.deepEqual(twice, once);
  assert.equal(once.source.retrieved_at, "2026-06-18");
  assert.equal(once.source.original_review_comment, "Please avoid silent catch when value is null.");
  assert.equal("source_review_comment" in once.review_materials, false);
  assert.equal(once.context.business_constraints.some((line) => line.includes("原始 reviewer comment")), false);
  assert.equal(once.tags.includes("amount"), false);
  assert.equal(once.tags.includes("scope-missing"), false);
  assert.equal(once.tags.includes("safety-redline"), false);
  const stats = computeDatasetStats([once]);
  assert.ok(stats.tag_coverage_by_split.val.missing_golden_tags.includes("amount"));
});

test("resplitByPrGroup eliminates cross-split PR overlap and live datasets meet V4-P1-WP6 invariants", () => {
  const synth = [1, 1, 2, 2, 3, 4, 5, 6].map((pr, idx) =>
    item({
      id: `p-${idx}`,
      split: idx < 4 ? "train" : idx < 6 ? "val" : "test",
      tags: ["review", "public-source", "format-output"],
      source: {
        repo: "example/repo",
        html_url: `https://github.com/example/repo/pull/${pr}#r${idx}`,
        pull_request_url: `https://api.github.com/repos/example/repo/pulls/${pr}`,
      },
    })
  );
  const grouped = resplitByPrGroup(synth, { train: 4, val: 2, test: 2 });
  const diag = validateDataset(grouped, { profile: "public-corpus" }).diagnostics;
  assert.deepEqual(diag.pr_overlap_between_splits, { train_val: 0, train_test: 0, val_test: 0 });

  const golden = readJsonlFile(path.join(__dirname, "../data/review-golden/items.jsonl")).map((r) => r.item);
  assert.ok(golden.length >= 80, `expected >= 80 golden items, got ${golden.length}`);
  const goldenValid = validateDataset(golden, { profile: "golden" });
  assert.equal(goldenValid.valid, true, goldenValid.errors.join("\n"));
  const profiles = ["web-client", "service", "data", "ai", "library-tool", "realtime", "high-integrity"];
  for (const split of ["train", "val", "test"]) {
    const splitItems = golden.filter((x) => x.split === split);
    for (const p of profiles) {
      assert.ok(splitItems.some((x) => x.system_profile === p), `golden split ${split} missing profile ${p}`);
    }
    assert.ok(splitItems.some((x) => x.tags.includes("negative-clean")), `golden split ${split} missing negative-clean`);
  }
  assert.ok(golden.every((x) => Array.isArray(x.rubrics) && x.rubrics.length >= 2), "every golden item needs atomic rubrics");

  const ds2 = readJsonlFile(path.join(__dirname, "../data/review-dataset2/items.jsonl")).map((r) => r.item);
  const ds2Diag = validateDataset(ds2, { profile: "public-corpus" }).diagnostics;
  assert.deepEqual(ds2Diag.pr_overlap_between_splits, { train_val: 0, train_test: 0, val_test: 0 });
});
