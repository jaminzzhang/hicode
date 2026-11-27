#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const SENSITIVE_NAME_PATTERNS = [
  /^\.env(?:\..+)?$/i,
  /\.(?:pem|key|p12|pfx|jks|keystore|crt\.key)$/i,
  /^id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?$/i,
  /^(?:\.npmrc|\.netrc|\.pypirc|kubeconfig)$/i,
  /^(?:credentials|secrets?|service[-_]?account[^/]*)\.(?:json|ya?ml|toml|ini|conf|txt)$/i,
  /secret.*key|private.*key|prod(?:uction)?[-_.](?:env|secret|cred|config)/i,
];

function createExitError(code, message) {
  const err = new Error(message);
  err.exitCode = code;
  return err;
}

function toPosix(relPath) {
  return relPath.split(path.sep).join("/");
}

function isSensitiveRelativePath(relPath) {
  const normalized = toPosix(String(relPath || "")).replace(/^\/+/, "");
  const segments = normalized.split("/").filter(Boolean);
  for (const segment of segments) {
    if (SENSITIVE_NAME_PATTERNS.some((pattern) => pattern.test(segment))) {
      return { blocked: true, matched: segment };
    }
  }
  if (SENSITIVE_NAME_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return { blocked: true, matched: normalized };
  }
  return { blocked: false, matched: null };
}

function assertNoSymlinkPath(baseDir, targetPath) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedBase, resolvedTarget);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw createExitError(2, `Path escapes allowed root: ${targetPath}`);
  }
  let cursor = resolvedBase;
  if (fs.existsSync(cursor) && fs.lstatSync(cursor).isSymbolicLink()) {
    throw createExitError(2, `Refusing symlink root: ${cursor}`);
  }
  for (const part of rel ? rel.split(path.sep) : []) {
    cursor = path.join(cursor, part);
    try {
      if (fs.lstatSync(cursor).isSymbolicLink()) {
        throw createExitError(2, `Refusing symlink path: ${cursor}`);
      }
    } catch (error) {
      if (error.code === "ENOENT") break;
      throw error;
    }
  }
}

function resolveContainedPath(rootDir, inputPath, { allowMissing = false, checkSensitive = true } = {}) {
  const resolvedRoot = path.resolve(rootDir);
  if (!fs.existsSync(resolvedRoot) || !fs.statSync(resolvedRoot).isDirectory()) {
    throw createExitError(2, `Root directory does not exist: ${resolvedRoot}`);
  }
  if (fs.lstatSync(resolvedRoot).isSymbolicLink()) {
    throw createExitError(2, `Refusing symlink root directory: ${resolvedRoot}`);
  }
  const realRoot = fs.realpathSync(resolvedRoot);
  const candidate = path.isAbsolute(inputPath)
    ? path.resolve(inputPath)
    : path.resolve(realRoot, inputPath);

  assertNoSymlinkPath(realRoot, candidate);
  const rel = toPosix(path.relative(realRoot, candidate));
  if (checkSensitive) {
    const check = isSensitiveRelativePath(rel || path.basename(candidate));
    if (check.blocked) {
      throw createExitError(2, `Refusing sensitive path (${check.matched}): ${rel || inputPath}`);
    }
  }
  if (!allowMissing && !fs.existsSync(candidate)) {
    throw createExitError(2, `Target path does not exist: ${inputPath}`);
  }
  return { root: realRoot, absolute: candidate, relative: rel || "." };
}

function usage() {
  return [
    "hicode-tool: bounded deterministic micro-tools (Node.js 18+ built-ins only)",
    "",
    "Usage:",
    "  node hicode-tool.js stamp --root <dir> --files <p1,p2> [--label <id>] [--format json|markdown] [--out <file>]",
    "  node hicode-tool.js verify --root <dir> --stamp <stamp.json> [--format json|markdown]",
    "  node hicode-tool.js entry-sync --target <AGENTS.md> --template <hicode-entry-section.md> [--diff|--apply] [--format json|markdown]",
    "  node hicode-tool.js entry-sync --target <AGENTS.md> --root <dir> --check-links [--format json|markdown]",
    "  node hicode-tool.js render --input <spec.json|-> [--out-dir <dir>] [--name <base>] [--format svg|html|both] [--validate-only]",
    "",
    "Exit codes: 0=ok, 1=validation/stale/drift failure, 2=usage or safety boundary rejection.",
  ].join("\n");
}

function runCli(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === "-h" || command === "--help") {
    return { exitCode: 0, stdout: `${usage()}\n`, stderr: "" };
  }
  const guard = { assertNoSymlinkPath, createExitError, isSensitiveRelativePath, resolveContainedPath, toPosix };
  try {
    if (command === "stamp" || command === "verify") {
      const { runEvidenceCommand } = require("./tool-evidence");
      return runEvidenceCommand(command, rest, guard);
    }
    if (command === "entry-sync") {
      const { runEntryCommand } = require("./tool-entry");
      return runEntryCommand(rest, guard);
    }
    if (command === "render") {
      const { runDesignCommand } = require("./tool-design");
      return runDesignCommand(rest, guard);
    }
    throw createExitError(2, `Unknown subcommand: ${command}\n\n${usage()}`);
  } catch (error) {
    const code = Number.isInteger(error?.exitCode) ? error.exitCode : 2;
    return { exitCode: code, stdout: "", stderr: `Error: ${error.message || String(error)}\n` };
  }
}

if (require.main === module) {
  const result = runCli(process.argv.slice(2));
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exitCode = result.exitCode;
}

module.exports = {
  assertNoSymlinkPath,
  createExitError,
  isSensitiveRelativePath,
  resolveContainedPath,
  runCli,
  toPosix,
};
