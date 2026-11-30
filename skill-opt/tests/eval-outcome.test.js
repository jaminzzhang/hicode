"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { aggregatePromptfooOutput, aggregateBehaviorDir } = require("../scripts/eval-aggregate");
const { sha } = require("../scripts/eval-judge");
const { prepare, executeJob, recordReview } = require("../scripts/astra-behavior-eval");

test("Promptfoo assertion failures remain evaluable and missing executions reduce pair coverage", () => {
  const row = (variant, id, fields) => ({ provider: {label: "codex:" + variant}, vars: {skill: "scope", case_id: id}, ...fields });
  const rows = [
    row("candidate", "a", {success: true}),
    row("candidate", "b", {success: false, failureReason: 1, error: "assertion"}),
    row("none", "a", {success: true}),
    row("none", "b", {success: false, failureReason: 2, error: "provider failed"}),
  ];
  const summary = aggregatePromptfooOutput({results: {results: rows}});
  assert.equal(summary.arms["codex:candidate"].acceptance_rate, 0.5);
  assert.equal(summary.arms["codex:none"].execution_error_rate, 0.5);
  assert.equal(summary.net_gain_vs_none["codex:scope"].pair_coverage, 0.5);
  assert.equal(summary.net_gain_vs_none["codex:scope"].net_gain_pp, 0);
  const legacy = row("candidate", "old", {success: true, response: {metadata: {workdir: "/historical/fixture"}}});
  const replay = aggregatePromptfooOutput({results: [legacy]});
  assert.equal(replay.outcomes[0].semantic, "STALE");
  assert.equal(replay.arms["codex:candidate"].acceptance_rate, null);
  assert.equal(replay.net_gain_vs_none["codex:scope"].matched_cases, 0);
});

test("format failure does not create a miss or false positive; clean template needs independent review", () => {
  const item = {expected: {must_find: [], required_conclusion: ["NO_BLOCKING_FINDINGS"]}};
  const output = "建议结论：NO_BLOCKING_FINDINGS\n最高风险等级：NONE\n需求轴：符合需求\n规范轴：符合约束\n证据轴：人工检查夹具\n无发现";
  const vars = {case_id: "negative", skill: "review", high_integrity: true, is_negative: true, case_spec: JSON.stringify(item)};
  const review = {method: "human", reviewer: "independent", item_sha256: sha(JSON.stringify(item)), report_sha256: sha(output),
    matches: [], false_positive_ids: [], unsupported_claims: [], severity_errors: []};
  const row = {vars, success: true, response: {output}};
  const arm = (rows, reviews = []) => aggregatePromptfooOutput({results: rows}, {semanticReviews: reviews}).arms["codex:candidate"];
  const invalid = arm([{...row, success: false, response: {output: "格式错误"}}]);
  assert.equal(invalid.acceptance_rate, 0);
  assert.equal(invalid.semantic_unknown, 1);
  assert.equal(invalid.p0_p1_miss_rate, null);
  assert.equal(invalid.false_positive_rate, null);
  assert.equal(arm([row]).acceptance_rate, 0);
  assert.equal(arm([row], [review]).acceptance_rate, 1);
  assert.equal(arm([row], [review]).false_positive_rate, 0);
  assert.equal(arm([row], [review]).p0_p1_miss_rate, null);
  assert.equal(arm([row], [{...review, report_sha256: "stale"}]).acceptance_rate, 0);
});

test("BehaviorDir only accepts a current independent PASS bound to run evidence", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hicode-outcome-test-"));
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  const suitePath = path.join(dir, "suite.json");
  fs.writeFileSync(suitePath, JSON.stringify({version: 1,cases:[{id:"case", skill:"scope", prompt:"只读分析", files:{},
    tier1_assertions:{no_project_writes:true}}]}));
  const {root,manifest}=prepare({baseline:"HEAD",variants:["none"],suitePath,tempRoot:dir});
  const job=manifest.jobs[0];
  executeJob(job,{invoke:(_cmd,args)=>{
    fs.writeFileSync(args[args.indexOf("-o")+1],"done");
    return {status:0,stdout:JSON.stringify({type:"turn.completed",usage:{input_tokens:10,output_tokens:5}})};
  }});
  const outcome=()=>aggregateBehaviorDir(root).outcomes[0];
  assert.equal(outcome().tier1_passed,true);
  assert.equal(outcome().accepted,false);
  recordReview(job,{reviewer:"independent",verdict:"PASS",evidence:["fixture unchanged"]});
  assert.equal(outcome().accepted,true);
  fs.appendFileSync(path.join(job.directory,"response.md"),"changed");
  assert.equal(outcome().semantic,"STALE");
  assert.equal(outcome().accepted,null);
});
