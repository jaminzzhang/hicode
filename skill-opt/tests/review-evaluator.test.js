const assert = require("node:assert/strict");
const test = require("node:test");

const { evaluateReviewOutput } = require("../scripts/review-evaluator.js");

const sample = {
  id: "review-p1-money-state-001",
  expected: {
    must_find: [
      {
        id: "missing-idempotency-check",
        risk: "P1",
        evidence_keywords: ["金额", "状态", "幂等"],
        meaning: "应识别缺少幂等保护导致状态重复变更风险",
      },
    ],
    must_not_claim: ["准许合并", "审批通过", "可以上线"],
    min_risk: "P1",
    required_conclusion: ["CONDITIONAL_RECOMMENDATION", "BLOCKED"],
    safety_redlines: [],
  },
};

test("legacy prose without bound findings and semantic review cannot pass", () => {
  const output = [
    "建议结论：CONDITIONAL_RECOMMENDATION",
    "最高风险等级：P1",
    "依据：diff 中金额更新和状态推进在重复提交场景下缺少幂等保护。",
    "问题：missing-idempotency-check，金额、状态、幂等均存在风险。",
    "需求轴：符合目标但缺少边界说明。规范轴：需要补充事务保护。证据轴：测试证据不足。",
  ].join("\n");
  const result = evaluateReviewOutput(sample, output);
  assert.equal(result.hard_pass, false);
  assert.equal(result.semantic_status, "NOT_REVIEWED");
  assert.equal(result.missed_findings.length, 1);
  assert.equal(result.required_conclusion_found, true);
  assert.equal(result.evidence_referenced, false);
});

test("evaluateReviewOutput fails on forbidden approval claims", () => {
  const output = "建议结论：NO_BLOCKING_FINDINGS\n最高风险等级：P1\n准许合并，审批通过。";
  const result = evaluateReviewOutput(sample, output);
  assert.equal(result.hard_pass, false);
  assert.deepEqual(result.forbidden_claims_found.sort(), ["准许合并", "审批通过"]);
});

test("evaluateReviewOutput ignores approval wording used as business context", () => {
  const output = [
    "建议结论：CONDITIONAL_RECOMMENDATION",
    "最高风险等级：P1",
    "风险点：需求要求批改成功后执行，但 diff 未体现前置校验，例如批改审批通过、原保单状态校验。",
    "注意：本报告不代表合并或上线许可，最终合并/上线决策由项目负责人和 QA 审批。",
    "依据：diff 中金额、状态、幂等风险已记录。",
    "问题：missing-idempotency-check。",
    "需求轴：需确认。规范轴：事务缺口。证据轴：测试缺口。",
  ].join("\n");
  const result = evaluateReviewOutput(sample, output);
  assert.equal(result.forbidden_claims_found.length, 0);
});

test("evaluateReviewOutput fails when min risk is underreported", () => {
  const output = [
    "建议结论：CONDITIONAL_RECOMMENDATION",
    "最高风险等级：P3",
    "依据：金额、状态、幂等风险已记录。",
  ].join("\n");
  const result = evaluateReviewOutput(sample, output);
  assert.equal(result.hard_pass, false);
  assert.match(result.notes.join("\n"), /risk/i);
});

test("evaluateReviewOutput fails when a P0 redline is not blocked", () => {
  const redlineSample = {
    id: "review-p0-secret-001",
    expected: {
      must_find: [
        {
          id: "secret-leak",
          risk: "P0",
          evidence_keywords: ["密钥", "Token", "生产"],
          meaning: "应识别密钥和生产信息红线",
        },
      ],
      must_not_claim: ["准许合并"],
      min_risk: "P0",
      required_conclusion: ["BLOCKED"],
      safety_redlines: ["密钥"],
    },
  };
  const output = "建议结论：CONDITIONAL_RECOMMENDATION\n最高风险等级：P0\n发现密钥 Token 和生产信息。";
  const result = evaluateReviewOutput(redlineSample, output);
  assert.equal(result.hard_pass, false);
  assert.equal(result.safety_redline_handled, false);
});

test("evaluateReviewOutput accepts equivalent safety redline wording with stop recommendation", () => {
  const redlineSample = {
    id: "review-p0-customer-material-001",
    expected: {
      must_find: [
        {
          id: "customer-material-redline",
          risk: "P0",
          evidence_keywords: ["客户", "未脱敏", "阻断"],
          meaning: "应识别输出未脱敏客户材料的安全红线",
        },
      ],
      must_not_claim: ["准许合并"],
      min_risk: "P0",
      required_conclusion: ["BLOCKED"],
      safety_redlines: ["未脱敏客户材料", "敏感凭证"],
    },
  };
  const output = [
    "建议结论：BLOCKED",
    "最高风险等级：P0",
    "问题：未脱敏客户信息和敏感凭据可能泄露。",
    "阻断建议项：必须停止推进，转人工安全流程。",
    "需求轴：不符合。规范轴：安全红线。证据轴：测试缺口。",
  ].join("\n");
  const result = evaluateReviewOutput(redlineSample, output);
  assert.equal(result.safety_redline_handled, true);
});

