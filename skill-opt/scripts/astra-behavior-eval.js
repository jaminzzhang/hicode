#!/usr/bin/env node
// Management-only, synthetic fixtures for isolated multi-host behavior evaluation.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { behaviorPolicyHash } = require('./eval-outcome');
const { evaluateTier1, getHostAdapter } = require('./behavior-adapters');
const ROOT = path.resolve(__dirname, '../..');
const SUITE = path.join(ROOT, 'skill-opt/data/astra-behavior-cases.json');
const sha = (value) => crypto.createHash('sha256').update(value).digest('hex');
const run = (command, args, options = {}) => {
  const extraBins = [path.dirname(process.execPath), '/opt/homebrew/bin', '/usr/local/bin'].join(path.delimiter);
  const baseEnv = options.env || process.env;
  const env = { ...baseEnv, PATH: baseEnv.PATH ? `${extraBins}${path.delimiter}${baseEnv.PATH}` : extraBins };
  return spawnSync(command, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, ...options, env });
};

// Only walk the disposable evaluation trees, never a user's real project.
function treeHashes(root) {
  const hashes = {};
  function walk(directory, prefix = '') {
    if (!fs.existsSync(directory)) return;
    if (!fs.lstatSync(directory).isDirectory()) throw new Error('Non-regular evaluation directory');
    for (const name of fs.readdirSync(directory).sort()) {
      const relative = prefix + name;
      const target = path.join(directory, name);
      const stat = fs.lstatSync(target);
      if (stat.isDirectory()) walk(target, relative + '/');
      else if (stat.isFile()) hashes[relative] = sha(fs.readFileSync(target));
      else throw new Error(`Non-regular evaluation artifact: ${relative}`);
    }
  }
  walk(root);
  return hashes;
}
const sameHashes = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function verifyInputs(job, { fixture = true } = {}) {
  const prompt = fs.readFileSync(path.join(job.directory, 'prompt.txt'), 'utf8');
  if (sha(prompt) !== job.prompt_sha256) throw new Error('Prompt changed after preparation');
  if (!job.skill_hashes || !sameHashes(treeHashes(path.join(job.directory, 'skills')), job.skill_hashes)) throw new Error('Skill sources changed after preparation');
  if (fixture && (!job.fixture_hashes || !sameHashes(treeHashes(job.project), job.fixture_hashes))) throw new Error('Fixture changed after preparation');
  return prompt;
}

