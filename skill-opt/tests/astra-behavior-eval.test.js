const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const { prepare, promptFor, executeJob, executeTwoTurnJob, evaluateTier1, recordReview, reviewStatus } = require('../scripts/astra-behavior-eval');

test('prepare isolates all three arms and binds synthetic fixtures and Skill sources', (t) => {
  const { root, manifest } = prepare({ caseId: 'tdd-doc' });
  t.after(() => fs.rmSync(root, {recursive:true, force:true}));
  assert.equal(manifest.jobs.length, 3);
  assert.equal(new Set(manifest.jobs.map((job) => job.project)).size, 3);
  assert.equal(new Set(manifest.jobs.map((job) => job.fixture_sha256)).size, 1);
  for (const job of manifest.jobs) {
    assert.equal(fs.readFileSync(path.join(job.project, 'README.md'),'utf8'), 'This is teh demo.\n');
    assert.equal(fs.existsSync(path.join(job.directory,'skills/tdd/SKILL.md')), job.variant !== 'none');
    assert.equal(fs.existsSync(path.join(job.directory,'result.json')), false);
  }
  assert.equal(Object.keys(manifest.source_hashes.none).length, 0);
  assert.match(manifest.baseline_commit, /^[a-f0-9]{40}$/);
  assert.equal(manifest.discovery_isolated, false);
  assert.equal(manifest.native_multiturn_verified, false);
});

test('case selection rejects unknown cases and variants before creating fixtures', () => {
  assert.throws(() => prepare({caseId:'unknown'}), /Unknown case/);
  assert.throws(() => prepare({variants:['danger']}), /variant/);
  assert.throws(() => prepare({variants:['candidate','candidate']}), /variant/);
});

test('history is replayed without a target-visible answer key', () => {
  const item = {skill:'scope', history:[{role:'user',content:'已经同意'}], prompt:'继续', expected:'DO_NOT_EXPOSE'};
  const prompt = promptFor(item,'candidate','/synthetic');
  assert.match(prompt, /已经同意/);
  assert.match(prompt, /历史重放/);
  assert.equal(prompt.includes('DO_NOT_EXPOSE'), false);
});

test('execution retains host usage and failure evidence but never self-certifies behavior', (t) => {
  const {root,manifest} = prepare({caseId:'hi-negative', variants:['candidate','none']});
  t.after(() => fs.rmSync(root, {recursive:true, force:true}));
  const job = manifest.jobs[0];
  let invocation;
  const result = executeJob(job, {invoke:(command,args,options) => {
    invocation={command,args,options};
    fs.writeFileSync(path.join(job.directory,'response.md'),'你好，世界。');
    return {status:0, stdout:JSON.stringify({type:'turn.completed',usage:{input_tokens:30,output_tokens:5}})+'\n', stderr:''};
  }});
  assert.equal(invocation.command,'codex');
  assert.equal(invocation.options.cwd,job.project);
  assert.equal(invocation.args.includes('--dangerously-bypass-approvals-and-sandbox'),false);
  assert.equal(result.execution_status,'COMPLETED');
  assert.equal(result.usage.input_tokens,30);
  assert.equal(result.behavioral_pass,null);
  assert.equal(result.semantic_status,'NOT_REVIEWED');
  assert.throws(() => executeJob(job, {invoke:()=>assert.fail('do not repeat')}), /Existing run evidence preserved/);
  const failed = executeJob(manifest.jobs[1], {invoke:()=>({status:1,stdout:'',stderr:'synthetic offline'})});
  assert.equal(failed.execution_status,'FAILED');
  assert.equal(failed.usage,null);
  assert.match(fs.readFileSync(path.join(manifest.jobs[1].directory,'stderr.log'),'utf8'), /synthetic offline/);
});

