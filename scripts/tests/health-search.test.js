const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const test = require("node:test");

for (const backend of ["rg", "grep"]) {
  const available = !spawnSync(backend, ["--version"]).error;
  test(backend + " scans active source files and reports only match locations", { skip: !available }, t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "hicode-health-search-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    execFileSync("git", ["init", "-q"], { cwd: root });
    fs.mkdirSync(path.join(root, "docs/runs"), { recursive: true });
    fs.writeFileSync(path.join(root, ".gitignore"), "docs/runs/\n");
    const marker = "synthetic-fixture-marker";
    for (const name of ["docs/active file.md", "docs/runs/ignored.md", "docs/runs/tracked.md", "docs/.env.fixture", "docs/.private.md", "docs/credentials.json"]) {
      fs.writeFileSync(path.join(root, name), "example\n" + marker + "\n");
    }
    execFileSync("git", ["add", "-f", "docs/runs/tracked.md"], { cwd: root });
    if (process.platform !== "win32") fs.symlinkSync("runs/ignored.md", path.join(root, "docs/linked.md"));
    const script = path.resolve(__dirname, "../health-search.js");
    const run = (pattern, target = "docs") => spawnSync(process.execPath, [script, backend, pattern, target], { cwd: root, encoding: "utf8" });
    const result = run(marker);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "docs/active file.md:2\n");
    assert.equal(result.stderr, "");
    assert.equal(run(marker, "docs/.private.md").stdout, "docs/.private.md:2\n");
    assert.equal(run(marker, "docs/.env.fixture").status, 1);
    assert.equal(run("absent-marker").status, 1);
    assert.equal(run("(").status, 2);
  });
}
