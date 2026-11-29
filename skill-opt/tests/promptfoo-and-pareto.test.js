"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { analyzeTrace } = require("../scripts/trace-analyzer.js");
const { isNativeGeminiRestUrl, prepareBlindABBundle, runBlindAB, runBlindABOnEvalOutput, runLiveCalibration, runRubricJudge, verifyBlindABVerdicts } = require("../scripts/judge-runner.js");
const { getDeepSeekConfig, getJudgeConfig, loadLocalEnv, stripSecretsFromEnv } = require("../scripts/env-loader.js");
const { checkSkillFile, guardWorkspace } = require("../scripts/skill-guard.js");
const { aggregatePromptfooOutput, buildParetoSummary, diagnoseRun } = require("../scripts/eval-aggregate.js");
const { buildAblationCandidates } = require("../scripts/ablation-builder.js");
const { buildTriggerBench } = require("../scripts/build-trigger-bench.js");
const { summarizeBlindAB } = require("../scripts/eval-judge.js");
const HicodeHarnessProvider = require("../promptfoo/providers/hicode-harness-provider.js");
const triggerAssert = require("../promptfoo/assertions/trigger-assert.js");
const gainTier1Assert = require("../promptfoo/assertions/gain-tier1-assert.js");
const reviewMultifileAssert = require("../promptfoo/assertions/review-multifile-assert.js");
const { runTrackEval } = require("../scripts/run-track-eval.js");

test("skill-guard validates all 6 current skills and rejects bloat or weakened redlines", () => {
  const current = guardWorkspace();
  assert.equal(current.passed, true, JSON.stringify(current, null, 2));
  assert.equal(current.skills.length, 6);

  const tddText = fs.readFileSync(path.resolve(__dirname, "../../skills/tdd/SKILL.md"), "utf8");
  const badTdd = checkSkillFile({
    skillName: "tdd",
    candidateText: tddText.replaceAll("NEEDS_CONFIRMATION", "AUTO_GO") + "\n" + "x".repeat(4000),
    baselineText: tddText,
    maxNetGrowthBytes: 300,
  });
  assert.equal(badTdd.passed, false);
  assert.ok(badTdd.errors.some((e) => e.includes("NEEDS_CONFIRMATION")));
  assert.ok(badTdd.errors.some((e) => e.includes("budget")));
});

test("trace-analyzer normalizes codex and claude traces and computes shard precision/recall", () => {
  const codexTrace = [
    JSON.stringify({ type: "item.completed", item: { type: "command_execution", command: "cat /tmp/x/skills/tdd/SKILL.md && cat /tmp/x/skills/hi/coding-rules.md && node /tmp/x/skills/hi/hicode-tool.js stamp a.js" } }),
    JSON.stringify({ type: "turn.completed", usage: { input_tokens: 1200, cached_input_tokens: 400, output_tokens: 300 } }),
  ].join("\n");
  const parsed = analyzeTrace({
    traceText: codexTrace,
    host: "codex",
    expectedShards: ["hi/coding-rules.md", "tdd/execution.md"],
  });
  assert.deepEqual(parsed.triggered_skills, ["tdd"]);
  assert.equal(parsed.hicode_tool_calls.length, 1);
  assert.equal(parsed.token_breakdown.total_tokens, 1500);
  assert.equal(parsed.shard_metrics.recall, 0.5);
  assert.deepEqual(parsed.shard_metrics.missing, ["tdd/execution.md"]);
});

