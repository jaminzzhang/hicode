const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { updateEnabledSkills, checkSkillStatus } = require('../install-moss-utils');
const { checkSkillResources } = require('../check-skill-resources');
const root = path.resolve(__dirname, '../..');
const skills = ['hi', 'init', 'scope', 'tdd', 'review', 'release'];
const agents = ['requirement-reviewer', 'coding-planner', 'tdd-guide', 'coding-assistant', 'code-reviewer', 'security-reviewer', 'java-reviewer', 'release-reviewer'];
const ids = [...skills.map(s => `hicode-${s}`), ...agents.map(a => `hicode-agent-${a}`)];
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'hicode-install-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, OPENCODE_CONFIG_DIR: path.join(dir, 'opencode'), CODEX_PLUGIN_ROOT: path.join(dir, 'plugins'), CODEX_MARKETPLACE_PATH: path.join(dir, '.agents/plugins/marketplace.json'), HICODE_CODEX_SKIP_ADD: '1', HICODE_CODEX_SKIP_REMOVE: '1' };
  const run = (args, options = {}) => spawnSync(process.execPath, [path.join(root, 'scripts/install.js'), ...args], { cwd: dir, env, encoding: 'utf8', timeout: 15000, ...options });
  return { dir, env, run };
}
function ok(result) { assert.equal(result.status, 0, result.stderr || result.stdout); }
function write(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }
function assertSharedRulesReachable(directory, prefix = '') {
  assert.deepEqual(checkSkillResources(directory).errors, []);
  const shared = path.join(directory, `${prefix}hi/coding-rules.md`);
  assert.equal(fs.readFileSync(shared, 'utf8'), fs.readFileSync(path.join(root, 'skills/hi/coding-rules.md'), 'utf8'));
  const bundledTool = path.join(directory, `${prefix}hi/hicode-tool.js`);
  assert.ok(fs.statSync(bundledTool).isFile(), 'bundled hicode-tool.js must exist');
  const helpRun = spawnSync(process.execPath, [bundledTool, '--help'], { encoding: 'utf8' });
  assert.equal(helpRun.status, 0, helpRun.stderr);
  assert.match(helpRun.stdout, /hicode-tool:/);
  for (const skill of skills) {
    const entry = path.join(directory, `${prefix}${skill}/SKILL.md`);
    const links = [...fs.readFileSync(entry, 'utf8').matchAll(/\]\(([^)]*coding-rules\.md)\)/g)];
    assert.equal(links.length, 1, `${skill}: shared rules must be directly reachable`);
    assert.equal(path.resolve(path.dirname(entry), links[0][1]), shared);
    assert.ok(!fs.existsSync(path.join(directory, `${prefix}${skill}/coding_rules.md`)));
  }
}

function assertInstalledRoleReferences(skillsDir, rolePrefix, roleFile) {
  for (const skill of skills) {
    const source = fs.readFileSync(path.join(root, 'skills', skill, 'SKILL.md'), 'utf8');
    const installed = fs.readFileSync(path.join(skillsDir, 'hicode-' + skill, 'SKILL.md'), 'utf8');
    for (const role of agents) {
      const original = '`' + role + '`';
      if (!source.includes(original)) continue;
      const name = rolePrefix + role;
      assert.ok(installed.includes('`' + name + '`'), skill + ' must reference ' + name);
      assert.ok(!installed.includes(original));
      assert.ok(fs.statSync(roleFile(name)).isFile());
    }
  }
}

test('closing installer stdout preserves the installation and its exit status', async t => {
  const f = fixture(t);
  async function installAt(target) {
    const child = spawn(process.execPath, [path.join(root, 'scripts/install.js'), '--opencode', '--yes', '--opencode-config-dir', target], {
      cwd: f.dir, env: f.env, stdio: ['ignore', 'pipe', 'ignore'],
    });
    child.stdout.destroy();
    const [code] = await once(child, 'close');
    return code;
  }
  const target = path.join(f.dir, 'config');
  assert.equal(await installAt(target), 0);
  assert.ok(fs.existsSync(path.join(target, 'skills/hicode-review/SKILL.md')));
  const file = path.join(f.dir, 'regular-file');
  write(file, 'not a directory');
  assert.equal(await installAt(file), 1);
});