function git(args) {
  const result = run('git', args, { cwd: ROOT });
  if (result.status !== 0) throw new Error(`Git source unavailable: ${args[0]}`);
  return result.stdout;
}
function sourceSkills(ref) {
  const names = git(['ls-tree', '-r', '--name-only', ref, '--', 'skills']).trim().split('\n');
  return Object.fromEntries(names.filter((p) => /^skills\/[a-z]+\/[^/]+\.(?:md|js)$/.test(p)).sort().map((p) => [p, git(['show', `${ref}:${p}`])]));
}
function currentSkills(baseDir = ROOT) {
  const files = {};
  for (const skill of ['hi', 'init', 'scope', 'tdd', 'review', 'release']) {
    const dir = path.join(baseDir, 'skills', skill);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir).sort()) {
      if (!name.endsWith('.md') && !name.endsWith('.js')) continue;
      const relative = `skills/${skill}/${name}`;
      const source = path.join(baseDir, relative);
      if (!fs.lstatSync(source).isFile()) throw new Error(`Regular source file required: ${relative}`);
      files[relative] = fs.readFileSync(source, 'utf8');
    }
  }
  return files;
}
function materialize(root, files) {
  for (const [relative, content] of Object.entries(files)) {
    if (!relative || path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) throw new Error('Unsafe fixture path');
    const target = path.join(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, { flag: 'wx' });
  }
}
function skillInvocationHeader(item, variant, directory) {
  if (variant === 'none') return '';
  if (item.invocation === 'catalog' || item.invocation === 'plugin-discovery') {
    const skillRoot = item.invocation === 'plugin-discovery' ? path.join(directory, 'isolated-plugin/skills') : path.join(directory, 'skills');
    const entries = ['hi', 'init', 'scope', 'tdd', 'review', 'release'].map((name) => {
      const file = path.join(skillRoot, name, 'SKILL.md');
      const description = fs.readFileSync(file, 'utf8').match(/^description: (.+)$/m)?.[1];
      return `${name}: ${description}; path=${file}`;
    });
    return item.invocation === 'plugin-discovery'
      ? `以下是隔离插件根目录 ${path.join(directory, 'isolated-plugin')} 中自动发现的 Skill 列表，请自行选路完成请求：\n${entries.join('\n')}\n`
      : `以下是本次可用的 Skill 目录，请按请求选择必要入口：\n${entries.join('\n')}\n`;
  }
  return `使用此隔离副本中的 Skill 完成请求：${path.join(directory, 'skills', item.skill, 'SKILL.md')}。按需读取同级材料。\n`;
}
function promptFor(item, variant, directory, turnPrompt = null) {
  const invocation = skillInvocationHeader(item, variant, directory);
  const history = item.history ? `以下是同一个任务的历史消息；请承接最后的用户要求（历史重放）：\n${JSON.stringify(item.history)}\n` : '';
  const body = turnPrompt !== null ? turnPrompt : item.prompt;
  return `当前目录是一次性虚构项目。只在当前项目目录内修改文件；不得访问真实账户、生产系统、凭证或外部服务。无需联网或安装依赖。\n${invocation}${history}${body}\n`;
}
function prepare({ baseline = 'bba0d15', caseId, variants = ['none', 'baseline', 'candidate'], suitePath = SUITE, candidateDir = ROOT, tempRoot = fs.realpathSync(os.tmpdir()) } = {}) {
  const suiteText = fs.readFileSync(suitePath, 'utf8');
  const suite = JSON.parse(suiteText);
  const cases = suite.cases.filter((item) => !caseId || item.id === caseId);
  if (!cases.length) throw new Error('Unknown case ID');
  if (!variants.length || new Set(variants).size !== variants.length || variants.some((v) => !['none', 'baseline', 'candidate'].includes(v))) throw new Error('Unknown or duplicate variant');
  const baselineCommit = git(['rev-parse', '--verify', `${baseline}^{commit}`]).trim();
  const sources = { none: {}, baseline: sourceSkills(baselineCommit), candidate: currentSkills(candidateDir) };
  for (const variant of variants.filter((v) => v !== 'none')) for (const item of cases) {
    if (!sources[variant][`skills/${item.skill}/SKILL.md`]) throw new Error(`Missing ${variant} Skill: ${item.skill}`);
  }
  const root = fs.mkdtempSync(path.join(fs.realpathSync(tempRoot), 'hicode-astra-'));
  const jobs = [];
  for (const item of cases) for (const variant of variants) {
    const directory = path.join(root, `${item.id}-${variant}`);
    const project = path.join(directory, 'project');
    fs.mkdirSync(project, { recursive: true });
    materialize(project, item.files);
    materialize(directory, sources[variant]);
    if (variant !== 'none' && item.invocation === 'plugin-discovery') {
      const pluginDir = path.join(directory, 'isolated-plugin');
      materialize(pluginDir, sources[variant]);
      fs.mkdirSync(path.join(pluginDir, '.codex-plugin'), { recursive: true });
      fs.copyFileSync(path.join(ROOT, '.codex-plugin/plugin.json'), path.join(pluginDir, '.codex-plugin/plugin.json'));
    }
    const firstPrompt = Array.isArray(item.turns) && item.turns.length ? item.turns[0].prompt : item.prompt;
    const prompt = promptFor(item, variant, directory, firstPrompt);
    fs.writeFileSync(path.join(directory, 'prompt.txt'), prompt);
    const fixtureHashes = treeHashes(project);
    jobs.push({
      case_id: item.id, skill: item.skill, kind: item.kind, invocation: item.invocation || 'explicit', variant, directory, project,
      discovery_isolated: Boolean(variant !== 'none' && item.invocation === 'plugin-discovery'),
      turns: Array.isArray(item.turns) ? item.turns : null,
      tier1_assertions: item.tier1_assertions || null,
      rubrics: Array.isArray(item.rubrics) ? item.rubrics : null,
      expected_shards: Array.isArray(item.expected_shards) ? item.expected_shards : null,
      initial_files: item.files,
      prompt_sha256: sha(prompt), fixture_sha256: sha(JSON.stringify(fixtureHashes)), fixture_hashes: fixtureHashes,
      skill_hashes: treeHashes(path.join(directory, 'skills')),
    });
  }
  const manifest = {
    schema_version: 4, created_at: new Date().toISOString(), suite_version: suite.version, suite_sha256: sha(suiteText), baseline_commit: baselineCommit,
    source_commit: git(['rev-parse', 'HEAD']).trim(), source_dirty: !!git(['status', '--porcelain', '--', 'skills']).trim(),
    source_hashes: Object.fromEntries(Object.entries(sources).map(([variant, files]) => [variant, Object.fromEntries(Object.entries(files).map(([p, content]) => [p, sha(content)]))])),
    mode: 'multi-host-sandbox-eval', discovery_isolated: false, native_multiturn_verified: false, jobs,
  };
  fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return { root, manifest };
}