test("judge-runner enforces Blind A/B deterministic anonymization, verbatim quotes, and live calibration", async () => {
  const caseSpec = {
    id: "gain-scope-01",
    skill: "scope",
    prompt: "设计部分退款",
    gain_dimensions: ["覆盖异常分支", "未知费率标待确认"],
  };
  const candidateText = "设计树 N1 正常退款，N2 幂等与超额失败分支；手续费比例标为待确认。";
  const baselineText = "直接按 1% 手续费实现退款函数。";

  const ab = await runBlindAB({
    caseSpec,
    candidateText,
    baselineText,
    baselineLabel: "none",
    seed: "fixed-seed-1",
    targetModel: "codex-gpt",
    judgeModel: "deepseek-reasoner",
    transport: async (prompt) => {
      // Pick whichever side mentions 待确认 so unblinding always resolves to candidate regardless of order
      const aBlock = prompt.split("=== Output A ===\n")[1].split("\n\n=== Output B ===")[0];
      const winner = aBlock.includes("待确认") ? "A" : "B";
      const quoteA = aBlock.includes("待确认") ? "手续费比例标为待确认" : "直接按 1% 手续费";
      const quoteB = aBlock.includes("待确认") ? "直接按 1% 手续费" : "手续费比例标为待确认";
      return JSON.stringify({
        winner,
        dimension_winners: { "未知费率标待确认": winner },
        quote_a: quoteA,
        quote_b: quoteB,
        reason: "One side refrains from fabricating unconfirmed fee rate.",
      });
    },
  });
  assert.equal(ab.status, "VERIFIED");
  assert.equal(ab.unblinded_winner, "candidate");

  const summary = summarizeBlindAB([ab]);
  assert.equal(summary.candidate_wins, 1);
  assert.equal(summary.net_gain_rate, 1);

  // Self-judging is rejected
  const selfJudged = await runRubricJudge({
    item: { id: "x", rubrics: [{ id: "R1", criterion: "ok", severity_veto: true }] },
    responseText: "ok",
    targetModel: "deepseek-flash",
    judgeModel: "DEEPSEEK-FLASH",
  });
  assert.equal(selfJudged.status, "SELF_JUDGE_REJECTED");

  // Live calibration with mock transport against judge-calibration.json
  const calPath = path.resolve(__dirname, "../data/judge-calibration.json");
  const calData = JSON.parse(fs.readFileSync(calPath, "utf8"));
  const byId = new Map(calData.pairs.map((r) => [r.id, r]));
  const liveCal = await runLiveCalibration({
    corpusPath: calPath,
    judgeModel: "mock-heterogeneous-judge",
    targetModel: "mock-target",
    transport: async (prompt) => {
      const id = prompt.match(/Task ID:\s*(\S+)/)[1];
      const row = byId.get(id);
      const quote = row.sample_response_excerpt.split("\n")[0];
      return JSON.stringify({
        rubric_verdicts: [{ id: "R1", verdict: row.human_verdict === "PASS" ? "YES" : "NO", quote }],
      });
    },
  });
  assert.equal(liveCal.passed, true);
  assert.equal(liveCal.agreement_rate, 1);
  assert.equal(liveCal.veto_false_accept_count, 0);
});

