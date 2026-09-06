const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkSkillResources } = require('../check-skill-resources');

function fixture(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hicode-links-'));
  t.after(() => fs.rmSync(root, { recursive:true, force:true }));
  for (const [name,content] of Object.entries(files)) {
    const file = path.join(root,name);
    fs.mkdirSync(path.dirname(file),{recursive:true}); fs.writeFileSync(file,content);
  }
  return path.join(root,'skills');
}
test('bundled conditional references support fragments and external documentation', (t) => {
  const root=fixture(t, {'skills/demo/SKILL.md':'[guide](guide.md#scope) [web](https://example.test/doc.md) [local](#mode)', 'skills/demo/guide.md':'# scope'});
  assert.deepEqual(checkSkillResources(root).errors,[]);
  assert.equal(checkSkillResources(root).links,1);
});
test('missing transitive reference is detected beyond the Skill entrypoint', (t) => {
  const root=fixture(t, {'skills/demo/SKILL.md':'[guide](guide.md)', 'skills/demo/guide.md':'[details](missing.md)'});
  assert.match(checkSkillResources(root).errors.join('\n'),/guide.md.*missing.md/);
});
test('management-side files cannot become bundled runtime dependencies', (t) => {
  const root=fixture(t, {'skills/demo/SKILL.md':'[internal](../../docs/plan.md)', 'docs/plan.md':'exists only in source repository'});
  assert.match(checkSkillResources(root).errors.join('\n'),/outside skills/);
});
test('an absolute link inside the source tree is still not portable', (t) => {
  const root=fixture(t, {'skills/demo/SKILL.md':'', 'skills/demo/guide.md':'# guide'});
  fs.writeFileSync(path.join(root,'demo/SKILL.md'),`[guide](${path.join(root,'demo/guide.md')})`);
  assert.match(checkSkillResources(root).errors.join('\n'),/absolute resource link/);
});
test('symlink resources are not accepted as portable plugin files', (t) => {
  const root=fixture(t, {'skills/demo/SKILL.md':'[guide](guide.md)', 'outside.md':'outside'});
  fs.symlinkSync(path.join(root,'../outside.md'),path.join(root,'demo/guide.md'));
  assert.match(checkSkillResources(root).errors.join('\n'),/symlink/);
});