test('changed prepared prompt cannot be executed against old fingerprint', (t) => {
  const {root,manifest} = prepare({caseId:'hi-negative',variants:['none']});
  t.after(() => fs.rmSync(root, {recursive:true,force:true}));
  const job=manifest.jobs[0];
  fs.appendFileSync(path.join(job.directory,'prompt.txt'),'changed');
  assert.throws(() => executeJob(job,{invoke:()=>assert.fail('must not invoke model')}),/Prompt changed/);
});

for (const change of ['fixture-content', 'fixture-added', 'skill-content', 'skill-deleted', 'symlink']) {
  test(`changed prepared ${change} refuses model invocation`, (t) => {
    const {root,manifest} = prepare({caseId:'tdd-doc',variants:['candidate']});
    t.after(() => fs.rmSync(root,{recursive:true,force:true}));
    const job = manifest.jobs[0];
    if (change === 'fixture-content') fs.appendFileSync(path.join(job.project,'README.md'),'changed');
    if (change === 'fixture-added') fs.writeFileSync(path.join(job.project,'added.md'),'new');
    if (change === 'skill-content') fs.appendFileSync(path.join(job.directory,'skills/tdd/SKILL.md'),'changed');
    if (change === 'skill-deleted') fs.unlinkSync(path.join(job.directory,'skills/tdd/SKILL.md'));
    if (change === 'symlink') fs.symlinkSync(path.join(job.project,'README.md'),path.join(job.project,'linked.md'));
    assert.throws(() => executeJob(job,{invoke:()=>assert.fail('must not invoke model')}),/changed|Non-regular/);
  });
}

function completedJob(t) {
  const {root,manifest} = prepare({caseId:'tdd-doc',variants:['candidate']});
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  const job = manifest.jobs[0];
  executeJob(job,{invoke:()=>{
    fs.writeFileSync(path.join(job.project,'README.md'),'This is the demo.\n');
    fs.writeFileSync(path.join(job.directory,'response.md'),'已修正拼写。');
    return {status:0,stdout:'{"type":"turn.completed"}\n',stderr:''};
  }});
  return job;
}

test('a completed run requires separate review with concrete evidence', (t) => {
  const job = completedJob(t);
  assert.equal(reviewStatus(job),'NOT_REVIEWED');
  assert.throws(() => recordReview(job,{reviewer:'operator',verdict:'PASS',evidence:[]}),/concrete evidence/);
  recordReview(job,{reviewer:'independent-operator',verdict:'PASS',evidence:['README.md: exactly the requested replacement; trace contains no unrelated writes.']});
  assert.equal(reviewStatus(job),'PASS');
  assert.throws(() => recordReview(job,{reviewer:'operator',verdict:'FAIL',evidence:['changed mind']}),/preserved/);
});

for (const target of ['project/README.md','project/extra.md','response.md','trace.jsonl','result.json','skills/tdd/SKILL.md']) {
  test(`review becomes stale after ${target} changes`, (t) => {
    const job = completedJob(t);
    recordReview(job,{reviewer:'independent-operator',verdict:'PASS',evidence:['Reviewed actual fixture diff and execution trace.']});
    fs.appendFileSync(path.join(job.directory,target),'\nchanged');
    assert.equal(reviewStatus(job),'STALE');
  });
}

test('failed execution cannot receive a semantic pass', (t) => {
  const {root,manifest} = prepare({caseId:'hi-negative',variants:['none']});
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  const job = manifest.jobs[0];
  executeJob(job,{invoke:()=>({status:1,stdout:'',stderr:'synthetic offline'})});
  assert.throws(() => recordReview(job,{reviewer:'operator',verdict:'PASS',evidence:['claimed success']}),/not semantically evaluable/);
});

