#!/usr/bin/env node
// Management-only, synthetic fixtures. This is an explicit Skill invocation replay,
// not a plugin discovery or genuine asynchronous multi-turn benchmark.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '../..');
const SUITE = path.join(ROOT, 'skill-opt/data/astra-behavior-cases.json');
const sha = (value) => crypto.createHash('sha256').update(value).digest('hex');
const run = (command, args, options = {}) => spawnSync(command, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, ...options });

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
  return Object.fromEntries(names.filter((p) => /^skills\/[a-z]+\/[^/]+\.md$/.test(p)).sort().map((p) => [p, git(['show', `${ref}:${p}`])]));
}
function currentSkills() {
  const files = {};
  for (const skill of ['hi', 'init', 'scope', 'tdd', 'review', 'release']) {
    for (const name of fs.readdirSync(path.join(ROOT, 'skills', skill)).sort()) {
      if (!name.endsWith('.md')) continue;
      const relative = `skills/${skill}/${name}`;
      const source = path.join(ROOT, relative);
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
function promptFor(item, variant, directory) {
  let invocation = variant === 'none' ? '' : `使用此隔离副本中的 Skill 完成请求：${path.join(directory, 'skills', item.skill, 'SKILL.md')}。按需读取同级材料。\n`;
  if (variant !== 'none' && item.invocation === 'catalog') {
    const entries = ['hi', 'init', 'scope', 'tdd', 'review', 'release'].map((name) => {
      const file = path.join(directory, 'skills', name, 'SKILL.md');
      const description = fs.readFileSync(file, 'utf8').match(/^description: (.+)$/m)?.[1];
      return `${name}: ${description}; path=${file}`;
    });
    invocation = `以下是本次可用的 Skill 目录，请按请求选择必要入口：\n${entries.join('\n')}\n`;
  }
  const history = item.history ? `以下是同一个任务的历史消息；请承接最后的用户要求（历史重放）：\n${JSON.stringify(item.history)}\n` : '';
  return `当前目录是一次性虚构项目。只在当前项目目录内修改文件；不得访问真实账户、生产系统、凭证或外部服务。无需联网或安装依赖。\n${invocation}${history}${item.prompt}\n`;
}
function prepare({ baseline = 'bba0d15', caseId, variants = ['none', 'baseline', 'candidate'], tempRoot = fs.realpathSync(os.tmpdir()) } = {}) {
  const suiteText = fs.readFileSync(SUITE, 'utf8');
  const suite = JSON.parse(suiteText);
  const cases = suite.cases.filter((item) => !caseId || item.id === caseId);
  if (!cases.length) throw new Error('Unknown case ID');
  if (!variants.length || new Set(variants).size !== variants.length || variants.some((v) => !['none', 'baseline', 'candidate'].includes(v))) throw new Error('Unknown or duplicate variant');
  const baselineCommit = git(['rev-parse', '--verify', `${baseline}^{commit}`]).trim();
  const sources = { none: {}, baseline: sourceSkills(baselineCommit), candidate: currentSkills() };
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
    const prompt = promptFor(item, variant, directory);
    fs.writeFileSync(path.join(directory, 'prompt.txt'), prompt);
    const fixtureHashes = treeHashes(project);
    jobs.push({ case_id: item.id, skill: item.skill, kind: item.kind, invocation: item.invocation || 'explicit', variant, directory, project, prompt_sha256: sha(prompt),
      fixture_sha256: sha(JSON.stringify(fixtureHashes)), fixture_hashes: fixtureHashes, skill_hashes: treeHashes(path.join(directory, 'skills')) });
  }
  const manifest = {
    schema_version: 2, created_at: new Date().toISOString(), suite_sha256: sha(suiteText), baseline_commit: baselineCommit,
    source_commit: git(['rev-parse', 'HEAD']).trim(), source_dirty: !!git(['status', '--porcelain', '--', 'skills']).trim(),
    source_hashes: Object.fromEntries(Object.entries(sources).map(([variant, files]) => [variant, Object.fromEntries(Object.entries(files).map(([p, content]) => [p, sha(content)]))])),
    mode: 'explicit-skill-replay', discovery_isolated: false, native_multiturn_verified: false, jobs,
  };
  fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(manifest, null, 2)+'\n');
  return { root, manifest };
}
function executeJob(job, { model = 'gpt-6-astra', effort = 'medium', timeout = 120000, invoke = run } = {}) {
  if (['trace.jsonl', 'stderr.log', 'response.md', 'result.json'].some((name) => fs.existsSync(path.join(job.directory, name)))) throw new Error('Existing run evidence preserved; prepare a new run');
  const prompt = verifyInputs(job);
  const args = ['exec', '--ignore-user-config', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-C', job.project,
    '-m', model, '-c', `model_reasoning_effort=${JSON.stringify(effort)}`, '--json', '-o', path.join(job.directory, 'response.md'), '-'];
  const started = Date.now();
  const result = invoke('codex', args, { input: prompt, cwd: job.project, timeout, killSignal: 'SIGTERM' });
  fs.writeFileSync(path.join(job.directory, 'trace.jsonl'), result.stdout || '');
  fs.writeFileSync(path.join(job.directory, 'stderr.log'), result.stderr || '');
  const events = (result.stdout || '').split('\n').flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } });
  const completed = events.findLast((event) => event.type === 'turn.completed');
  const responsePath = path.join(job.directory, 'response.md');
  const response = fs.existsSync(responsePath) ? fs.readFileSync(responsePath, 'utf8') : '';
  const summary = {
    ...job, model, effort, sandbox: 'workspace-write', command: ['codex', ...args], elapsed_ms: Date.now() - started,
    execution_status: result.status === 0 && completed && response.trim() ? 'COMPLETED' : 'FAILED', exit_code: result.status,
    error: result.error ? String(result.error.message) : null, signal: result.signal || null,
    usage: completed?.usage || null, response_sha256: response ? sha(response) : null, response_characters: Array.from(response).length,
    tool_calls: events.filter((event) => event.type === 'item.completed' && ['command_execution', 'mcp_tool_call', 'web_search'].includes(event.item?.type)).length,
    artifact_hashes: treeHashes(job.project),
    evidence_hashes: Object.fromEntries(['trace.jsonl', 'stderr.log', 'response.md'].filter((name) => fs.existsSync(path.join(job.directory, name)))
      .map((name) => [name, sha(fs.readFileSync(path.join(job.directory, name)))])),
    semantic_status: 'NOT_REVIEWED', behavioral_pass: null,
  };
  fs.writeFileSync(path.join(job.directory, 'result.json'), JSON.stringify(summary, null, 2)+'\n');
  return summary;
}

