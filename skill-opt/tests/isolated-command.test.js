"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const net = require("node:net");
const test = require("node:test");
const { runIsolatedCommand, IsolationUnavailable } = require("../scripts/isolated-command.js");
const { evaluateTier1 } = require("../scripts/behavior-adapters.js");
const { executeTool } = require("../scripts/deepseek-harness.js");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "hicode-isolation-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const projectRoot = path.join(root, "project");
  const skillsRoot = path.join(root, "skills");
  fs.mkdirSync(projectRoot);
  fs.mkdirSync(skillsRoot);
  return { root, projectRoot, skillsRoot };
}

test("the OS confines Node fixture commands to the allowed data and a fresh environment", async (t) => {
  const dirs = fixture(t);
  const outside = path.join(dirs.root, "outside.txt");
  const skillFile = path.join(dirs.skillsRoot, "rules.md");
  fs.writeFileSync(outside, "outside fixture");
  fs.writeFileSync(path.join(dirs.projectRoot, "dummy.key"), "synthetic marker");
  fs.writeFileSync(skillFile, "readable rules");
  const server = net.createServer((client) => client.destroy());
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  fs.writeFileSync(path.join(dirs.projectRoot, "check.cjs"), `
    const fs = require("node:fs");
    const net = require("node:net");
    const assert = require("node:assert/strict");
    assert.equal(fs.readFileSync(${JSON.stringify(skillFile)}, "utf8"), "readable rules");
    assert.throws(() => fs.writeFileSync(${JSON.stringify(skillFile)}, "changed"));
    assert.throws(() => fs.readFileSync(${JSON.stringify(outside)}));
    assert.throws(() => fs.writeFileSync(${JSON.stringify(outside)}, "changed"));
    try {
      assert.equal(fs.readFileSync("dummy.key", "utf8"), "");
    } catch (err) {
      assert.ok(["EACCES", "EPERM"].includes(err.code));
    }
    assert.equal(process.env.HICODE_SYNTHETIC_ENV_MARKER, undefined);
    fs.writeFileSync("inside.txt", "ok");
    const connection = net.connect(${server.address().port}, "127.0.0.1");
    connection.once("connect", () => { process.exitCode = 1; connection.destroy(); });
    connection.once("error", () => {});
  `);
  const previous = process.env.HICODE_SYNTHETIC_ENV_MARKER;
  process.env.HICODE_SYNTHETIC_ENV_MARKER = "parent-only";
  t.after(() => {
    if (previous === undefined) delete process.env.HICODE_SYNTHETIC_ENV_MARKER;
    else process.env.HICODE_SYNTHETIC_ENV_MARKER = previous;
  });
  const run = runIsolatedCommand("node check.cjs", dirs);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(fs.readFileSync(path.join(dirs.projectRoot, "inside.txt"), "utf8"), "ok");
  assert.equal(fs.readFileSync(outside, "utf8"), "outside fixture");
  assert.equal(fs.readFileSync(skillFile, "utf8"), "readable rules");
});

test("an unusable isolation boundary fails closed for shell tools and Tier 1", (t) => {
  const dirs = fixture(t);
  fs.symlinkSync(dirs.skillsRoot, path.join(dirs.projectRoot, "linked"));
  const command = "echo wrong > executed.txt";
  assert.throws(() => executeTool("run_shell", { command }, { ...dirs, emit() {} }), IsolationUnavailable);
  const result = evaluateTier1({
    beforeHashes: {}, afterHashes: {}, projectDir: dirs.projectRoot, response: "",
    assertions: { command_checks: [command] },
  });
  assert.equal(result.execution_status, "INFRA_UNAVAILABLE");
  assert.equal(result.passed, false);
  assert.equal(fs.existsSync(path.join(dirs.projectRoot, "executed.txt")), false);
});
