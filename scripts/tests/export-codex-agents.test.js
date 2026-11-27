const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { exportAgents, main } = require('../export-codex-agents');
const root = path.resolve(__dirname, '../..');
test('missing CLI values cannot be interpreted as output paths', () => {
  assert.throws(() => main(['--output-dir','--dry-run']), /Usage/);
  assert.throws(() => main(['--skills-dir','--output-dir','accidental']), /Usage/);
});
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'hicode-export-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const skillsDir = path.join(dir, '中文 skills');
  fs.cpSync(path.join(root, 'skills'), skillsDir, { recursive: true });
  return { root, skillsDir, outputDir: path.join(dir, 'agents'), dir };
}
test('export produces eight roles with bound Skill paths and inherited model', (t) => {
  const f = fixture(t); const r = exportAgents(f);
  assert.equal(r.files.length, 8);
  for (const file of r.files) {
    const text = fs.readFileSync(file, 'utf8');
    assert.match(text, /^name = "hicode-/m);
    assert.match(text, /^developer_instructions = /m);
    assert.ok(text.includes(f.skillsDir));
    assert.doesNotMatch(text, /^model(?:_reasoning_effort)? = /m);
    const instruction = JSON.parse(text.split('\n').find((l) => l.startsWith('developer_instructions = ')).slice(25));
    assert.doesNotMatch(instruction, /\.\.\/skills\//);
    if (!file.endsWith('hicode-coding-assistant.toml')) assert.match(text, /^sandbox_mode = "read-only"$/m);
    else assert.doesNotMatch(text, /^sandbox_mode = /m);
    if (file.endsWith('hicode-tdd-guide.toml')) assert.ok(instruction.includes('`hicode-coding-assistant`'));
  }
});
test('dry run creates no output; repeated identical export is unchanged', (t) => {
  const f = fixture(t); exportAgents({ ...f, dryRun: true }); assert.ok(!fs.existsSync(f.outputDir));
  const r=exportAgents(f); const stats=r.files.map((p) => fs.statSync(p).mtimeMs);
  assert.equal(exportAgents(f).created, 0);
  assert.deepEqual(r.files.map((p) => fs.statSync(p).mtimeMs), stats);
});
test('any existing changed file refuses whole batch without overwriting', (t) => {
  const f=fixture(t); fs.mkdirSync(f.outputDir);
  const p=path.join(f.outputDir,'hicode-security-reviewer.toml'); fs.writeFileSync(p,'user content');
  assert.throws(() => exportAgents(f), /conflict/i);
  assert.deepEqual(fs.readdirSync(f.outputDir), ['hicode-security-reviewer.toml']);
  assert.equal(fs.readFileSync(p,'utf8'),'user content');
});
test('symlink target and symlink output directory are rejected', (t) => {
  const f=fixture(t); fs.mkdirSync(f.outputDir);
  fs.symlinkSync(f.skillsDir,path.join(f.outputDir,'hicode-code-reviewer.toml'));
  assert.throws(() => exportAgents(f), /symlink/i);
  assert.throws(() => exportAgents({ ...f, outputDir: path.join(f.outputDir, 'hicode-code-reviewer.toml') }), /symlink/i);
});
test('missing Skill refuses before any files are written', (t) => {
  const f=fixture(t);fs.unlinkSync(path.join(f.skillsDir,'review/SKILL.md'));
  assert.throws(() => exportAgents(f), /Skill/i);assert.ok(!fs.existsSync(f.outputDir));
});
test('quotes and backslashes in source round-trip; unrelated files survive', (t) => {
  const f=fixture(t); const source=path.join(f.dir,'source'); fs.mkdirSync(source);
  fs.cpSync(path.join(root,'agents'),path.join(source,'agents'),{recursive:true});
  fs.appendFileSync(path.join(source,'agents/code-reviewer.md'),'\n说明："quoted" 与 \\path，三引号 """。\n');
  fs.mkdirSync(f.outputDir);fs.writeFileSync(path.join(f.outputDir,'custom.toml'),'keep');
  exportAgents({...f,root:source});
  const text=fs.readFileSync(path.join(f.outputDir,'hicode-code-reviewer.toml'),'utf8');
  assert.ok(JSON.parse(text.split('\n').find((l)=>l.startsWith('developer_instructions = ')).slice(25)).includes('"quoted" 与 \\path'));
  assert.equal(fs.readFileSync(path.join(f.outputDir,'custom.toml'),'utf8'),'keep');
});
test('relative-to mode writes portable POSIX paths and rejects outside skills directories', (t) => {
  const f = fixture(t);
  const project = path.join(f.dir, 'project');
  const skillsDir = path.join(project, 'plugins/hicode/skills');
  const outputDir = path.join(project, '.codex/agents');
  fs.cpSync(path.join(root, 'skills'), skillsDir, { recursive: true });
  exportAgents({ root, outputDir, skillsDir, relativeTo: project });
  const text = fs.readFileSync(path.join(outputDir, 'hicode-code-reviewer.toml'), 'utf8');
  const instruction = JSON.parse(text.split('\n').find((l) => l.startsWith('developer_instructions = ')).slice(25));
  assert.ok(instruction.includes('plugins/hicode/skills/review/SKILL.md'));
  assert.ok(!instruction.includes(project));
  assert.throws(() => exportAgents({ root, outputDir: path.join(f.dir, 'bad-out'), skillsDir: f.skillsDir, relativeTo: project }), /inside --relative-to/i);
});
