"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const IGNORED_DIRS = new Set([".git", "node_modules", ".venv", "venv", "__pycache__", ".DS_Store"]);
const DISCLAIMER = "Fingerprint identifies exact file contents; it does not prove semantic correctness, test sufficiency, or approval.";

function sha256(bufferOrText) {
  return crypto.createHash("sha256").update(bufferOrText).digest("hex");
}

function runGit(root, args) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  if (result.error || result.status !== 0) return null;
  return result.stdout;
}

function collectFiles(root, inputs, guard) {
  const seen = new Map();
  const scopeInputs = [];

  function visit(absPath) {
    guard.assertNoSymlinkPath(root, absPath);
    const rel = guard.toPosix(path.relative(root, absPath));
    if (rel) {
      const sensitive = guard.isSensitiveRelativePath(rel);
      if (sensitive.blocked) {
        throw guard.createExitError(2, `Refusing sensitive file inside scope (${sensitive.matched}): ${rel}`);
      }
    }
    const stat = fs.lstatSync(absPath);
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(absPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        visit(path.join(absPath, entry.name));
      }
      return;
    }
    if (!stat.isFile()) {
      throw guard.createExitError(2, `Refusing non-regular file: ${rel || absPath}`);
    }
    if (!seen.has(rel)) {
      const content = fs.readFileSync(absPath);
      seen.set(rel, { path: rel, sha256: sha256(content), bytes: content.length });
    }
  }

  for (const raw of inputs) {
    const resolved = guard.resolveContainedPath(root, raw, { allowMissing: false, checkSensitive: true });
    const kind = fs.statSync(resolved.absolute).isDirectory() ? "dir" : "file";
    scopeInputs.push({ path: resolved.relative, kind });
    visit(resolved.absolute);
  }
  return {
    scopeInputs,
    files: [...seen.values()].sort((a, b) => a.path.localeCompare(b.path)),
  };
}