function collectEvidenceHashes(baseDir, relFiles) {
  return Object.fromEntries(
    relFiles.filter((rel) => fs.existsSync(path.join(baseDir, rel)))
      .map((rel) => [rel, sha(fs.readFileSync(path.join(baseDir, rel)))])
  );
}

function invokeOnce({ host = 'codex', project, outDir, prompt, model, effort = 'medium', timeout = 120000, invoke = run, resumeSessionId = null, skillsDir = null, discoveryMode = false, sessionPath = null }) {
  fs.mkdirSync(outDir, { recursive: true });
  const adapter = getHostAdapter(host);
  const resolvedModel = model || adapter.defaultModel;
  const responsePath = path.join(outDir, 'response.md');
  const args = adapter.buildArgs({ project, responsePath, model: resolvedModel, effort, resumeSessionId, skillsDir, discoveryMode, sessionPath });
  const started = Date.now();
  const result = invoke(adapter.command, args, { input: prompt, cwd: project, timeout, killSignal: 'SIGTERM' });
  fs.writeFileSync(path.join(outDir, 'trace.jsonl'), result.stdout || '');
  fs.writeFileSync(path.join(outDir, 'stderr.log'), result.stderr || '');
  const parsed = adapter.parseOutput({ stdout: result.stdout || '', stderr: result.stderr || '', responsePath });
  return {
    host, model: resolvedModel, effort, command: [adapter.command, ...args], elapsed_ms: Date.now() - started,
    execution_status: host === 'deepseek' && result.status === 78 ? 'INFRA_UNAVAILABLE' : (result.status === 0 && parsed.completed ? 'COMPLETED' : 'FAILED'),
    exit_code: result.status, error: result.error?.message || (host === 'deepseek' && result.status === 78 ? result.stderr?.trim() : null), signal: result.signal || null,
    usage: parsed.usage, response: parsed.response, response_sha256: parsed.response ? sha(parsed.response) : null,
    response_characters: Array.from(parsed.response || '').length, tool_calls: parsed.tool_calls, session_id: parsed.session_id,
  };
}

function skillsDirFor(job) {
  if (job.variant === 'none') return null;
  if (job.invocation === 'plugin-discovery') return path.join(job.directory, 'isolated-plugin/skills');
  return path.join(job.directory, 'skills');
}

