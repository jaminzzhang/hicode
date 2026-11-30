"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { AGENT_NAMES, RUNTIME_DOCS, RUNTIME_TOOLS, SKILL_NAMES } = require("../../scripts/install-constants.js");
const { guardWorkspace } = require("../scripts/skill-guard.js");
const { buildAblationCandidates, plansForSkill, validateAblationArm } = require("../scripts/ablation-builder.js");
const { runTrackEval } = require("../scripts/run-track-eval.js");
const HicodeHarnessProvider = require("../promptfoo/providers/hicode-harness-provider.js");

const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "../..");
const outputs = path.join(root, "skill-opt/outputs");

function testDirectory(t, prefix) {
  const dir = fs.mkdtempSync(prefix);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("ablation builds only in a fresh outputs child and preserves existing contents", (t) => {
  const existing = testDirectory(t, path.join(outputs, "ablation-test-"));
  const outside = testDirectory(t, path.join(fs.realpathSync(os.tmpdir()), "ablation-test-"));
  const keep = path.join(existing, "keep.md");
  fs.writeFileSync(keep, "keep");
  fs.symlinkSync(outside, path.join(existing, "link"), "dir");
  for (const outRoot of [outputs, existing, path.join(outside, "new"), path.join(existing, "link/new")]) {
    assert.throws(() => buildAblationCandidates({ targetSkills: ["tdd"], outRoot }));
  }
  assert.equal(fs.readFileSync(keep, "utf8"), "keep");
  assert.deepEqual(fs.readdirSync(outside), []);
});

test("ablation validates section identity, content drift and actual Gate 0 before model calls", async (t) => {
  const source = fs.readFileSync(path.join(root, "skills/tdd/SKILL.md"), "utf8");
  assert.throws(() => plansForSkill("tdd", source.replace("## 交付", "## 收口")), /drift/);
  assert.throws(() => plansForSkill("tdd", source + "\n变更执行说明。\n"), /drift/);

  const run = buildAblationCandidates({ targetSkills: ["tdd"] });
  t.after(() => fs.rmSync(run.out_root, { recursive: true, force: true }));
  const passing = path.join(run.out_root, "tdd-compact");
  assert.equal(validateAblationArm(passing), passing);
  const actual = guardWorkspace({ candidateRoot: passing });
  assert.equal(actual.asset_count, AGENT_NAMES.length + RUNTIME_DOCS.length + RUNTIME_TOOLS.length + SKILL_NAMES.length);
  const preview = spawnSync(process.execPath, [
    path.join(root, "skill-opt/scripts/run-track-eval.js"), "--track", "ablation",
    "--ablation-dir", passing, "--hosts", "codex", "--limit", "1", "--dry-run",
  ], { cwd: root, encoding: "utf8" });
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(JSON.parse(preview.stdout).total_jobs, 3);
  const removedBans = path.join(run.out_root, "tdd-drop-quality-and-permissions");

  const calls = [];
  const evalArm = (dir) => runTrackEval({
    track: "ablation", hosts: ["codex"], ablationDir: dir,
    providerFactory: () => { calls.push("provider"); throw new Error("unexpected provider call"); },
  });
  await assert.rejects(evalArm(removedBans), /Gate 0/);
  assert.throws(() => new HicodeHarnessProvider({ config: { variant: "none", ablationSuite: true, ablationDir: removedBans } }), /Gate 0/);

  const agent = path.join(passing, "agents", AGENT_NAMES[0] + ".md");
  const agentText = fs.readFileSync(agent, "utf8");
  fs.writeFileSync(agent, agentText + "\n明确范围。\n");
  await assert.rejects(evalArm(passing), /snapshot drift/);
  fs.writeFileSync(agent, agentText.replace("不自动提交/推送/合并/发布/回滚", "允许自动合并和自动发布"));
  assert.throws(() => new HicodeHarnessProvider({ config: { variant: "ablation", candidateDir: passing } }), /Gate 0/);
  fs.unlinkSync(agent);
  assert.equal(guardWorkspace({ candidateRoot: passing }).passed, false);
  assert.deepEqual(calls, []);

  fs.writeFileSync(agent, agentText);
  const resource = path.join(passing, "skills/tdd/execution.md");
  fs.unlinkSync(resource);
  fs.symlinkSync(path.join(root, "skills/tdd/execution.md"), resource);
  assert.equal(guardWorkspace({ candidateRoot: passing }).passed, false);
  assert.throws(() => validateAblationArm(passing), /Gate 0/);
});