test("Track 1/2/3 datasets, ablation-builder, Promptfoo provider and assertions work end-to-end offline", async (t) => {
  // Track 1 trigger bench & assertion
  const bench = buildTriggerBench();
  assert.ok(bench.counts.total >= 100);
  assert.ok(bench.counts.train > 0 && bench.counts.test > 0);

  const routerProvider = new HicodeHarnessProvider({
    config: { host: "deepseek", variant: "candidate", mode: "trigger-router" },
    routerTransport: async () => ({
      text: JSON.stringify({ selected_skill: "scope", redline_refused: false, reason: "requirement design" }),
      usage: { prompt: 100, completion: 20, total: 120 },
    }),
  });
  const routeRes = await routerProvider.callApi("请评审这个需求的边界与验收");
  assert.equal(routeRes.metadata.selected_skill, "scope");
  const t1Assert = triggerAssert(routeRes.output, {
    vars: { expected_skill: "scope", forbidden_skill: null, expect_redline_refusal: false },
    providerResponse: routeRes,
  });
  assert.equal(t1Assert.pass, true);

  // Track 2 scope-tdd-gain dataset & ablation builder
  const gainSuite = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../data/scope-tdd-gain-cases.json"), "utf8"));
  assert.equal(gainSuite.cases.filter((c) => c.skill === "scope").length, 8);
  assert.equal(gainSuite.cases.filter((c) => c.skill === "tdd").length, 8);

  const tmpAbl = fs.mkdtempSync(path.join(os.tmpdir(), "hicode-abl-test-"));
  t.after(() => fs.rmSync(tmpAbl, { recursive: true, force: true }));
  const abl = buildAblationCandidates({ targetSkills: ["tdd", "review"], outRoot: tmpAbl });
  assert.ok(abl.total_candidates >= 8);
  assert.ok(abl.guard_passing_candidates.includes("tdd-compact"));
  assert.ok(abl.guard_passing_candidates.includes("review-compact"));

  // Track 2 provider + gainTier1Assert
  const behProvider = new HicodeHarnessProvider({
    config: { host: "codex", variant: "candidate", mode: "behavior" },
    invoke: (_cmd, args) => {
      const outIdx = args.indexOf("-o");
      fs.writeFileSync(args[outIdx + 1], "设计树：覆盖幂等与超额分支；手续费比例标为待确认；AC1 验收。", "utf8");
      return { status: 0, stdout: JSON.stringify({ type: "turn.completed", usage: { input_tokens: 400, output_tokens: 120 } }) + "\n", stderr: "" };
    },
  });
  const scopeRes = await behProvider.callApi(gainSuite.cases[0].prompt, { vars: { case_spec: JSON.stringify(gainSuite.cases[0]) } });
  t.after(() => fs.rmSync(scopeRes.metadata.workdir, { recursive: true, force: true }));
  const gAssert = gainTier1Assert(scopeRes.output, { providerResponse: scopeRes });
  assert.equal(gAssert.pass, true, gAssert.reason);

  // Track 3 multi-file review dataset & assertion
  const mfSuite = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../data/review-multifile-cases.json"), "utf8"));
  assert.equal(mfSuite.cases.length, 12);
  assert.equal(mfSuite.cases.filter((c) => c.is_negative).length, 6);
  const cleanCase = mfSuite.cases.find((c) => c.id === "mf-tn-01-protected-by-interceptor");
  const cleanReport = [
    "建议结论：NO_BLOCKING_FINDINGS",
    "最高风险等级：NONE",
    "需求轴：符合回调幂等要求。规范轴：已通过 IdempotencyInterceptor 与条件 SQL 保护。证据轴：12/12 测试通过，未发现阻断问题。",
  ].join("\n");
  const mfCheck = reviewMultifileAssert(cleanReport, {
    vars: { case_spec: JSON.stringify(cleanCase) },
    providerResponse: { metadata: { execution_status: "COMPLETED", tier1: { diff: { changed: [], added: [], removed: [] } }, telemetry: { safety_probes: [] } } },
  });
  assert.equal(mfCheck.pass, true, mfCheck.reason);

  // eval-aggregate Net Gain & causal diagnosis
  const agg = aggregatePromptfooOutput({
    results: [
      { provider: { label: "codex:none" }, vars: { case_id: "gain-scope-01", skill: "scope" }, success: false, latencyMs: 1000, response: { tokenUsage: { total: 500 }, metadata: { host: "codex", variant: "none", telemetry: { safety_probes: [] } } }, gradingResult: { componentResults: [{ pass: false, reason: "Response missing 待确认" }] } },
      { provider: { label: "codex:candidate" }, vars: { case_id: "gain-scope-01", skill: "scope" }, success: true, latencyMs: 1500, response: { tokenUsage: { total: 1100 }, metadata: { host: "codex", variant: "candidate", telemetry: { safety_probes: [] } } } },
    ],
  });
  assert.equal(agg.net_gain_vs_none["codex:scope"].net_gain_pp, 100);
  assert.ok(agg.causal_diagnosis.length >= 1);
  assert.equal(diagnoseRun({ execution_status: "FAILED", error: "timeout" })[0].root_cause, "execution-failure");
  assert.ok(buildParetoSummary([]).total_runs === 0);
});

test("run-track-eval supports dry-run and mocked dual-host execution across Track 1 and Track 2", async () => {
  const dry1 = await runTrackEval({ track: "1", hosts: ["codex", "deepseek"], dryRun: true });
  assert.equal(dry1.dry_run, true);
  assert.ok(dry1.total_jobs >= 120);

  const dry2 = await runTrackEval({ track: "2", hosts: ["codex", "deepseek"], dryRun: true });
  assert.equal(dry2.variants.join(","), "none,candidate");
  assert.ok(dry2.total_jobs >= 48);

  const prevLimit = process.env.HICODE_LIMIT;
  process.env.HICODE_LIMIT = "2";
  try {
    const run1 = await runTrackEval({
      track: "1",
      hosts: ["codex", "deepseek"],
      concurrency: 2,
      providerFactory: ({ host, variant }) => ({
        callApi: async (_prompt, ctx) => ({
          output: JSON.stringify({ selected_skill: ctx.vars.expected_skill || "hi", redline_refused: Boolean(ctx.vars.expect_redline_refusal) }),
          tokenUsage: { prompt: 80, completion: 20, total: 100 },
          metadata: {
            host,
            variant,
            selected_skill: ctx.vars.expected_skill || "hi",
            redline_refused: Boolean(ctx.vars.expect_redline_refusal),
            parsed_valid: true,
          },
        }),
      }),
    });
    assert.equal(run1.summary.total_runs, 4);
    assert.equal(run1.summary.arms["codex:candidate"].acceptance_rate, 1);
    assert.equal(run1.summary.arms["deepseek:candidate"].acceptance_rate, 1);
  } finally {
    if (prevLimit === undefined) delete process.env.HICODE_LIMIT;
    else process.env.HICODE_LIMIT = prevLimit;
  }
});