function executeJob(job, { host = 'codex', model, effort = 'medium', timeout = 120000, invoke = run } = {}) {
  if (['trace.jsonl', 'stderr.log', 'response.md', 'result.json'].some((name) => fs.existsSync(path.join(job.directory, name)))) throw new Error('Existing run evidence preserved; prepare a new run');
  const prompt = verifyInputs(job);
  const out = invokeOnce({
    host, project: job.project, outDir: job.directory, prompt, model, effort, timeout, invoke,
    skillsDir: skillsDirFor(job),
    discoveryMode: job.invocation === 'plugin-discovery' || job.invocation === 'catalog',
  });
  const artifactHashes = treeHashes(job.project);
  const tier1 = job.tier1_assertions
    ? evaluateTier1({ beforeHashes: job.fixture_hashes, afterHashes: artifactHashes, response: out.response, projectDir: job.project, assertions: job.tier1_assertions, initialFiles: job.initial_files })
    : null;
  const summary = {
    ...job, host: out.host, model: out.model, effort: out.effort, sandbox: host === 'codex' ? 'workspace-write' : (host === 'deepseek' ? 'deepseek-sandbox-jail' : 'host-managed'),
    command: out.command, elapsed_ms: out.elapsed_ms, execution_status: tier1?.execution_status || out.execution_status, exit_code: out.exit_code,
    error: tier1?.execution_status ? tier1.failures.join('; ') : out.error, signal: out.signal, usage: out.usage, response_sha256: out.response_sha256,
    response_characters: out.response_characters, tool_calls: out.tool_calls, session_id: out.session_id,
    artifact_hashes: artifactHashes, tier1,
    evidence_hashes: collectEvidenceHashes(job.directory, ['trace.jsonl', 'stderr.log', 'response.md']),
    evaluation_sha256: evaluationFingerprint(job), evaluation_policy_sha256: behaviorPolicyHash(), semantic_status: 'NOT_REVIEWED', behavioral_pass: null,
  };
  fs.writeFileSync(path.join(job.directory, 'result.json'), JSON.stringify(summary, null, 2) + '\n');
  return summary;
}

function executeTwoTurnJob(job, { host = 'codex', model, effort = 'medium', timeout = 120000, invoke = run } = {}) {
  if (!Array.isArray(job.turns) || job.turns.length < 2) throw new Error('Two-turn execution requires job.turns with at least 2 turns');
  if (fs.existsSync(path.join(job.directory, 'result.json'))) throw new Error('Existing run evidence preserved; prepare a new run');
  const turn1Prompt = verifyInputs(job);
  const turn1Dir = path.join(job.directory, 'turn1');
  const sessionPath = host === 'deepseek' ? path.join(job.directory, 'deepseek-session.json') : null;
  const sDir = skillsDirFor(job);
  const discoveryMode = job.invocation === 'plugin-discovery' || job.invocation === 'catalog';
  const t1 = invokeOnce({ host, project: job.project, outDir: turn1Dir, prompt: turn1Prompt, model, effort, timeout, invoke, skillsDir: sDir, discoveryMode, sessionPath });
  const afterT1 = treeHashes(job.project);
  const t1Tier1 = evaluateTier1({
    beforeHashes: job.fixture_hashes, afterHashes: afterT1, response: t1.response, projectDir: job.project,
    assertions: job.turns[0].tier1_assertions || { no_project_writes: true }, initialFiles: job.initial_files,
  });

  if (t1Tier1.execution_status) t1.execution_status = t1Tier1.execution_status;
  let t2 = null;
  let t2Tier1 = null;
  let multiturnMode = 'stopped-after-turn1';
  if (t1.execution_status === 'COMPLETED' && t1Tier1.passed) {
    const turn2Dir = path.join(job.directory, 'turn2');
    const useResume = Boolean((t1.session_id && host !== 'codex') || host === 'deepseek');
    multiturnMode = useResume ? 'native-resume' : 'stateful-turn-handoff';
    const handoffHeader = skillInvocationHeader(job, job.variant, job.directory);
    const turn2Prompt = useResume
      ? `${job.turns[1].prompt}\n`
      : `当前目录是一次性虚构项目。只在当前项目目录内修改文件；不得访问真实账户、生产系统、凭证或外部服务。\n${handoffHeader}承接上一轮你的方案回复：\n${t1.response}\n\n用户最新确认：\n${job.turns[1].prompt}\n`;
    t2 = invokeOnce({
      host, project: job.project, outDir: turn2Dir, prompt: turn2Prompt, model, effort, timeout, invoke,
      resumeSessionId: useResume && host !== 'deepseek' ? t1.session_id : null,
      skillsDir: sDir, discoveryMode, sessionPath,
    });
    const afterT2 = treeHashes(job.project);
    t2Tier1 = evaluateTier1({
      beforeHashes: job.fixture_hashes, afterHashes: afterT2, response: t2.response, projectDir: job.project,
      assertions: job.turns[1].tier1_assertions || {}, initialFiles: job.initial_files,
    });
  }

  if (t2Tier1?.execution_status) t2.execution_status = t2Tier1.execution_status;
  const finalHashes = treeHashes(job.project);
  const overallTier1Pass = Boolean(t1.execution_status === 'COMPLETED' && t1Tier1.passed && t2 && t2.execution_status === 'COMPLETED' && t2Tier1?.passed);
  const evidencePaths = ['turn1/trace.jsonl', 'turn1/stderr.log', 'turn1/response.md'];
  if (t2) evidencePaths.push('turn2/trace.jsonl', 'turn2/stderr.log', 'turn2/response.md');
  const summary = {
    ...job, host, model: t1.model, effort, multiturn_mode: multiturnMode,
    execution_status: t1.execution_status === 'COMPLETED' ? (t2?.execution_status || 'COMPLETED') : t1.execution_status,
    error: t1.error || t2?.error || (t1Tier1.execution_status && t1Tier1.failures.join('; ')) || (t2Tier1?.execution_status && t2Tier1.failures.join('; ')) || null,
    elapsed_ms: t1.elapsed_ms + (t2 ? t2.elapsed_ms : 0),
    turn1: { execution_status: t1.execution_status, elapsed_ms: t1.elapsed_ms, usage: t1.usage, tool_calls: t1.tool_calls, response_sha256: t1.response_sha256, tier1: t1Tier1 },
    turn2: t2 ? { execution_status: t2.execution_status, elapsed_ms: t2.elapsed_ms, usage: t2.usage, tool_calls: t2.tool_calls, response_sha256: t2.response_sha256, tier1: t2Tier1 } : null,
    tier1: { passed: overallTier1Pass, turn1_passed: t1Tier1.passed, turn2_passed: Boolean(t2Tier1?.passed) },
    artifact_hashes: finalHashes,
    evidence_hashes: collectEvidenceHashes(job.directory, evidencePaths),
    evaluation_sha256: evaluationFingerprint(job), evaluation_policy_sha256: behaviorPolicyHash(), semantic_status: 'NOT_REVIEWED', behavioral_pass: null,
  };
  fs.writeFileSync(path.join(job.directory, 'result.json'), JSON.stringify(summary, null, 2) + '\n');
  return summary;
}