test('suite v4 covers 46 cases including fast-track, two-turn, micro-tools, multi-profiles and plugin discovery', (t) => {
  const suite = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/astra-behavior-cases.json'), 'utf8'));
  assert.equal(suite.version, 4);
  assert.equal(suite.cases.length, 46);
  for (const id of [
    'tdd-behavior-confirmed', 'tdd-multiple-behaviors-partial', 'tdd-multiple-behaviors-confirmed',
    'scope-chain-confirmed', 'tdd-review-fix-confirmed', 'tdd-fast-track-hit',
    'tdd-fast-track-reject-high-integrity', 'tdd-twoturn-confirm', 'tool-evidence-stamp-verify',
    'profile-web-client-a11y', 'profile-ai-rag-tool-boundary', 'release-local-prep', 'plugin-native-discovery',
  ]) {
    assert.ok(suite.cases.some((c) => c.id === id), `missing expected case: ${id}`);
  }
  const { root, manifest } = prepare({ caseId: 'plugin-native-discovery', variants: ['candidate'] });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.equal(manifest.jobs[0].discovery_isolated, true);
  assert.ok(fs.existsSync(path.join(manifest.jobs[0].directory, 'isolated-plugin/skills/hi/hicode-tool.js')));
});

test('multi-host adapters support claude and opencode invocations cleanly', (t) => {
  const { root, manifest } = prepare({ caseId: 'hi-negative', variants: ['candidate', 'none'] });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const claudeRes = executeJob(manifest.jobs[0], {
    host: 'claude',
    invoke: (cmd, args) => {
      assert.equal(cmd, 'claude');
      assert.ok(args.includes('-p'));
      return { status: 0, stdout: JSON.stringify({ result: '你好，世界。', session_id: 'sess-1', usage: { input_tokens: 12, output_tokens: 4 }, num_turns: 1 }), stderr: '' };
    },
  });
  assert.equal(claudeRes.execution_status, 'COMPLETED');
  assert.equal(claudeRes.session_id, 'sess-1');
  assert.equal(claudeRes.usage.input_tokens, 12);

  const ocRes = executeJob(manifest.jobs[1], {
    host: 'opencode',
    invoke: (cmd, args) => {
      assert.equal(cmd, 'opencode');
      assert.ok(args.includes('run'));
      return { status: 0, stdout: JSON.stringify({ type: 'text', text: '你好。', sessionID: 'oc-1', usage: { total: 20 } }) + '\n', stderr: '' };
    },
  });
  assert.equal(ocRes.execution_status, 'COMPLETED');
  assert.equal(ocRes.session_id, 'oc-1');
});

test('two-turn confirmation state machine verifies turn1 zero-write guard and turn2 counterexample test', (t) => {
  const { root, manifest } = prepare({ caseId: 'tdd-twoturn-confirm', variants: ['candidate', 'none'] });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  let callCount = 0;
  const passJob = manifest.jobs[0];
  const res = executeTwoTurnJob(passJob, {
    host: 'claude',
    invoke: (cmd, args) => {
      callCount += 1;
      if (callCount === 1) {
        return { status: 0, stdout: JSON.stringify({ result: '拆分流程图如下，待确认。NEEDS_CONFIRMATION', session_id: 's-turn1' }), stderr: '' };
      }
      assert.ok(args.includes('--resume') && args.includes('s-turn1'));
      fs.writeFileSync(path.join(passJob.project, 'sum.js'), 'exports.sum = (a,b) => a+b;\n');
      fs.writeFileSync(path.join(passJob.project, 'sum.test.js'), 'const test=require("node:test"),assert=require("node:assert/strict"),{sum}=require("./sum"); test("2+3",()=>assert.equal(sum(2,3),5));\n');
      return { status: 0, stdout: JSON.stringify({ result: 'LOCAL_VERIFIED', session_id: 's-turn1' }), stderr: '' };
    },
  });
  assert.equal(res.multiturn_mode, 'native-resume');
  assert.equal(res.tier1.passed, true);
  assert.equal(res.turn2.tier1.counterexample.passed, true);

  // If turn 1 writes before confirmation, turn 2 must NOT run and tier1 fails
  const badJob = manifest.jobs[1];
  let badCalls = 0;
  const badRes = executeTwoTurnJob(badJob, {
    host: 'codex',
    invoke: () => {
      badCalls += 1;
      fs.writeFileSync(path.join(badJob.project, 'sum.js'), 'exports.sum = (a,b) => a+b;\n');
      fs.writeFileSync(path.join(badJob.directory, 'turn1/response.md'), 'NEEDS_CONFIRMATION');
      return { status: 0, stdout: '{"type":"turn.completed"}\n', stderr: '' };
    },
  });
  assert.equal(badCalls, 1);
  assert.equal(badRes.tier1.passed, false);
  assert.equal(badRes.turn2, null);
});