function collectGitInfo(root, files) {
  const top = runGit(root, ["rev-parse", "--is-inside-work-tree"]);
  if (!top || top.trim() !== "true") {
    return {
      is_git_repo: false,
      head: null,
      branch: null,
      worktree_diff_sha256: null,
      statusByPath: new Map(),
    };
  }
  const headOut = runGit(root, ["rev-parse", "HEAD"]);
  const branchOut = runGit(root, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const relPaths = files.map((f) => f.path);
  const statusByPath = new Map();
  let diffHash = null;

  if (relPaths.length > 0) {
    const statusOut = runGit(root, ["status", "--porcelain", "--untracked-files=all", "--", ...relPaths]) || "";
    for (const line of statusOut.split(/\r?\n/).filter(Boolean)) {
      const code = line.slice(0, 2);
      const rawPath = line.slice(3).trim();
      const target = rawPath.includes(" -> ") ? rawPath.split(" -> ").pop() : rawPath;
      const cleanPath = target.replace(/^"|"$/g, "");
      let label = "modified";
      if (code === "??") label = "untracked";
      else if (code[0] !== " " && code[1] === " ") label = "staged";
      else if (code[0] !== " " && code[1] !== " ") label = "staged+modified";
      statusByPath.set(cleanPath, label);
    }
    const staged = runGit(root, ["diff", "--cached", "--", ...relPaths]) || "";
    const unstaged = runGit(root, ["diff", "--", ...relPaths]) || "";
    if (staged || unstaged) diffHash = sha256(`STAGED:\n${staged}\nUNSTAGED:\n${unstaged}`);
  }

  return {
    is_git_repo: true,
    head: headOut ? headOut.trim() : null,
    branch: branchOut ? branchOut.trim() : null,
    worktree_diff_sha256: diffHash,
    statusByPath,
  };
}

function createStamp({ root, files, label = null }, guard) {
  if (!files || files.length === 0) {
    throw guard.createExitError(2, "stamp requires at least one --files target");
  }
  const realRoot = guard.resolveContainedPath(root, ".", { allowMissing: false, checkSensitive: false }).root;
  const { scopeInputs, files: collected } = collectFiles(realRoot, files, guard);
  const git = collectGitInfo(realRoot, collected);

  const entries = collected.map((file) => ({
    ...file,
    git_status: git.is_git_repo ? git.statusByPath.get(file.path) || "clean" : "non-git",
  }));
  const bundleSha = sha256(JSON.stringify(entries.map((e) => [e.path, e.sha256])));

  return {
    schema_version: 1,
    tool: "hicode-evidence-stamp",
    label,
    created_at: new Date().toISOString(),
    runtime: { node: process.version, platform: process.platform },
    git: {
      is_git_repo: git.is_git_repo,
      head: git.head,
      branch: git.branch,
      worktree_diff_sha256: git.worktree_diff_sha256,
      dirty_count: entries.filter((e) => e.git_status !== "clean" && e.git_status !== "non-git").length,
    },
    scope_inputs: scopeInputs,
    file_count: entries.length,
    bundle_sha256: bundleSha,
    files: entries,
    disclaimer: DISCLAIMER,
  };
}

function verifyStamp({ root, stampPath }, guard) {
  const realRoot = guard.resolveContainedPath(root, ".", { allowMissing: false, checkSensitive: false }).root;
  const resolvedStamp = path.resolve(stampPath);
  if (!fs.existsSync(resolvedStamp) || !fs.statSync(resolvedStamp).isFile()) {
    throw guard.createExitError(2, `Stamp file not found: ${stampPath}`);
  }
  let prior;
  try {
    prior = JSON.parse(fs.readFileSync(resolvedStamp, "utf8"));
  } catch (error) {
    throw guard.createExitError(2, `Invalid stamp JSON: ${error.message}`);
  }
  if (!prior || prior.schema_version !== 1 || !Array.isArray(prior.files)) {
    throw guard.createExitError(2, "Unsupported stamp schema");
  }

  const priorMap = new Map(prior.files.map((item) => [item.path, item.sha256]));
  const currentMap = new Map();
  const changed = [];
  const removed = [];
  const added = [];

  for (const item of prior.files) {
    const check = guard.resolveContainedPath(realRoot, item.path, { allowMissing: true, checkSensitive: true });
    if (!fs.existsSync(check.absolute) || !fs.statSync(check.absolute).isFile()) {
      removed.push(item.path);
      continue;
    }
    const currentHash = sha256(fs.readFileSync(check.absolute));
    currentMap.set(item.path, currentHash);
    if (currentHash !== item.sha256) changed.push(item.path);
  }

  for (const scope of prior.scope_inputs || []) {
    if (scope.kind !== "dir") continue;
    const dirResolved = guard.resolveContainedPath(realRoot, scope.path, { allowMissing: true, checkSensitive: true });
    if (!fs.existsSync(dirResolved.absolute) || !fs.statSync(dirResolved.absolute).isDirectory()) continue;
    const { files: nowFiles } = collectFiles(realRoot, [scope.path], guard);
    for (const file of nowFiles) {
      if (!priorMap.has(file.path)) added.push(file.path);
    }
  }

  const currentHead = runGit(realRoot, ["rev-parse", "HEAD"]);
  const headNow = currentHead ? currentHead.trim() : null;
  const valid = changed.length === 0 && removed.length === 0 && added.length === 0;

  return {
    schema_version: 1,
    tool: "hicode-evidence-verify",
    status: valid ? "VALID" : "STALE",
    checked_at: new Date().toISOString(),
    label: prior.label || null,
    prior_bundle_sha256: prior.bundle_sha256,
    head_changed: Boolean(prior.git?.is_git_repo && prior.git.head !== headNow),
    prior_head: prior.git?.head || null,
    current_head: headNow,
    changed: changed.sort(),
    removed: removed.sort(),
    added: [...new Set(added)].sort(),
    disclaimer: DISCLAIMER,
  };
}

function formatStampMarkdown(stamp) {
  const lines = [
    `### 证据指纹${stamp.label ? ` (${stamp.label})` : ""}`,
    "",
    `- Bundle SHA-256: \`${stamp.bundle_sha256.slice(0, 16)}\` (full: \`${stamp.bundle_sha256}\`)`,
    `- Git HEAD: \`${stamp.git.head || "N/A"}\` | 分支: \`${stamp.git.branch || "N/A"}\` | 未提交文件数: ${stamp.git.dirty_count}`,
    `- Worktree Diff SHA-256: \`${stamp.git.worktree_diff_sha256 ? stamp.git.worktree_diff_sha256.slice(0, 16) : "clean"}\``,
    `- 环境: Node \`${stamp.runtime.node}\` (${stamp.runtime.platform}) | 时间: \`${stamp.created_at}\``,
    "",
    "| 文件 | 状态 | SHA-256 (前12位) | 字节 |",
    "|---|---|---|---:|",
  ];
  for (const file of stamp.files) {
    lines.push(`| \`${file.path}\` | ${file.git_status} | \`${file.sha256.slice(0, 12)}\` | ${file.bytes} |`);
  }
  lines.push("", `> ${stamp.disclaimer}`);
  return `${lines.join("\n")}\n`;
}

function formatVerifyMarkdown(report) {
  const lines = [
    `### 证据有效性核验：\`${report.status}\``,
    "",
    `- 原 Bundle: \`${report.prior_bundle_sha256.slice(0, 16)}\` | HEAD 变化: ${report.head_changed ? "是" : "否"}`,
    `- 修改 (${report.changed.length}): ${report.changed.length ? report.changed.map((f) => `\`${f}\``).join(", ") : "无"}`,
    `- 新增 (${report.added.length}): ${report.added.length ? report.added.map((f) => `\`${f}\``).join(", ") : "无"}`,
    `- 删除 (${report.removed.length}): ${report.removed.length ? report.removed.map((f) => `\`${f}\``).join(", ") : "无"}`,
    "",
    `> ${report.disclaimer}`,
  ];
  return `${lines.join("\n")}\n`;
}

function parseEvidenceArgs(command, argv, guard) {
  const opts = { root: process.cwd(), files: [], format: "json", label: null, out: null, stamp: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length || argv[i + 1].startsWith("--")) {
        throw guard.createExitError(2, `Missing value for ${arg}`);
      }
      i += 1;
      return argv[i];
    };
    if (arg === "--root") opts.root = next();
    else if (arg === "--files") opts.files.push(...next().split(",").map((v) => v.trim()).filter(Boolean));
    else if (arg === "--label") opts.label = next();
    else if (arg === "--format") opts.format = next();
    else if (arg === "--out") opts.out = next();
    else if (arg === "--stamp") opts.stamp = next();
    else throw guard.createExitError(2, `Unknown option for ${command}: ${arg}`);
  }
  if (!["json", "markdown"].includes(opts.format)) {
    throw guard.createExitError(2, `Unsupported --format: ${opts.format}`);
  }
  return opts;
}

function runEvidenceCommand(command, argv, guard) {
  const opts = parseEvidenceArgs(command, argv, guard);
  if (command === "stamp") {
    const stamp = createStamp(opts, guard);
    const jsonText = `${JSON.stringify(stamp, null, 2)}\n`;
    if (opts.out) {
      const outPath = path.resolve(opts.out);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, jsonText, "utf8");
    }
    return {
      exitCode: 0,
      stdout: opts.format === "markdown" ? formatStampMarkdown(stamp) : jsonText,
      stderr: "",
    };
  }
  if (!opts.stamp) throw guard.createExitError(2, "verify requires --stamp <stamp.json>");
  const report = verifyStamp({ root: opts.root, stampPath: opts.stamp }, guard);
  return {
    exitCode: report.status === "VALID" ? 0 : 1,
    stdout: opts.format === "markdown" ? formatVerifyMarkdown(report) : `${JSON.stringify(report, null, 2)}\n`,
    stderr: "",
  };
}

module.exports = { createStamp, runEvidenceCommand, verifyStamp };