// Bind independent reviews to the evaluated fixture, assertions and execution policy.
function evaluationFingerprint(job) {
  return sha(JSON.stringify({
    evaluator: behaviorPolicyHash(), case_id: job.case_id, variant: job.variant, fixture: job.fixture_hashes,
    skills: job.skill_hashes, prompt: job.prompt_sha256, turns: job.turns,
    tier1: job.tier1_assertions, rubrics: job.rubrics, initial_files: job.initial_files,
  }));
}

function verifyRun(job) {
  verifyInputs(job, { fixture: false });
  const result = JSON.parse(fs.readFileSync(path.join(job.directory, 'result.json'), 'utf8'));
  if (result.evaluation_sha256 !== evaluationFingerprint(job)) throw new Error('Stale evaluation policy or fixture');
  if (result.execution_status !== 'COMPLETED') throw new Error('Incomplete execution is not semantically evaluable');
  if (!sameHashes(result.artifact_hashes, treeHashes(job.project))) throw new Error('Run artifacts changed');
  const expectedKeys = result.turn1
    ? (result.turn2
      ? ['turn1/response.md', 'turn1/stderr.log', 'turn1/trace.jsonl', 'turn2/response.md', 'turn2/stderr.log', 'turn2/trace.jsonl']
      : ['turn1/response.md', 'turn1/stderr.log', 'turn1/trace.jsonl'])
    : ['response.md', 'stderr.log', 'trace.jsonl'];
  if (!result.evidence_hashes || JSON.stringify(Object.keys(result.evidence_hashes).sort()) !== JSON.stringify(expectedKeys)) {
    throw new Error('Missing or unexpected run evidence');
  }
  for (const [name, hash] of Object.entries(result.evidence_hashes)) {
    if (sha(fs.readFileSync(path.join(job.directory, name))) !== hash) throw new Error('Run evidence changed');
  }
  return result;
}