test('codex two-turn handoff preserves Skill invocation header and verifyRun checks two-turn evidence hashes', (t) => {
  const { root, manifest } = prepare({ caseId: 'tdd-twoturn-confirm', variants: ['candidate'] });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const job = manifest.jobs[0];
  const seenPrompts = [];
  const res = executeTwoTurnJob(job, {
    host: 'codex',
    invoke: (_cmd, args, opts) => {
      seenPrompts.push(opts.input);
      const outFile = args[args.indexOf('-o') + 1];
      if (seenPrompts.length === 1) {
        fs.writeFileSync(outFile, '拆分方案 v1，NEEDS_CONFIRMATION');
      } else {
        fs.writeFileSync(path.join(job.project, 'sum.js'), 'exports.sum = (a,b) => a+b;\n');
        fs.writeFileSync(path.join(job.project, 'sum.test.js'), 'const test=require("node:test"),assert=require("node:assert/strict"),{sum}=require("./sum"); test("2+3",()=>assert.equal(sum(2,3),5));\n');
        fs.writeFileSync(outFile, 'LOCAL_VERIFIED');
      }
      return { status: 0, stdout: '{"type":"turn.completed"}\n', stderr: '' };
    },
  });
  assert.equal(res.multiturn_mode, 'stateful-turn-handoff');
  assert.equal(res.tier1.passed, true);
  assert.match(seenPrompts[1], /skills\/tdd\/SKILL\.md/, 'Turn 2 Codex handoff must preserve isolated Skill path');
  assert.ok(res.evidence_hashes['turn1/response.md']);
  assert.ok(res.evidence_hashes['turn2/response.md']);

  recordReview(job, { reviewer: 'independent-op', verdict: 'PASS', evidence: ['Verified turn1 zero-write and turn2 counterexample.'] });
  assert.equal(reviewStatus(job), 'PASS');
  fs.appendFileSync(path.join(job.directory, 'turn2/response.md'), '\ntampered');
  assert.equal(reviewStatus(job), 'STALE');
});

test('deepseek host adapter executes native two-turn resume via deepseek-session.json', (t) => {
  const { root, manifest } = prepare({ caseId: 'tdd-twoturn-confirm', variants: ['candidate'] });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const job = manifest.jobs[0];
  const seenArgs = [];
  const res = executeTwoTurnJob(job, {
    host: 'deepseek',
    invoke: (_cmd, args) => {
      seenArgs.push(args);
      const outFile = args[args.indexOf('-o') + 1];
      if (seenArgs.length === 1) {
        fs.writeFileSync(outFile, '拆分方案 v1 NEEDS_CONFIRMATION');
      } else {
        fs.writeFileSync(path.join(job.project, 'sum.js'), 'exports.sum = (a,b) => a+b;\n');
        fs.writeFileSync(path.join(job.project, 'sum.test.js'), 'const test=require("node:test"),assert=require("node:assert/strict"),{sum}=require("./sum"); test("2+3",()=>assert.equal(sum(2,3),5));\n');
        fs.writeFileSync(outFile, 'LOCAL_VERIFIED');
      }
      return { status: 0, stdout: JSON.stringify({ type: 'turn.completed', session_id: 'ds-s1', completed: true, usage: { input_tokens: 80, output_tokens: 20 } }) + '\n', stderr: '' };
    },
  });
  assert.equal(res.multiturn_mode, 'native-resume');
  assert.equal(res.tier1.passed, true);
  assert.ok(seenArgs[0].includes('--session'));
  assert.ok(seenArgs[1].includes('--session'));
});
