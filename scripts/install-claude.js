const path = require("path");
const { spawnSync } = require("child_process");
const { MARKETPLACE_NAME, PLUGIN_NAME } = require("./install-constants");
const { die, log, quote, requireCommand } = require("./install-cli");

function runCommand(state, command, args, options = {}) {
  log(`+ ${[command, ...args].join(" ")}`);
  if (state.dryRun) return;
  const result = spawnSync(command, args, { stdio: "inherit", cwd: options.cwd || process.cwd(), shell: false });
  if (result.error || result.signal) die(`Unable to run ${command}: ${result.error?.message || result.signal}`);
  if (result.status !== 0) process.exit(result.status || 1);
}

function runCommandInDir(state, cwd, command, args) {
  log(`+ (cd ${quote(cwd)} && ${[command, ...args].join(" ")})`);
  if (state.dryRun) return;
  const result = spawnSync(command, args, { stdio: "inherit", cwd, shell: false });
  if (result.error || result.signal) die(`Unable to run ${command}: ${result.error?.message || result.signal}`);
  if (result.status !== 0) process.exit(result.status || 1);
}

function runNodeAdapter(repoRoot, args, { silentStdout = false } = {}) {
  const result = spawnSync(process.execPath, args, { cwd: repoRoot, encoding: "utf8" });
  if (result.error || result.signal) die(`Unable to run adapter ${args[0]}: ${result.error?.message || result.signal}`);
  if (!silentStdout && result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) process.exit(result.status || 1);
  return result.stdout || "";
}

function finishIdempotentUninstall(selector, status, output) {
  if (status === 0) {
    if (output) process.stdout.write(output);
    return;
  }
  if (/not found|not installed|not in installed plugins/i.test(output)) {
    if (output) process.stderr.write(output);
    log(`+ ${selector} already absent; continuing`);
    return;
  }
  if (output) process.stderr.write(output);
  process.exit(status || 1);
}

function runIdempotentUninstall(state, selector, command, args, cwd = process.cwd()) {
  log(cwd === process.cwd() ? `+ ${[command, ...args].join(" ")}` : `+ (cd ${quote(cwd)} && ${[command, ...args].join(" ")})`);
  if (state.dryRun) return;
  const result = spawnSync(command, args, { cwd, encoding: "utf8", shell: false });
  if (result.error || result.signal) die(`Unable to run ${command}: ${result.error?.message || result.signal}`);
  finishIdempotentUninstall(selector, result.status ?? 1, `${result.stdout || ""}${result.stderr || ""}`);
}

function installClaudeCode(state, repoRoot) {
  log("");
  log("Claude Code plan:");
  log(`  Marketplace root: ${repoRoot}`);
  log(`  Marketplace manifest: ${path.join(repoRoot, ".claude-plugin", "marketplace.json")}`);
  log(`  Plugin: ${PLUGIN_NAME}@${MARKETPLACE_NAME}`);
  log(`  Scope: ${state.installScope}`);
  log("  Runtime assets: skills/ declared by .claude-plugin/plugin.json; agents/ loaded from Claude Code plugin root conventions");
  log("  Shared engineering rules: skills/hi/coding-rules.md");
  log("  Skill-local documents: conditional guides and templates; lifecycle rules live in target entry");
  log("  Excluded from runtime: docs/, archive/, references/");
  log("  Action: validate manifests, register local marketplace, install plugin");

  if (state.dryRun) {
    log(`+ claude plugin validate ${quote(path.join(repoRoot, ".claude-plugin", "plugin.json"))}`);
    log(`+ claude plugin validate ${quote(path.join(repoRoot, ".claude-plugin", "marketplace.json"))}`);
    log(`+ claude plugin marketplace add ${quote(repoRoot)} --scope ${quote(state.installScope)}`);
    log(`+ claude plugin install ${quote(`${PLUGIN_NAME}@${MARKETPLACE_NAME}`)} --scope ${quote(state.installScope)}`);
    return;
  }

  requireCommand("claude");
  runCommand(state, "claude", ["plugin", "validate", path.join(repoRoot, ".claude-plugin", "plugin.json")]);
  runCommand(state, "claude", ["plugin", "validate", path.join(repoRoot, ".claude-plugin", "marketplace.json")]);
  runCommand(state, "claude", ["plugin", "marketplace", "add", repoRoot, "--scope", state.installScope]);
  runCommand(state, "claude", ["plugin", "install", `${PLUGIN_NAME}@${MARKETPLACE_NAME}`, "--scope", state.installScope]);
}

function uninstallClaudeCode(state) {
  log("");
  log("Claude Code uninstall plan:");
  log(`  Plugin: ${PLUGIN_NAME}@${MARKETPLACE_NAME}`);
  log(`  Scope: ${state.installScope}`);
  log("  Action: uninstall hicode Claude Code plugin from selected scope");

  if (state.dryRun) {
    log(`+ claude plugin uninstall ${quote(`${PLUGIN_NAME}@${MARKETPLACE_NAME}`)} --scope ${quote(state.installScope)}`);
    return;
  }

  requireCommand("claude");
  runIdempotentUninstall(state, `${PLUGIN_NAME}@${MARKETPLACE_NAME}`, "claude", [
    "plugin",
    "uninstall",
    `${PLUGIN_NAME}@${MARKETPLACE_NAME}`,
    "--scope",
    state.installScope,
  ]);
}

module.exports = {
  installClaudeCode,
  runCommand,
  runCommandInDir,
  runIdempotentUninstall,
  runNodeAdapter,
  uninstallClaudeCode,
};