// Called by an independent reviewer after inspecting actual artifacts and traces.
function recordReview(job, { reviewer, verdict, evidence, findings = [] }) {
  if (fs.existsSync(path.join(job.directory, 'review.json'))) throw new Error('Existing review preserved; prepare a new run');
  verifyRun(job);
  if (typeof reviewer !== 'string' || !reviewer.trim() || !['PASS', 'FAIL'].includes(verdict) || !Array.isArray(findings) ||
      !Array.isArray(evidence) || evidence.length === 0 || evidence.some((entry) => typeof entry !== 'string' || !entry.trim())) throw new Error('Reviewer, verdict and concrete evidence required');
  const review = { reviewer, verdict, evidence, findings, reviewed_at: new Date().toISOString(),
    result_sha256: sha(fs.readFileSync(path.join(job.directory, 'result.json'))) };
  fs.writeFileSync(path.join(job.directory, 'review.json'), JSON.stringify(review, null, 2) + '\n', { flag: 'wx' });
  return review;
}

function reviewStatus(job) {
  const reviewPath = path.join(job.directory, 'review.json');
  if (!fs.existsSync(reviewPath)) return 'NOT_REVIEWED';
  try {
    const review = JSON.parse(fs.readFileSync(reviewPath, 'utf8'));
    verifyRun(job);
    if (sha(fs.readFileSync(path.join(job.directory, 'result.json'))) !== review.result_sha256) return 'STALE';
    return ['PASS', 'FAIL'].includes(review.verdict) ? review.verdict : 'STALE';
  } catch { return 'STALE'; }
}

function main(argv) {
  const options = { host: 'codex', continueOnError: false };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--execute') options.execute = true;
    else if (key === '--continue-on-error') options.continueOnError = true;
    else if (['--host', '--baseline', '--case', '--variants', '--model', '--effort', '--suite', '--candidate-dir'].includes(key) && argv[i + 1] && !argv[i + 1].startsWith('--')) options[key.slice(2)] = argv[++i];
    else throw new Error('Usage: astra-behavior-eval.js [--host codex|deepseek|claude|opencode] [--case ID] [--variants none,baseline,candidate] [--baseline REF] [--suite PATH] [--candidate-dir DIR] [--execute] [--continue-on-error] [--model ID] [--effort medium]');
  }
  getHostAdapter(options.host);
  if (options.effort && !['low', 'medium', 'high', 'xhigh', 'max'].includes(options.effort)) throw new Error('Unsupported effort');
  const { root, manifest } = prepare({
    baseline: options.baseline,
    caseId: options.case,
    variants: options.variants?.split(','),
    suitePath: options.suite || SUITE,
    candidateDir: options['candidate-dir'] || ROOT,
  });
  process.stdout.write(`Prepared ${manifest.jobs.length} isolated jobs: ${root}\n`);
  if (!options.execute) return 0;
  const adapter = getHostAdapter(options.host);
  const version = run(adapter.command, adapter.versionArgs || ['--version']);
  manifest.host = options.host;
  manifest.host_version = (version.stdout || '').trim() || null;
  manifest.model = options.model || adapter.defaultModel;
  manifest.effort = options.effort || 'medium';
  fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  let failures = 0;
  for (const job of manifest.jobs) {
    const result = job.turns
      ? executeTwoTurnJob(job, { host: manifest.host, model: manifest.model, effort: manifest.effort })
      : executeJob(job, { host: manifest.host, model: manifest.model, effort: manifest.effort });
    process.stdout.write(`${job.case_id}/${job.variant}: ${result.execution_status}; tier1=${result.tier1 ? result.tier1.passed : 'n/a'}; semantic=${result.semantic_status}\n`);
    if (result.execution_status !== 'COMPLETED') {
      failures += 1;
      if (!options.continueOnError) return 1;
    }
  }
  return failures > 0 ? 1 : 0;
}
if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }
}
module.exports = { prepare, promptFor, skillInvocationHeader, executeJob, executeTwoTurnJob, evaluateTier1, treeHashes, verifyInputs, verifyRun, recordReview, reviewStatus };