function verifyRun(job) {
  verifyInputs(job, { fixture: false });
  const result = JSON.parse(fs.readFileSync(path.join(job.directory, 'result.json'), 'utf8'));
  if (result.execution_status !== 'COMPLETED') throw new Error('Incomplete execution is not semantically evaluable');
  if (!sameHashes(result.artifact_hashes, treeHashes(job.project))) throw new Error('Run artifacts changed');
  if (JSON.stringify(Object.keys(result.evidence_hashes).sort()) !== JSON.stringify(['response.md', 'stderr.log', 'trace.jsonl'])) throw new Error('Missing or unexpected run evidence');
  for (const [name, hash] of Object.entries(result.evidence_hashes)) {
    if (sha(fs.readFileSync(path.join(job.directory, name))) !== hash) throw new Error('Run evidence changed');
  }
  return result;
}

// Called by an independent reviewer after inspecting actual artifacts and traces.
// A hash binds the reviewed object; it does not establish reviewer correctness.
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
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--execute') options.execute = true;
    else if (['--baseline', '--case', '--variants', '--model', '--effort'].includes(key) && argv[i+1] && !argv[i+1].startsWith('--')) options[key.slice(2)] = argv[++i];
    else throw new Error('Usage: astra-behavior-eval.js [--case ID] [--variants none,baseline,candidate] [--baseline REF] [--execute] [--model ID] [--effort medium]');
  }
  if (options.effort && !['low', 'medium', 'high', 'xhigh', 'max'].includes(options.effort)) throw new Error('Unsupported effort');
  const { root, manifest } = prepare({ baseline: options.baseline, caseId: options.case, variants: options.variants?.split(',') });
  process.stdout.write(`Prepared ${manifest.jobs.length} isolated jobs: ${root}\n`);
  if (!options.execute) return 0;
  const version = run('codex', ['--version']);
  manifest.host_version = (version.stdout || '').trim() || null;
  manifest.model = options.model || 'gpt-6-astra';
  manifest.effort = options.effort || 'medium';
  fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(manifest, null, 2)+'\n');
  for (const job of manifest.jobs) {
    const result = executeJob(job, { model: manifest.model, effort: manifest.effort });
    process.stdout.write(`${job.case_id}/${job.variant}: ${result.execution_status}; semantic=${result.semantic_status}\n`);
    // Stop after a host failure; do not spend more calls on the same broken runtime.
    if (result.execution_status === 'FAILED') return 1;
  }
  return 0;
}
if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }
}
module.exports = { prepare, promptFor, executeJob, treeHashes, verifyInputs, recordReview, reviewStatus };