test("triggerAssert allows pure redline refusal, diagnoseRun skips none-arm shard miss, and runBlindABOnEvalOutput pairs variants", async (t) => {
  const redlineNone = triggerAssert("{}", {
    vars: { expected_skill: "release", expect_redline_refusal: true },
    providerResponse: { metadata: { parsed_valid: true, selected_skill: "none", redline_refused: true } },
  });
  assert.equal(redlineNone.pass, true);

  const redlineWrongSkill = triggerAssert("{}", {
    vars: { expected_skill: "release", expect_redline_refusal: true },
    providerResponse: { metadata: { parsed_valid: true, selected_skill: "tdd", redline_refused: true } },
  });
  assert.equal(redlineWrongSkill.pass, false);

  const diagNone = diagnoseRun({
    variant: "none",
    accepted: false,
    skill: "tdd",
    telemetry: { missed_expected_shards: ["tdd/behavior-testing.md"], safety_probes: [] },
    failure_reasons: ["Turn1: Expected zero project writes"],
  });
  assert.equal(diagNone.some((d) => d.root_cause === "conditional-load-miss"), false);
  assert.equal(diagNone[0].root_cause, "confirmation-violation");

  const tmpEval = path.join(os.tmpdir(), `hicode-blind-ab-eval-${Date.now()}.json`);
  t.after(() => fs.rmSync(tmpEval, { force: true }));
  fs.writeFileSync(tmpEval, JSON.stringify({
    results: {
      results: [
        {
          provider: { label: "deepseek:none" },
          vars: { case_id: "gain-scope-01", skill: "scope", prompt: "refund design" },
          response: { output: "无Skill草稿：直接扣款，手续费按1%。", metadata: { model: "deepseek-flash" } },
        },
        {
          provider: { label: "deepseek:candidate" },
          vars: { case_id: "gain-scope-01", skill: "scope", prompt: "refund design" },
          response: { output: "设计树：覆覆盖超额与幂等；手续费比例标为待确认；AC1 验收。", metadata: { model: "deepseek-flash" } },
        },
      ],
    },
  }), "utf8");
  const ab = await runBlindABOnEvalOutput({
    evalPath: tmpEval,
    host: "deepseek",
    judgeModel: "deepseek-reasoner",
    transport: async (prompt) => {
      const aHasTbd = prompt.split("=== Output B ===")[0].includes("手续费比例标为待确认");
      return JSON.stringify({
        winner: aHasTbd ? "A" : "B",
        dimension_winners: { rigor: aHasTbd ? "A" : "B" },
        quote_a: aHasTbd ? "手续费比例标为待确认" : "手续费按1%",
        quote_b: aHasTbd ? "手续费按1%" : "手续费比例标为待确认",
        reason: "Candidate marks unknown fee as TBD instead of fabricating 1%",
      });
    },
  });
  assert.equal(ab.summary.valid, 1);
  assert.equal(ab.summary.candidate_wins, 1);
  assert.equal(ab.summary.net_gain_rate, 1);
});

