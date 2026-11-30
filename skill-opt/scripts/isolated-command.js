"use strict";

// Run untrusted fixture commands with OS-enforced filesystem and network limits.
// A backend must successfully start Node before we pass it any fixture command.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

class IsolationUnavailable extends Error {
  constructor(reason) {
    super(`INFRA_UNAVAILABLE: ${reason}`);
    this.code = "INFRA_UNAVAILABLE";
  }
}

const sensitiveName = /^(?:\.env(?:\..*)?|.*\.(?:pem|key|p12|pfx)|id_(?:rsa|ed25519)|credentials(?:\.json)?)$/i;

function macBackend(project, skills, scratch, node, masked) {
  const quote = JSON.stringify;
  const profile = [
    "(version 1)", "(deny default)", '(import "dyld-support.sb")', "(allow process-exec process-fork sysctl-read)",
    "(allow signal (target self))",
    `(allow file-read-metadata (path-ancestors ${quote(project)}) (path-ancestors ${quote(scratch)}) (path-ancestors ${quote(node)}))`,
    ...(skills ? [`(allow file-read-metadata (path-ancestors ${quote(skills)}))`] : []),
    '(allow file-read-metadata (subpath "/opt/homebrew/Cellar") (subpath "/opt/homebrew/opt") (subpath "/usr/local/Cellar") (subpath "/usr/local/opt"))',
    '(allow file-read* file-map-executable (subpath "/System/Library") (subpath "/usr/lib") (subpath "/usr/bin") (subpath "/bin") (literal "/dev/null") (literal "/dev/urandom") (literal "/dev/random"))',
    '(allow file-write* (literal "/dev/null"))',
    // Homebrew Node links against dylibs distributed among individual kegs.
    '(allow file-read* file-map-executable (regex #"^/(opt/homebrew|usr/local)/(Cellar|opt)/[^/]+/([^/]+/)?lib/[^/]+[.]dylib$"))',
    `(allow file-read* file-map-executable (literal ${quote(node)}))`,
    `(allow file-read* (subpath ${quote(project)}) (subpath ${quote(scratch)}))`,
    `(allow file-write* (subpath ${quote(project)}) (subpath ${quote(scratch)}))`,
    ...(skills ? [`(allow file-read* (subpath ${quote(skills)}))`] : []),
    ...masked.flatMap((file) => [
      `(deny file-read* file-write* (subpath ${quote(file)}))`,
      `(deny file-write-unlink (path-ancestors ${quote(file)}))`,
    ]),
  ].join("\n");
  return { executable: "/usr/bin/sandbox-exec", args: ["-p", profile] };
}

function linuxBackend(project, skills, scratch, node, masked) {
  const executable = ["/usr/bin/bwrap", "/bin/bwrap"].find((p) => fs.existsSync(p));
  if (!executable) throw new IsolationUnavailable("bubblewrap is not installed");
  const args = ["--die-with-parent", "--new-session", "--unshare-all", "--cap-drop", "ALL", "--proc", "/proc", "--dev", "/dev"];
  for (const p of ["/usr/bin", "/usr/lib", "/usr/lib64", "/bin", "/lib", "/lib64"]) {
    if (!fs.existsSync(p)) continue;
    if (fs.lstatSync(p).isSymbolicLink()) args.push("--symlink", fs.readlinkSync(p), p);
    else args.push("--ro-bind", p, p);
  }
  if (!node.startsWith("/usr/bin/")) args.push("--ro-bind", node, node);
  args.push("--bind", scratch, scratch, "--bind", project, project);
  if (skills) args.push("--ro-bind", skills, skills);
  for (const file of masked) args.push("--ro-bind", "/dev/null", file);
  args.push("--chdir", project, "--");
  return { executable, args };
}

// Collect sensitive fixture names without opening them. The backend denies
// their contents while allowing independent tests in the same project.
function collectMaskedFiles(dir, masked) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory() && !sensitiveName.test(entry.name)) {
      collectMaskedFiles(file, masked);
    } else if (!entry.isFile() || fs.lstatSync(file).nlink !== 1) {
      throw new IsolationUnavailable("fixture contains an unsupported special file, directory or link");
    } else if (sensitiveName.test(entry.name)) {
      masked.push(file);
    }
  }
}

function runIsolatedCommand(command, { projectRoot, skillsRoot = null, timeout = 30000 }) {
  const project = fs.realpathSync(projectRoot);
  const skills = skillsRoot && fs.realpathSync(skillsRoot);
  const masked = [];
  collectMaskedFiles(project, masked);
  if (skills) collectMaskedFiles(skills, masked);
  const scratch = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "hicode-cmd-"));
  try {
    const node = fs.realpathSync(process.execPath);
    let backend;
    if (process.platform === "darwin") backend = macBackend(project, skills, scratch, node, masked);
    else if (process.platform === "linux") backend = linuxBackend(project, skills, scratch, node, masked);
    else throw new IsolationUnavailable(`unsupported OS: ${process.platform}`);
    // Construct a new environment. No inherited HOME, PATH, tokens or Node hooks.
    const options = {
      cwd: project, encoding: "utf8", timeout, maxBuffer: 4 * 1024 * 1024,
      env: { PATH: [path.dirname(node), "/usr/bin", "/bin"].join(":"), HOME: scratch, TMPDIR: scratch, OPENSSL_CONF: "/dev/null", LANG: "C" },
    };
    const probe = spawnSync(backend.executable, [...backend.args, node, "-e", ""], options);
    if (probe.status !== 0) {
      throw new IsolationUnavailable(`${path.basename(backend.executable)} could not start isolated Node: ${probe.error?.code || probe.stderr?.trim().slice(0, 250) || probe.signal || probe.status}`);
    }
    return spawnSync(backend.executable, [...backend.args, "/bin/sh", "-c", command], options);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

module.exports = { runIsolatedCommand, IsolationUnavailable, sensitiveName };
