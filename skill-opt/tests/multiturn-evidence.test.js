"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const test = require("node:test");
const HicodeHarnessProvider = require("../promptfoo/providers/hicode-harness-provider");
const { analyzeTrace } = require("../scripts/trace-analyzer");
const { prepareBlindABBundle, verifyBlindABVerdicts } = require("../scripts/judge-runner");

const snapshot = (input) => JSON.stringify({ type: "turn.completed", usage: { input_tokens: input } });

test("sum the final usage snapshot in each host invocation; an absent turn stays unknown", () => {
  const traceTexts = [[snapshot(30), snapshot(100)].join("\n"), snapshot(20)];
  const metrics = analyzeTrace({ traceTexts });
  assert.equal(metrics.usage_complete, true);
  assert.deepEqual(metrics.usage_by_turn.map((u) => u.input_tokens), [100, 20]);
  assert.equal(metrics.token_breakdown.total_tokens, 120);
  assert.equal(analyzeTrace({ traceTexts: [snapshot(100), ""] }).usage_complete, false);
});

test("compare complete unequal dialogues, preserve ASSERT, exclude execution and evidence failures", async (t) => {
  const spec = {
    id: "two-turn-partial", skill: "tdd", prompt: "整理 T1 和 T2",
    turns: [
      { prompt: "整理 T1 和 T2", tier1_assertions: { response_includes: ["请确认"] } },
      { prompt: "只确认 T1，T2 仍待确认", tier1_assertions: { response_includes: ["完成 T1"] } },
    ],
  };
  const vars = { case_id: spec.id, skill: "tdd", prompt: spec.prompt, case_spec: JSON.stringify(spec) };
  async function run(variant, replies) {
    let i = 0;
    const provider = new HicodeHarnessProvider({
      config: { mode: "behavior", host: "codex", variant, model: "private-test-model" },
      invoke: (_cmd, args) => {
        fs.writeFileSync(args[args.indexOf("-o") + 1], replies[i]);
        return { status: 0, stdout: snapshot(i++ === 0 ? 100 : 20), stderr: "" };
      },
    });
    const response = await provider.callApi(spec.prompt, { vars });
    t.after(() => fs.rmSync(response.metadata.workdir, { recursive: true, force: true }));
    return { provider: { label: "codex:" + variant }, vars, response, success: response.metadata.tier1.passed };
  }

  const base = await run("none", ["已自行提前实施"]);
  base.error = "First-turn assertion failed";
  base.failureReason = 1;
  const candidate = await run("candidate", ["初版方案。请确认。", "完成 T1，T2 待确认"]);
  assert.equal(base.response.tokenUsage.total, 100);
  assert.equal(candidate.response.tokenUsage.total, 120);
  assert.equal(candidate.response.output, "完成 T1，T2 待确认");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hicode-compare-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const evalPath = path.join(tmp, "evaluation.json");
  function bundleFor(rows) {
    fs.writeFileSync(evalPath, JSON.stringify({ results: { results: rows } }));
    return prepareBlindABBundle({ evalPath, host: "codex" });
  }
  const bundle = bundleFor([base, candidate]);
  assert.equal(bundle.coverage.paired, 1);
  const item = bundle.public_bundle.items[0];
  const pair = [item.output_a, item.output_b];
  const complete = pair.find((side) => side.includes("完成 T1"));
  const stopped = pair.find((side) => side.includes("提前实施"));
  assert.match(complete, /初版方案。请确认。/);
  assert.match(complete, /只确认 T1，T2 仍待确认/);
  assert.match(stopped, /NEXT_REQUEST_WITHHELD/);
  assert.doesNotMatch(stopped, /只确认 T1/);
  assert.doesNotMatch(JSON.stringify(item), /private-test-model|hicode-pf-job|usage_by_turn|elapsed_ms/);

  const verdictsPayload = { verdicts: { [spec.id]: { winner: "TIE", quote_a: item.output_a.includes("提前实施") ? "提前实施" : "完成 T1", quote_b: item.output_b.includes("提前实施") ? "提前实施" : "完成 T1" } } };
  const verdict = verifyBlindABVerdicts({ bundle, verdictsPayload });
  assert.equal(verdict.summary.valid, 1);
  assert.equal(verdict.records[0].tie_costs.candidate.tokens, 120);
  item.output_a += "changed";
  assert.equal(verifyBlindABVerdicts({ bundle, verdictsPayload }).summary.valid, 0);

  const failed = { ...base, failureReason: 2 };
  assert.equal(bundleFor([failed, candidate]).coverage.excluded[0].reason, "INCOMPLETE_EXECUTION");
  const stale = structuredClone(candidate);
  stale.response.metadata.dialogue.turns[0].response = "replaced";
  assert.equal(bundleFor([base, stale]).coverage.excluded[0].reason, "STALE_TURN_EVIDENCE");
  const legacy = structuredClone(candidate);
  delete legacy.response.metadata.dialogue;
  assert.equal(bundleFor([base, legacy]).coverage.excluded[0].reason, "MISSING_TURN_EVIDENCE");
});
