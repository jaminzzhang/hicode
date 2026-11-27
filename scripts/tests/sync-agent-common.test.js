const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { syncAgentCommon } = require('../sync-agent-common');

const repoRoot = path.resolve(__dirname, '../..');

function tempRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hicode-agent-common-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(path.join(repoRoot, 'agents'), path.join(dir, 'agents'), { recursive: true });
  fs.cpSync(path.join(repoRoot, 'docs', 'agents'), path.join(dir, 'docs', 'agents'), { recursive: true });
  return dir;
}

test('current repository agents and role template match single-source agent-common.md', () => {
  const result = syncAgentCommon({ root: repoRoot, write: false });
  assert.equal(result.checked, 9);
  assert.deepEqual(result.drifted, []);
});

test('sync detects drift in common rules and return contract, and --write restores them without touching role specifics', (t) => {
  const root = tempRepo(t);
  const reviewerPath = path.join(root, 'agents', 'code-reviewer.md');
  const templatePath = path.join(root, 'docs', 'agents', 'role-template.md');
  const originalReviewer = fs.readFileSync(reviewerPath, 'utf8');
  const originalTemplate = fs.readFileSync(templatePath, 'utf8');

  fs.writeFileSync(reviewerPath, originalReviewer.replace('禁止动作或缺口只限制依赖部分', 'DRIFTED RULE').replace('完整完成委托后返回', 'DRIFTED RETURN'));
  fs.writeFileSync(templatePath, originalTemplate.replace('遵守宿主权限', 'DRIFTED TEMPLATE'));

  const checkBefore = syncAgentCommon({ root, write: false });
  assert.deepEqual(checkBefore.drifted.sort(), ['agents/code-reviewer.md', 'docs/agents/role-template.md']);

  const synced = syncAgentCommon({ root, write: true });
  assert.equal(synced.updated, 2);
  assert.equal(fs.readFileSync(reviewerPath, 'utf8'), originalReviewer);
  assert.equal(fs.readFileSync(templatePath, 'utf8'), originalTemplate);
  assert.deepEqual(syncAgentCommon({ root, write: false }).drifted, []);
});

test('malformed agent-common markers fail clearly', (t) => {
  const root = tempRepo(t);
  fs.writeFileSync(path.join(root, 'docs', 'agents', 'agent-common.md'), '# broken\n');
  assert.throws(() => syncAgentCommon({ root, write: false }), /agent:common-rules/);
});