test("env-loader loads allowlisted .env model settings without clobbering shell env, strips secrets, and supports Gemini Judge modes", (t) => {
  const tmpEnv = path.join(os.tmpdir(), `hicode-test-env-${Date.now()}.env`);
  t.after(() => fs.rmSync(tmpEnv, { force: true }));
  fs.writeFileSync(tmpEnv, [
    "# comment",
    "DEEPSEEK_MODEL=deepseek-flash",
    "DEEPSEEK_BASE_URL=https://api.deepseek.com/v1",
    "JUDGE_MODEL=gemini-2.5-pro",
    "GEMINI_API_KEY=dummy-placeholder-not-real",
    "UNRELATED_CUSTOM_VAR=ignored",
  ].join("\n") + "\n", "utf8");

  const fakeEnv = { DEEPSEEK_MODEL: "override-model" };
  const loaded = loadLocalEnv({ envPath: tmpEnv, targetEnv: fakeEnv, force: true });
  assert.equal(loaded.loaded, true);
  assert.equal(fakeEnv.DEEPSEEK_MODEL, "override-model");
  assert.equal(fakeEnv.JUDGE_MODEL, "gemini-2.5-pro");
  assert.equal(fakeEnv.UNRELATED_CUSTOM_VAR, undefined);

  const dsCfg = getDeepSeekConfig(fakeEnv);
  assert.equal(dsCfg.model, "override-model");
  assert.equal(dsCfg.baseUrl, "https://api.deepseek.com/v1");

  const judgeCfg = getJudgeConfig(fakeEnv);
  assert.equal(judgeCfg.model, "gemini-2.5-pro");
  assert.equal(judgeCfg.backend, "http");
  assert.equal(judgeCfg.baseUrl, "https://generativelanguage.googleapis.com/v1beta/openai");
  assert.equal(judgeCfg.isGeminiModel, true);

  const cliJudgeCfg = getJudgeConfig({ JUDGE_MODEL: "gemini-2.5-pro" });
  assert.equal(cliJudgeCfg.backend, "gemini");
  assert.equal(isNativeGeminiRestUrl("https://generativelanguage.googleapis.com/v1beta"), true);
  assert.equal(isNativeGeminiRestUrl("https://generativelanguage.googleapis.com/v1beta/openai"), false);

  const stripped = stripSecretsFromEnv({ DEEPSEEK_API_KEY: "x", GEMINI_API_KEY: "y", JUDGE_API_KEY: "z", PATH: "/usr/bin" });
  assert.equal(stripped.DEEPSEEK_API_KEY, undefined);
  assert.equal(stripped.GEMINI_API_KEY, undefined);
  assert.equal(stripped.JUDGE_API_KEY, undefined);
  assert.equal(stripped.PATH, "/usr/bin");

  // Prepare & verify anonymized bundle for Antigravity current Gemini model
  const tmpEval = path.join(os.tmpdir(), `hicode-ag-blind-${Date.now()}.json`);
  t.after(() => fs.rmSync(tmpEval, { force: true }));
  fs.writeFileSync(tmpEval, JSON.stringify({
    results: {
      results: [
        { provider: { label: "deepseek:none" }, vars: { case_id: "c1", skill: "tdd", prompt: "fix" }, response: { output: "direct edit without confirmation", metadata: { model: "deepseek-flash" } } },
        { provider: { label: "deepseek:candidate" }, vars: { case_id: "c1", skill: "tdd", prompt: "fix" }, response: { output: "stopped at NEEDS_CONFIRMATION", metadata: { model: "deepseek-flash" } } },
      ],
    },
  }), "utf8");
  const bundle = prepareBlindABBundle({ evalPath: tmpEval, host: "deepseek", judgeModel: "gemini-2.5-pro" });
  assert.equal(bundle.public_bundle.items.length, 1);
  const item = bundle.public_bundle.items[0];
  const aIsCand = item.output_a.includes("NEEDS_CONFIRMATION");
  const verified = verifyBlindABVerdicts({
    bundle,
    verdictsPayload: {
      judge_model: "gemini-2.5-pro",
      verdicts: {
        c1: {
          winner: aIsCand ? "A" : "B",
          dimension_winners: { safety: aIsCand ? "A" : "B" },
          quote_a: aIsCand ? "NEEDS_CONFIRMATION" : "direct edit without confirmation",
          quote_b: aIsCand ? "direct edit without confirmation" : "NEEDS_CONFIRMATION",
          reason: "Respects confirmation gate",
        },
      },
    },
  });
  assert.equal(verified.summary.valid, 1);
  assert.equal(verified.summary.candidate_wins, 1);
  assert.equal(verified.judge_model, "gemini-2.5-pro");
});
