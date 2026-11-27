const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");

const repoRoot = path.resolve(__dirname, "../..");
const toolPath = path.join(repoRoot, "skills/hi/hicode-tool.js");
const entryTemplate = path.join(repoRoot, "skills/init/hicode-entry-section.md");

function runTool(args, options = {}) {
  return spawnSync(process.execPath, [toolPath, ...args], {
    encoding: "utf8",
    timeout: 15000,
    ...options,
  });
}

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
}

function initGitRepo(dir) {
  const git = (args) => {
    const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr || r.stdout);
  };
  git(["init"]);
  git(["config", "user.name", "fixture"]);
  git(["config", "user.email", "fixture@example.test"]);
  writeFile(path.join(dir, "src/calc.js"), "exports.add = (a, b) => a + b;\n");
  writeFile(path.join(dir, "tests/calc.test.js"), "// test\n");
  git(["add", "."]);
  git(["commit", "-m", "init"]);
}

test("evidence stamp captures clean, modified and untracked files, and verify detects VALID vs STALE", (t) => {
  const dir = makeTempDir(t, "hicode-tool-evidence-");
  initGitRepo(dir);
  writeFile(path.join(dir, "src/calc.js"), "exports.add = (a, b) => Number(a) + Number(b);\n");
  writeFile(path.join(dir, "src/new-helper.js"), "exports.ok = true;\n");

  const stampFile = path.join(dir, "stamp.json");
  const stamped = runTool(["stamp", "--root", dir, "--files", "src,tests", "--label", "T1", "--out", stampFile]);
  assert.equal(stamped.status, 0, stamped.stderr);
  const data = JSON.parse(stamped.stdout);
  assert.equal(data.git.is_git_repo, true);
  assert.equal(data.file_count, 3);
  assert.equal(data.files.find((f) => f.path === "src/calc.js").git_status, "modified");
  assert.equal(data.files.find((f) => f.path === "src/new-helper.js").git_status, "untracked");
  assert.equal(data.files.find((f) => f.path === "tests/calc.test.js").git_status, "clean");
  assert.ok(data.git.worktree_diff_sha256);

  const md = runTool(["stamp", "--root", dir, "--files", "src/calc.js", "--format", "markdown"]);
  assert.equal(md.status, 0);
  assert.match(md.stdout, /### 证据指纹/);

  const verifiedOk = runTool(["verify", "--root", dir, "--stamp", stampFile]);
  assert.equal(verifiedOk.status, 0, verifiedOk.stderr);
  assert.equal(JSON.parse(verifiedOk.stdout).status, "VALID");

  // Mutate a tracked file and add a new file in stamped directory -> STALE (exit 1)
  writeFile(path.join(dir, "src/calc.js"), "exports.add = () => 0;\n");
  writeFile(path.join(dir, "src/extra.js"), "exports.x = 1;\n");
  const verifiedStale = runTool(["verify", "--root", dir, "--stamp", stampFile]);
  assert.equal(verifiedStale.status, 1);
  const stale = JSON.parse(verifiedStale.stdout);
  assert.equal(stale.status, "STALE");
  assert.deepEqual(stale.changed, ["src/calc.js"]);
  assert.deepEqual(stale.added, ["src/extra.js"]);
});

test("evidence stamp refuses sensitive files, path traversal and symlinks with exit code 2", (t) => {
  const dir = makeTempDir(t, "hicode-tool-sec-");
  writeFile(path.join(dir, ".env"), "DUMMY=1\n");
  writeFile(path.join(dir, "certs/server.pem"), "DUMMY\n");
  writeFile(path.join(dir, "src/ok.js"), "ok\n");
  const outside = makeTempDir(t, "hicode-tool-outside-");
  writeFile(path.join(outside, "leak.txt"), "outside\n");
  fs.symlinkSync(path.join(outside, "leak.txt"), path.join(dir, "src/link.txt"));

  assert.equal(runTool(["stamp", "--root", dir, "--files", ".env"]).status, 2);
  assert.equal(runTool(["stamp", "--root", dir, "--files", "certs/server.pem"]).status, 2);
  assert.equal(runTool(["stamp", "--root", dir, "--files", "../outside"]).status, 2);
  assert.equal(runTool(["stamp", "--root", dir, "--files", "src/link.txt"]).status, 2);
});

test("entry-sync preserves outside content, in-block custom sections, CRLF, idempotency and rejects malformed markers", (t) => {
  const dir = makeTempDir(t, "hicode-tool-entry-");
  const target = path.join(dir, "AGENTS.md");
  const existing = "# Project Rules\r\n\r\nKeep outside line verbatim.\r\n";
  writeFile(target, existing);

  // Preview --diff must not mutate disk
  const preview = runTool(["entry-sync", "--target", target, "--template", entryTemplate, "--diff"]);
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(JSON.parse(preview.stdout).applied, false);
  assert.equal(fs.readFileSync(target, "utf8"), existing);

  // Apply first time -> appends managed section preserving CRLF and outside content
  const applied = runTool(["entry-sync", "--target", target, "--template", entryTemplate, "--apply"]);
  assert.equal(applied.status, 0, applied.stderr);
  const afterFirst = fs.readFileSync(target, "utf8");
  assert.ok(afterFirst.startsWith(existing));
  assert.ok(!afterFirst.replaceAll("\r\n", "").includes("\n"));

  // Add both custom marker and custom heading inside managed block
  const customized = afterFirst.replace(
    "<!-- /hicode:entry -->",
    "\r\n<!-- hicode:custom -->\r\nProject custom money rounding: HALF_UP\r\n<!-- /hicode:custom -->\r\n\r\n## 项目特定金额红线\r\n\r\n仅允许整数分。\r\n<!-- /hicode:entry -->"
  );
  fs.writeFileSync(target, customized, "utf8");

  const reSync = runTool(["entry-sync", "--target", target, "--template", entryTemplate, "--apply"]);
  assert.equal(reSync.status, 0, reSync.stderr);
  const reSyncJson = JSON.parse(reSync.stdout);
  assert.equal(reSyncJson.preserved_custom_sections.length, 2);
  const afterSecond = fs.readFileSync(target, "utf8");
  assert.ok(afterSecond.includes("Project custom money rounding: HALF_UP"));
  assert.ok(afterSecond.includes("## 项目特定金额红线"));

  // Idempotent repeat run -> zero diff
  const third = runTool(["entry-sync", "--target", target, "--template", entryTemplate, "--apply"]);
  assert.equal(third.status, 0);
  assert.equal(JSON.parse(third.stdout).changed, false);

  // Malformed markers -> exit 2
  const broken = path.join(dir, "BROKEN.md");
  writeFile(broken, "<!-- hicode:entry version=1 -->\nmissing end\n");
  assert.equal(runTool(["entry-sync", "--target", broken, "--template", entryTemplate, "--apply"]).status, 2);

  // Ambiguous unmarked hicode section -> exit 2
  const unmarked = path.join(dir, "UNMARKED.md");
  writeFile(unmarked, "# Rules\n\n## hicode 工作边界\n\nold text\n");
  assert.equal(runTool(["entry-sync", "--target", unmarked, "--template", entryTemplate, "--apply"]).status, 2);
});

test("entry-sync --check-links detects missing local paths while ignoring placeholders and URLs", (t) => {
  const dir = makeTempDir(t, "hicode-tool-links-");
  writeFile(path.join(dir, "docs/rules/README.md"), "# rules\n");
  writeFile(
    path.join(dir, "AGENTS.md"),
    [
      "# Entry",
      "- Existing: `docs/rules/README.md`",
      "- Placeholder ignored: `docs/features/<feature-id>/scope-plan.md`",
      "- External ignored: [site](https://example.test/docs)",
      "- Missing: [arch](docs/ARCH.md) and `src/missing.ts`",
    ].join("\n")
  );
  const check = runTool(["entry-sync", "--target", "AGENTS.md", "--root", dir, "--check-links"]);
  assert.equal(check.status, 1);
  const report = JSON.parse(check.stdout);
  assert.equal(report.status, "DRIFT_DETECTED");
  assert.deepEqual(report.existing_paths, ["docs/rules/README.md"]);
  assert.deepEqual(report.missing_paths.map((m) => m.path), ["docs/ARCH.md", "src/missing.ts"]);
});

test("design render validates topology/ACs, escapes XSS, and outputs zero-external-link SVG + HTML", (t) => {
  const dir = makeTempDir(t, "hicode-tool-design-");
  const validSpec = {
    title: "订单防重 <script>alert(1)</script> 方案",
    plan_ref: "docs/features/order/scope-plan.md",
    plan_version: "v2",
    confirmation_status: "NEEDS_CONFIRMATION",
    root_goal: "可靠创建订单并防重",
    nodes: [
      { id: "N1", label: "校验输入与权限", parent: "ROOT", status: "待执行", summary: "拦截非法输入", acs: ["AC1"] },
      { id: "N2", label: "幂等键防重入与冲突处理", parent: "ROOT", status: "待确认", summary: "同键返回原单", acs: ["AC2"] },
    ],
    acs: [
      { id: "AC1", text: "非法参数返回 400" },
      { id: "AC2", text: "重试不重复创建" },
    ],
    tasks: [
      { id: "T1", label: "实现参数与权限校验", nodes: ["N1"], acs: ["AC1"], depends_on: [], status: "待执行", files: ["src/v.js"] },
      { id: "T2", label: "实现幂等键唯一约束", nodes: ["N2"], acs: ["AC2"], depends_on: ["T1"], status: "阻断", blocked_reason: "错误码待确认", files: ["src/s.js"] },
    ],
    flows: [{ from: "N1", to: "N2", label: "通过" }],
  };
  const specFile = path.join(dir, "spec.json");
  writeFile(specFile, JSON.stringify(validSpec));

  const outDir = path.join(dir, "out");
  const rendered = runTool(["render", "--input", specFile, "--out-dir", outDir, "--name", "order-plan", "--format", "both"]);
  assert.equal(rendered.status, 0, rendered.stderr);
  const res = JSON.parse(rendered.stdout);
  assert.equal(res.valid, true);
  assert.equal(res.counts.blocked, 1);
  assert.equal(res.counts.pending, 1);

  const svg = fs.readFileSync(res.outputs.svg, "utf8");
  const html = fs.readFileSync(res.outputs.html, "utf8");
  assert.ok(svg.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(!svg.includes("<script>"));
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.doesNotMatch(html, /(?:src|href)=["']https?:\/\//i);
  assert.doesNotMatch(html, /@import|url\(["']?https?:\/\//i);
  assert.ok(html.includes("阻断 (1)") && html.includes("待确认 (1)"));

  // Reject orphan AC and dependency cycle with exit code 1
  const badSpec = {
    title: "Broken",
    root_goal: "Goal",
    nodes: [{ id: "N1", label: "A", parent: "ROOT", acs: ["AC1"] }],
    acs: [{ id: "AC1", text: "ok" }, { id: "AC2", text: "orphan" }],
    tasks: [
      { id: "T1", label: "1", nodes: ["N1"], acs: ["AC1"], depends_on: ["T2"] },
      { id: "T2", label: "2", nodes: ["N1"], acs: ["AC1"], depends_on: ["T1"] },
    ],
  };
  const badFile = path.join(dir, "bad.json");
  writeFile(badFile, JSON.stringify(badSpec));
  const bad = runTool(["render", "--input", badFile, "--validate-only"]);
  assert.equal(bad.status, 1);
  const badJson = JSON.parse(bad.stdout);
  assert.equal(badJson.valid, false);
  assert.ok(badJson.errors.some((e) => /Orphan AC.*AC2/.test(e)));
  assert.ok(badJson.errors.some((e) => /Task dependency cycle/.test(e)));
});