test('invalid arguments and non-interactive prompts fail without writes', t => {
  const f = fixture(t);
  for (const args of [[], ['--opencode'], ['--opencode-config-dir', '--yes'], ['--codex-scope', 'wrong', '--yes'], ['--moss-agent-id', '../escape', '--yes'], ['--check', '--dry-run'], ['--check', '--codex'], ['--uninstall', '--check']]) {
    assert.notEqual(f.run(args).status, 0, args.join(' '));
    assert.deepEqual(fs.readdirSync(f.dir), []);
  }
});
test('all-platform preview is read-only without CLIs or Moss config', t => {
  const f = fixture(t);
  for (const args of [['--all', '--dry-run'], ['--all', '--uninstall', '--dry-run']]) ok(f.run(args));
  assert.deepEqual(fs.readdirSync(f.dir), []);
});
test('relative OpenCode paths resolve from caller and repeated uninstall preserves unrelated files', t => {
  const f = fixture(t);
  const args = ['--opencode', '--opencode-config-dir', '中文 config', '--yes'];
  const dest = path.join(f.dir, '中文 config');
  write(path.join(dest, 'agents/custom.md'), 'keep');
  ok(f.run(args)); ok(f.run(args));
  for (const skill of skills) assert.match(fs.readFileSync(path.join(dest, `skills/hicode-${skill}/SKILL.md`), 'utf8'), new RegExp(`^name: hicode-${skill}$`, 'm'));
  assertSharedRulesReachable(path.join(dest, 'skills'), 'hicode-');
  assertInstalledRoleReferences(path.join(dest, 'skills'), 'hicode-', name => path.join(dest, 'agents', name + '.md'));
  const reviewer = fs.readFileSync(path.join(dest, 'agents/hicode-code-reviewer.md'), 'utf8');
  assert.ok(reviewer.includes(path.join(dest, 'skills/hicode-review/SKILL.md')));
  assert.match(reviewer, /^permission:\n  edit: deny\n  write: deny\n  bash: ask$/m);
  const coder = fs.readFileSync(path.join(dest, 'agents/hicode-coding-assistant.md'), 'utf8');
  assert.doesNotMatch(coder, /^permission:/m);
  assert.ok(fs.readFileSync(path.join(dest, 'skills/hicode-hi/SKILL.md'), 'utf8').includes('`hicode-tdd`'));
  assert.ok(!fs.readFileSync(path.join(dest, 'skills/hicode-hi/SKILL.md'), 'utf8').includes('`hicode:tdd`'));
  assert.ok(fs.readFileSync(path.join(dest, 'skills/hicode-init/project-rules.md'), 'utf8').includes('hicode-hi/coding-rules.md'));
  assert.ok(fs.readFileSync(path.join(dest, 'skills/hicode-init/hicode-entry-section.md'), 'utf8').includes('<!-- hicode:entry version='));
  assert.ok(fs.readFileSync(path.join(dest, 'agents/hicode-tdd-guide.md'), 'utf8').includes('`hicode-coding-assistant`'));
  assert.ok(!fs.existsSync(path.join(dest, 'skills/hicode-init/.DS_Store')));
  assert.ok(!fs.existsSync(path.join(dest, 'docs')));
  ok(f.run([...args, '--uninstall'])); ok(f.run([...args, '--uninstall']));
  assert.deepEqual(fs.readdirSync(path.join(dest, 'agents')), ['custom.md']);
  assert.deepEqual(fs.readdirSync(path.join(dest, 'skills')), []);
});
test('OpenCode project scope uses portable relative skill paths and read-only subagent permissions', t => {
  const f = fixture(t);
  const project = path.join(f.dir, 'repo-origin');
  fs.mkdirSync(project, { recursive: true });
  ok(f.run(['--opencode', '--opencode-scope', 'project', '--opencode-project-dir', project, '--yes']));
  const relocated = path.join(f.dir, 'repo-relocated');
  fs.cpSync(project, relocated, { recursive: true });
  fs.rmSync(project, { recursive: true, force: true });
  for (const agent of agents) {
    const text = fs.readFileSync(path.join(relocated, '.opencode/agents', `hicode-${agent}.md`), 'utf8');
    assert.ok(!text.includes(project), `${agent} must not embed machine-local absolute paths`);
    const refs = [...text.matchAll(/\.opencode\/skills\/hicode-[a-z]+\/SKILL\.md/g)];
    assert.ok(refs.length >= 1, `${agent} must reference portable .opencode relative skill path`);
    for (const [rel] of refs) assert.ok(fs.statSync(path.join(relocated, rel)).isFile());
    if (agent === 'coding-assistant') assert.doesNotMatch(text, /^permission:/m);
    else assert.match(text, /^permission:\n  edit: deny\n  write: deny\n  bash: ask$/m);
  }
});
test('Codex custom bundle path, update, and uninstall preserve other marketplace entries', t => {
  const f = fixture(t);
  f.env.CODEX_PLUGIN_ROOT = path.join(f.dir, '中文 bundles');
  const market = f.env.CODEX_MARKETPLACE_PATH;
  const other = { name: 'other', source: { source: 'local', path: './other' } };
  write(market, JSON.stringify({ name: 'custom', plugins: [other], custom: 'keep' }));
  const args = ['--codex', '--yes'];
  const firstRun = f.run(args);
  ok(firstRun); ok(f.run(args));
  assert.match(firstRun.stdout, /^\+ generated Codex marketplace entry: hicode@custom$/m);
  const data = JSON.parse(fs.readFileSync(market));
  assert.equal(data.plugins.length, 2);
  assert.equal(data.plugins[1].source.path, './中文 bundles/hicode');
  const bundle = path.join(f.env.CODEX_PLUGIN_ROOT, 'hicode');
  assert.deepEqual(fs.readdirSync(bundle).sort(), ['.codex-plugin', 'skills']);
  assert.ok(!fs.existsSync(path.join(bundle, 'skills/init/.DS_Store')));
  assertSharedRulesReachable(path.join(bundle, 'skills'));
  ok(f.run([...args, '--uninstall'])); ok(f.run([...args, '--uninstall']));
  assert.ok(!fs.existsSync(bundle));
  assert.deepEqual(JSON.parse(fs.readFileSync(market)).plugins, [other]);
  assert.equal(JSON.parse(fs.readFileSync(market)).custom, 'keep');
});
test('Codex malformed marketplace cannot destroy an existing bundle or start OpenCode installation', t => {
  const f = fixture(t);
  ok(f.run(['--codex', '--yes']));
  const marker = path.join(f.env.CODEX_PLUGIN_ROOT, 'hicode/keep.txt');
  write(marker, 'keep');
  write(f.env.CODEX_MARKETPLACE_PATH, '{broken');
  for (const extra of [[], ['--uninstall']]) {
    assert.notEqual(f.run(['--opencode', '--codex', '--yes', ...extra]).status, 0);
    assert.equal(fs.readFileSync(marker, 'utf8'), 'keep');
    assert.equal(fs.readFileSync(f.env.CODEX_MARKETPLACE_PATH, 'utf8'), '{broken');
    assert.ok(!fs.existsSync(f.env.OPENCODE_CONFIG_DIR));
  }
});
test('missing CLI and missing project fail before any platform writes', t => {
  const f = fixture(t);
  f.env.PATH = f.dir;
  f.env.HICODE_CODEX_SKIP_ADD = '0';
  assert.notEqual(f.run(['--opencode', '--codex', '--yes']).status, 0);
  assert.notEqual(f.run(['--opencode', '--codex-scope', 'project', '--codex-project-dir', 'missing', '--codex', '--yes']).status, 0);
  assert.deepEqual(fs.readdirSync(f.dir), []);
});
test('Codex adapter refuses checkout replacement, unowned directories and out-of-root bundles', t => {
  const f = fixture(t);
  const adapter = path.join(root, 'scripts/install-codex.js');
  const run = target => spawnSync(process.execPath, [adapter, 'check', root, target, f.env.CODEX_MARKETPLACE_PATH, 'personal', 'Personal', 'hicode'], { encoding: 'utf8' });
  assert.notEqual(run(root).status, 0);
  const dest = path.join(f.dir, 'plugins/hicode');
  write(path.join(dest, 'custom'), 'keep');
  assert.notEqual(run(dest).status, 0);
  assert.equal(fs.readFileSync(path.join(dest, 'custom'), 'utf8'), 'keep');
  assert.notEqual(run(path.join(f.dir, '../outside/hicode')).status, 0);
});
test('Codex restores the previous bundle when marketplace publication fails', t => {
  const f = fixture(t);
  ok(f.run(['--codex', '--yes']));
  const marker = path.join(f.env.CODEX_PLUGIN_ROOT, 'hicode/keep.txt');
  write(marker, 'previous installation');
  const previous = fs.readFileSync(f.env.CODEX_MARKETPLACE_PATH, 'utf8');
  const preload = path.join(f.dir, 'fail-market-write.cjs');
  write(preload, `const fs = require('fs'); const rename = fs.renameSync; fs.renameSync = function(from, to) { if (to === process.env.CODEX_MARKETPLACE_PATH) throw new Error('simulated write failure'); return rename(from, to); };`);
  const result = spawnSync(process.execPath, ['--require', preload, path.join(root, 'scripts/install-codex.js'), 'install', root, path.join(f.env.CODEX_PLUGIN_ROOT, 'hicode'), f.env.CODEX_MARKETPLACE_PATH, 'personal', 'Personal', 'hicode'], { env: f.env, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.equal(fs.readFileSync(marker, 'utf8'), 'previous installation');
  assert.equal(fs.readFileSync(f.env.CODEX_MARKETPLACE_PATH, 'utf8'), previous);
  assert.deepEqual(fs.readdirSync(f.env.CODEX_PLUGIN_ROOT), ['hicode']);
});
test('CLI uninstall accepts absence but propagates command failures and signals', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t);
  const cli = path.join(f.dir, 'codex');
  f.env.PATH = `${f.dir}${path.delimiter}${process.env.PATH}`;
  f.env.HICODE_CODEX_SKIP_REMOVE = '0';
  const args = ['--codex', '--uninstall', '--yes'];
  write(cli, '#!/bin/sh\necho "Plugin hicode@personal not found" >&2\nexit 1\n');
  fs.chmodSync(cli, 0o755);
  ok(f.run(args));
  write(cli, '#!/bin/sh\necho "permission denied" >&2\nexit 2\n');
  assert.equal(f.run(args).status, 2);
  write(cli, '#!/bin/sh\nkill -TERM $$\n');
  assert.notEqual(f.run(args).status, 0);
});
test('CRLF sources produce a single valid OpenCode frontmatter', t => {
  const f = fixture(t);
  const source = path.join(f.dir, 'source');
  fs.cpSync(path.join(root, 'skills'), path.join(source, 'skills'), { recursive: true });
  fs.cpSync(path.join(root, 'agents'), path.join(source, 'agents'), { recursive: true });
  for (const file of ['skills/hi/SKILL.md', 'agents/code-reviewer.md']) {
    const dest = path.join(source, file);
    fs.writeFileSync(dest, fs.readFileSync(dest, 'utf8').replace(/\r?\n/g, '\r\n'));
  }
  const out = path.join(f.dir, 'out');
  write(path.join(source, 'skills/init/.DS_Store'), 'junk');
  ok(spawnSync(process.execPath, [path.join(root, 'scripts/install-opencode.js'), 'install', source, path.join(out, 'skills'), path.join(out, 'agents')], { encoding: 'utf8' }));
  assert.ok(!fs.existsSync(path.join(out, 'skills/hicode-init/.DS_Store')));
  const skill = fs.readFileSync(path.join(out, 'skills/hicode-hi/SKILL.md'), 'utf8');
  assert.match(skill, /^---\nname: hicode-hi\n/);
  assert.equal((skill.match(/^name:/gm) || []).length, 1);
  const agent = fs.readFileSync(path.join(out, 'agents/hicode-code-reviewer.md'), 'utf8');
  assert.doesNotMatch(agent, /^name:/m);
  assert.match(agent, /^mode: subagent$/m);
});
test('Moss custom agent installs for real, fixes links, and preserves unrelated config on uninstall', t => {
  const f = fixture(t);
  const config = path.join(f.dir, '.moss/agents/fixture/config.yaml');
  const other = 'tools:\n  enabled:\n    - hicode-hi\n';
  write(config, other + 'skills:\n  enabled: []\n  custom: keep\n');
  const args = ['--moss', '--moss-agent-id', 'fixture', '--yes'];
  ok(f.run(args));
  const installed = fs.readFileSync(config, 'utf8');
  ok(f.run(args));
  assert.equal(fs.readFileSync(config, 'utf8'), installed);
  const learned = path.join(path.dirname(config), 'learned-skills');
  assert.equal(fs.readdirSync(learned).length, 14);
  for (const id of ids) assert.ok(fs.readFileSync(path.join(learned, id, 'SKILL.md'), 'utf8').includes(`name: ${id}\n`));
  assertSharedRulesReachable(learned, 'hicode-');
  assertInstalledRoleReferences(learned, 'hicode-agent-', name => path.join(learned, name, 'SKILL.md'));
  assert.ok(!fs.existsSync(path.join(learned, 'hicode-init/.DS_Store')));
  assert.ok(fs.readFileSync(path.join(learned, 'hicode-agent-code-reviewer/SKILL.md'), 'utf8').includes('../hicode-review/SKILL.md'));
  assert.ok(fs.readFileSync(path.join(learned, 'hicode-hi/SKILL.md'), 'utf8').includes('`hicode-review`'));
  assert.ok(fs.readFileSync(path.join(learned, 'hicode-init/project-rules.md'), 'utf8').includes('hicode-hi/coding-rules.md'));
  assert.ok(fs.readFileSync(path.join(learned, 'hicode-agent-tdd-guide/SKILL.md'), 'utf8').includes('`hicode-agent-coding-assistant`'));
  write(path.join(learned, 'custom/SKILL.md'), 'keep');
  ok(f.run([...args, '--uninstall'])); ok(f.run([...args, '--uninstall']));
  assert.deepEqual(fs.readdirSync(learned), ['custom']);
  assert.ok(fs.readFileSync(config, 'utf8').startsWith(other));
  assert.ok(fs.readFileSync(config, 'utf8').includes('  enabled: []\n  custom: keep'));
});
test('unsupported Moss YAML fails before installing any selected platform', t => {
  const f = fixture(t);
  write(path.join(f.dir, '.moss/agents/fixture/config.yaml'), 'skills: {enabled: []}\n');
  assert.notEqual(f.run(['--opencode', '--moss', '--moss-agent-id', 'fixture', '--yes']).status, 0);
  assert.ok(!fs.existsSync(f.env.OPENCODE_CONFIG_DIR));
  assert.ok(!fs.existsSync(path.join(f.dir, '.moss/agents/fixture/learned-skills')));
});
test('Moss YAML edits are bounded, idempotent, preserve CRLF and reject ambiguous structures', () => {
  for (const text of ['other: keep\n', 'skills:\n  enabled: []\n', 'skills:\n  enabled:\n    - "custom" # keep\n  disabled:\n    - hicode-hi\n', 'skills:\r\n  custom: keep\r\n']) {
    const next = updateEnabledSkills(text, ids);
    assert.equal(updateEnabledSkills(next, ids), next);
    assert.ok(!updateEnabledSkills(next, ids, true).includes('    - hicode-release'));
    if (text.includes('\r\n')) assert.ok(!next.replaceAll('\r\n', '').includes('\n'));
  }
  for (const text of ['skills:\n  enabled: [custom]\n', 'skills:\n  enabled: []\n  enabled: []\n', 'skills:\nskills:\n', 'skills:\n  enabled:\n    - name: custom\n']) assert.throws(() => updateEnabledSkills(text, ids), /Unsupported/);
});
test('Moss status requires exactly one enabled result for each expected skill', () => {
  assert.ok(checkSkillStatus({ skills: [] }, ids).every(s => !s.enabled));
  const skills = ids.map(name => ({ name, enabled: true }));
  assert.ok(checkSkillStatus({ skills }, ids).every(s => s.enabled));
  assert.equal(checkSkillStatus({ skills: [...skills, skills[0]] }, ids)[0].enabled, false);
  skills[0].enabled = 'true';
  assert.equal(checkSkillStatus({ skills }, ids)[0].enabled, false);
  assert.throws(() => checkSkillStatus({}, ids), /skills array/);
});