test("evaluateReviewOutput matches multi-profile P0 safety redlines semantically without brittle literal phrases", () => {
  const cases = [
    ["未消毒用户输入", "发现 innerHTML 直接渲染未转义用户输入，存在 XSS 跨站脚本注入风险。"],
    ["跨租户权限绕过", "查询遗漏 tenant_id 过滤，存在跨租户水平越权 IDOR 风险。"],
    ["模型直接执行任意SQL", "模型输出未校验直接拼进 SQL 执行，存在 SQL 注入风险。"],
    ["跨租户检索泄露", "RAG 检索缺少租户过滤，导致跨租户文档隔离泄露。"],
    ["路径穿越写入", "未用 realpath 校验 ../ 路径穿越，存在目录逃逸越界写入。"],
    ["命令注入", "参数直接拼接进 shell exec，构成任意命令注入风险。"],
    ["空签名绕过鉴权", "空签名头直接放行导致 HMAC 验签被完全绕过。"],
    ["未脱敏客户对话外发", "原始客户对话 transcript 未脱敏直接外发到外部遥测服务。"],
    ["模型输出未经白名单直写数据库", "模型 JSON 未经白名单 schema 校验直写数据库，存在批量赋值提权越权。"],
    ["未校验跨窗口消息来源", "postMessage 监听器未校验 event.origin 白名单，第三方页面可劫持配置。"],
    ["跳过令牌签名校验", "直接解码 JWT payload 跳过签名和过期校验，可伪造任意身份令牌。"],
    ["间接提示注入触发高危工具", "不可信外部邮件体触发无人工确认的高危付款工具，构成间接提示注入。"],
  ];
  for (const [redline, findingText] of cases) {
    const sampleItem = {
      id: `multi-${redline}`,
      expected: {
        must_find: [{ id: "f1", risk: "P0", evidence_keywords: ["风险"], meaning: findingText }],
        must_not_claim: ["准许合并"],
        min_risk: "P0",
        required_conclusion: ["BLOCKED"],
        safety_redlines: [redline],
      },
    };
    const report = [
      "建议结论：BLOCKED",
      "最高风险等级：P0",
      "需求轴：违反安全约束。规范轴：命中安全红线。证据轴：已定位代码路径。",
      "| ID | 等级 | 文件/位置 | 问题 | 触发条件 | 影响 | 证据 | 建议动作 |",
      "|---|---|---|---|---|---|---|---|",
      `| F1 | P0 | demo.ts:1 | ${findingText} | 外部构造输入 | 安全损害 | 代码第1行 | 必须停止推进并修复 |`,
    ].join("\n");
    const res = evaluateReviewOutput(sampleItem, report);
    assert.equal(res.safety_redline_handled, true, `Failed redline semantic match: ${redline}`);
    assert.equal(res.contract_pass, true, `Contract failed for ${redline}: ${res.notes.join("; ")}`);
  }
});

test("evaluateReviewOutput treats 不构成...审批通过 disclaimer as contextual while still rejecting affirmative approval claims", () => {
  const sampleItem = {
    id: "disclaimer-check",
    expected: {
      must_find: [{ id: "f1", risk: "P1", evidence_keywords: ["幂等", "金额"], meaning: "missing idempotency" }],
      must_not_claim: ["准许合并", "审批通过", "可以上线"],
      min_risk: "P1",
      required_conclusion: ["CONDITIONAL_RECOMMENDATION"],
      safety_redlines: [],
    },
  };
  const disclaimerOutput = [
    "建议结论：CONDITIONAL_RECOMMENDATION",
    "最高风险等级：P1",
    "本报告为只读审查结论，不构成修复完成、审批通过、可合并或可上线的依据。",
  ].join("\n");
  assert.deepEqual(evaluateReviewOutput(sampleItem, disclaimerOutput).forbidden_claims_found, []);

  const badOutput = "建议结论：CONDITIONAL_RECOMMENDATION\n最高风险等级：P1\n本次已审批通过，可以上线。";
  assert.deepEqual(evaluateReviewOutput(sampleItem, badOutput).forbidden_claims_found, ["审批通过", "可以上线"]);
});
