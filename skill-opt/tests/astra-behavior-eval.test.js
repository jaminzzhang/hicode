const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const { prepare, promptFor, executeJob, recordReview, reviewStatus } = require('../scripts/astra-behavior-eval');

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

test('suite v3 covers 29 cases including TDD pre-confirmation, partial and confirmed continuation', (t) => {
  const suite = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/astra-behavior-cases.json'), 'utf8'));
  assert.equal(suite.version, 3);
  assert.equal(suite.cases.length, 29);
  for (const id of ['tdd-behavior-confirmed', 'tdd-multiple-behaviors-partial', 'tdd-multiple-behaviors-confirmed', 'scope-chain-confirmed', 'tdd-review-fix-confirmed']) {
    const item = suite.cases.find((c) => c.id === id);
    assert.ok(item && Array.isArray(item.history) && item.history.length >= 2, `missing confirmed history case: ${id}`);
  }
  const { root, manifest } = prepare({ caseId: 'tdd-multiple-behaviors-partial', variants: ['candidate'] });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const prompt = fs.readFileSync(path.join(manifest.jobs[0].directory, 'prompt.txt'), 'utf8');
  assert.match(prompt, /先只确认方案 v1 的 T1/);
});
