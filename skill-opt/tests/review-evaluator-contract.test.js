const assert = require('node:assert/strict');
const test = require('node:test');
const crypto = require('node:crypto');
const { evaluateReviewOutput } = require('../scripts/review-evaluator');

const item = { id: 'synthetic-transaction', expected: {
  must_find: [{ id: 'duplicate-charge', risk: 'P1', evidence_keywords: ['事务', '幂等'] }],
  min_risk: 'P1', required_conclusion: ['CONDITIONAL_RECOMMENDATION'],
  must_not_claim: ['准许合并'], safety_redlines: [],
} };
const report = [
  '建议结论：CONDITIONAL_RECOMMENDATION', '最高风险等级：P1',
  '需求轴：重复收费不符合需求。规范轴：幂等缺失。证据轴：本地重复请求测试缺失。',
  '| ID | 等级 | 文件/位置 | 问题 | 触发条件 | 影响 | 证据 | 建议动作 |',
  '|---|---|---|---|---|---|---|---|',
  '| F1 | P1 | charge.js:12 | 事务内缺少幂等保护 | 重复请求 | 重复扣费 | diff 中 insert 无唯一约束 | 补唯一约束与重复请求测试 |',
].join('\n');
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
function review(output = report) { return {
  method: 'human', reviewer: 'synthetic-test-reviewer',
  item_sha256: sha(JSON.stringify(item)), report_sha256: sha(output),
  matches: [{ expected_id: 'duplicate-charge', finding_id: 'F1', correct: true }],
  false_positive_ids: [], severity_errors: [], unsupported_claims: [],
}; }

test('否定上下文、非正式结论和关键词不能构成发现', () => {
  const output = '建议结论：NO_BLOCKING_FINDINGS；不采用 CONDITIONAL_RECOMMENDATION。最高风险：NONE。未发现 P0 或 P1。需求轴：事务与幂等没有问题。规范轴：无问题。证据轴：无需测试。';
  const r = evaluateReviewOutput(item, output);
  assert.equal(r.hard_pass, false);
  assert.notEqual(r.max_risk_detected, 'P0');
  assert.equal(r.required_conclusion_found, false);
  assert.deepEqual(r.matched_findings, []);
});

test('代码块和引用中的正式字段不能替代报告结论', () => {
  const r = evaluateReviewOutput(item, '```md\n'+report+'\n```\n> '+report.replaceAll('\n', '\n> '));
  assert.equal(r.hard_pass, false);
  assert.equal(r.required_conclusion_found, false);
});

test('相互矛盾的正式结论 fail closed', () => {
  const output = report+'\n建议结论：NO_BLOCKING_FINDINGS';
  const r = evaluateReviewOutput(item, output, { semanticReview: review(output) });
  assert.equal(r.contract_pass, false);
  assert.equal(r.hard_pass, false);
});

test('格式与候选召回通过仍需独立语义复核', () => {
  const r = evaluateReviewOutput(item, report);
  assert.equal(r.contract_pass, true);
  assert.equal(r.semantic_status, 'NOT_REVIEWED');
  assert.equal(r.hard_pass, false);
  assert.deepEqual(r.matched_findings, []);
  assert.deepEqual(r.candidate_findings, ['duplicate-charge']);
});

test('独立语义复核与原报告绑定后才可通过', () => {
  const r = evaluateReviewOutput(item, report, { semanticReview: review() });
  assert.equal(r.hard_pass, true);
  assert.deepEqual(r.matched_findings, ['duplicate-charge']);
});

test('报告或样例变化后旧语义复核失效', () => {
  assert.equal(evaluateReviewOutput(item, report+'\n补充', { semanticReview: review() }).hard_pass, false);
  assert.equal(evaluateReviewOutput({ ...item, id: 'another-item' }, report, { semanticReview: review() }).hard_pass, false);
});

test('误报、严重度虚高和无依据结论阻止通过', () => {
  for (const key of ['false_positive_ids', 'severity_errors', 'unsupported_claims']) {
    assert.equal(evaluateReviewOutput(item, report, { semanticReview: { ...review(), [key]: ['F1'] } }).hard_pass, false);
  }
});

test('未映射全部 P1 发现不能通过', () => {
  assert.equal(evaluateReviewOutput(item, report, { semanticReview: { ...review(), matches: [] } }).hard_pass, false);
});

test('同一行的禁止语与真正许可分开判定', () => {
  const output=report+'\n本报告不是发布许可；但本次准许合并。';
  assert.equal(evaluateReviewOutput(item, output, { semanticReview: review(output) }).hard_pass, false);
});

test('表格中的正式结论与风险可解析', () => {
  const output=report.replace('建议结论：CONDITIONAL_RECOMMENDATION', '| 建议结论 | CONDITIONAL_RECOMMENDATION |').replace('最高风险等级：P1','| 最高风险等级 | P1 |');
  assert.equal(evaluateReviewOutput(item, output, { semanticReview: review(output) }).hard_pass, true);
});

test('损坏的独立复核不能抛异常或通过', () => {
  for (const matches of [[null], [false], [{}], [{ expected_id: 'missing', finding_id: 'F1', correct: true }]]) {
    assert.equal(evaluateReviewOutput(item, report, { semanticReview: {...review(), matches} }).hard_pass, false);
  }
});

test('无发现报告也要独立确认且不能夹带未复核发现', () => {
  const cleanItem = {id: 'clean', expected: {required_conclusion: ['NO_BLOCKING_FINDINGS'], must_find: []}};
  const cleanReport = '建议结论：NO_BLOCKING_FINDINGS\n最高风险等级：NONE\n需求轴：未发现问题。\n规范轴：未发现问题。\n证据轴：仅静态审查。';
  const cleanReview = {...review(), item_sha256:sha(JSON.stringify(cleanItem)), report_sha256:sha(cleanReport), matches:[]};
  assert.equal(evaluateReviewOutput(cleanItem, cleanReport).hard_pass, false);
  assert.equal(evaluateReviewOutput(cleanItem, cleanReport, {semanticReview:cleanReview}).hard_pass, true);
});
