#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

const SENSITIVE_PATH = /(?:^|\/)(?:\.env(?:[./]|$)|\.(?:ssh|aws)\/|(?:credentials?|secrets?)(?:[./]|$)|id_(?:rsa|ecdsa|ed25519|dsa)$)|\.(?:env|pem|key|p12|pfx)$/i;

function gitFiles(options, targets) {
  const output = execFileSync("git", ["ls-files", "-z", "--exclude-standard", ...options, "--", ...targets], { encoding: "utf8" });
  return new Set(output.split("\0").filter(Boolean));
}

function search(backend, pattern, targets) {
  const args = {
    rg: ["--no-config", "--color=never", "--no-filename", "-n", "-o"],
    grep: ["-nhIEo"],
  }[backend];
  if (!args || !pattern || !targets.length) throw new Error("Expected a search backend, pattern and paths");
  for (const target of targets) {
    if (!fs.existsSync(target)) throw new Error("Missing search path: " + target);
  }

  const root = fs.realpathSync(".");
  const explicitPaths = new Set(targets.map(target => path.normalize(target).split(path.sep).join("/")));
  const candidates = gitFiles(["--cached", "--others"], targets);
  // --exclude-standard filters untracked files. An ignored file can also have been force-added.
  const ignored = gitFiles(["--cached", "--ignored"], targets);
  let found = false;
  for (const file of candidates) {
    if (ignored.has(file) || SENSITIVE_PATH.test(file)) continue;
    if (/(?:^|\/)\./.test(file) && !explicitPaths.has(file)) continue;
    if (!fs.existsSync(file) || fs.realpathSync(file) !== path.join(root, file) || !fs.statSync(file).isFile()) continue;
    const result = spawnSync(backend, [...args, "-e", pattern, "--", file], { encoding: "utf8" });
    if (result.status === 1) continue;
    if (result.error || result.status !== 0) throw new Error("Search failed for " + file);
    found = true;
    // Print locations only. A match in seed data or documentation can contain a credential.
    const lines = new Set(Array.from(result.stdout.matchAll(/^(\d+):/gm), match => match[1]));
    for (const line of lines) process.stdout.write(file + ":" + line + "\n");
  }
  return found ? 0 : 1;
}

try {
  process.exitCode = search(process.argv[2], process.argv[3], process.argv.slice(4));
} catch (error) {
  process.stderr.write(error.message + "\n");
  process.exitCode = 2;
}
