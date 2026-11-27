#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const {
  AGENT_NAMES,
  PLUGIN_NAME,
  RUNTIME_DOCS,
  RUNTIME_TOOLS,
  SKILL_NAMES,
} = require("./install-constants");
const {
  confirm,
  createInitialState,
  die,
  hostPlatformLabel,
  log,
  parseArgs,
  requireCommand,
  requireDir,
  requireFile,
  selectPlatforms,
  validateCodexScope,
  validateOpenCodeScope,
  validateScope,
} = require("./install-cli");
const {
  installClaudeCode,
  runNodeAdapter,
  uninstallClaudeCode,
} = require("./install-claude");
const {
  installOpenCode,
  uninstallOpenCode,
} = require("./install-opencode");
const {
  codexTargets,
  installCodex,
  uninstallCodex,
} = require("./install-codex");
const {
  checkMossInstallation,
  installMoss,
  preflightMoss,
  uninstallMoss,
} = require("./install-moss");

if (Number(process.versions.node.split(".")[0]) < 18) {
  process.stderr.write("Error: hicode requires Node.js 18 or later.\n");
  process.exit(1);
}

process.stdout.on("error", (error) => {
  // A closed log consumer does not cancel an installation or change its exit code.
  if (error.code !== "EPIPE") throw error;
});

const repoRoot = path.resolve(__dirname, "..");
const state = createInitialState();

function validatePluginAssets() {
  requireDir(path.join(repoRoot, ".claude-plugin"), "Missing Claude plugin manifest directory");
  requireFile(path.join(repoRoot, ".claude-plugin", "plugin.json"), "Missing Claude plugin manifest");
  requireFile(path.join(repoRoot, ".claude-plugin", "marketplace.json"), "Missing Claude marketplace manifest");
  requireDir(path.join(repoRoot, ".codex-plugin"), "Missing Codex plugin manifest directory");
  requireFile(path.join(repoRoot, ".codex-plugin", "plugin.json"), "Missing Codex plugin manifest");
  requireFile(path.join(repoRoot, "scripts", "install-opencode.js"), "Missing OpenCode installer adapter");
  requireFile(path.join(repoRoot, "scripts", "install-codex.js"), "Missing Codex installer adapter");

  for (const skill of SKILL_NAMES) {
    requireFile(path.join(repoRoot, "skills", skill, "SKILL.md"), "Missing skill entry");
  }
  for (const runtimeDoc of RUNTIME_DOCS) {
    requireFile(path.join(repoRoot, runtimeDoc), "Missing skill-local runtime document");
  }
  for (const runtimeTool of RUNTIME_TOOLS) {
    requireFile(path.join(repoRoot, runtimeTool), "Missing bounded micro-tool module");
  }
  for (const agent of AGENT_NAMES) {
    requireFile(path.join(repoRoot, "agents", `${agent}.md`), "Missing agent entry");
  }
}

function validateInstallBoundary() {
  const pattern = /("\.\/docs\/?|"docs\/"|"\.\/archive\/?|"archive\/"|"references\/)/;
  for (const manifest of [
    path.join(repoRoot, ".claude-plugin", "plugin.json"),
    path.join(repoRoot, ".codex-plugin", "plugin.json"),
  ]) {
    if (pattern.test(fs.readFileSync(manifest, "utf8"))) {
      die(`Plugin manifest must not expose repository docs, archive, or references as runtime assets: ${manifest}`);
    }
  }
}

function runPlatform(enabled, installFn, uninstallFn) {
  if (!enabled) return;
  if (state.uninstall) uninstallFn();
  else installFn();
}

function preflight() {
  if (!state.uninstall) {
    validatePluginAssets();
    validateInstallBoundary();
  }
  if (state.installOpenCode && state.openCodeScope === "project") {
    requireDir(state.openCodeProjectDir, "OpenCode project directory must exist");
  }
  if (state.installCodex && state.codexScope === "project") {
    requireDir(state.codexProjectDir, "Codex project directory must exist");
  }
  if (state.installCodex) {
    const target = codexTargets(state);
    runNodeAdapter(repoRoot, [
      path.join(repoRoot, "scripts", "install-codex.js"),
      state.uninstall ? "check-uninstall" : "check",
      repoRoot,
      target.pluginTarget,
      target.marketplacePath,
      target.marketplaceDefaultName,
      target.marketplaceDisplayName,
      PLUGIN_NAME,
    ]);
  }
  if (state.dryRun) return;
  if (state.installClaude) requireCommand("claude");
  if (state.installCodex && process.env[state.uninstall ? "HICODE_CODEX_SKIP_REMOVE" : "HICODE_CODEX_SKIP_ADD"] !== "1") {
    requireCommand("codex");
  }
  if (state.installMoss) preflightMoss(state);
}

async function main() {
  parseArgs(process.argv.slice(2), state);
  validateScope(state);
  validateOpenCodeScope(state);
  validateCodexScope(state);
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(state.mossAgentId)) {
    die("Invalid --moss-agent-id: use letters, digits, underscores or hyphens.");
  }
  for (const key of ["openCodeConfigDir", "openCodeProjectDir", "codexProjectDir", "codexUserMarketplacePath", "codexUserPluginRoot"]) {
    state[key] = path.resolve(state[key]);
  }
  if (state.check && (state.uninstall || state.dryRun || state.installClaude || state.installOpenCode || state.installCodex)) {
    die("--check is a Moss-only read operation; do not combine it with --uninstall, --dry-run or other platforms.");
  }
  if (state.check) {
    checkMossInstallation(state.mossAgentId);
    return;
  }
  if (!state.installClaude && !state.installOpenCode && !state.installCodex && !state.installMoss) {
    if (state.yes) state.installClaude = true;
    else await selectPlatforms(state);
  }

  preflight();

  log("hicode Coding Agent installer");
  log(`Mode: ${state.uninstall ? "uninstall" : "install"}`);
  log(`Host platform: ${hostPlatformLabel()}`);
  log(`Dry run: ${state.dryRun ? 1 : 0}`);
  log(`Claude Code: ${state.installClaude ? 1 : 0}`);
  log(`Claude Code scope: ${state.installScope}`);
  log(`OpenCode: ${state.installOpenCode ? 1 : 0}`);
  log(`OpenCode scope: ${state.openCodeScope}`);
  log(`OpenCode config dir: ${state.openCodeConfigDir}`);
  log(`OpenCode project dir: ${state.openCodeProjectDir}`);
  log(`Codex: ${state.installCodex ? 1 : 0}`);
  log(`Codex scope: ${state.codexScope}`);
  log(`Codex user marketplace: ${state.codexUserMarketplacePath}`);
  log(`Codex user plugin root: ${state.codexUserPluginRoot}`);
  log(`Codex project dir: ${state.codexProjectDir}`);
  log(`Moss: ${state.installMoss ? 1 : 0}`);
  log(`Moss agent ID: ${state.mossAgentId}`);
  log("");
  log("This installer exposes only Claude Code/Codex plugin runtime assets or transformed OpenCode/Moss runtime assets.");
  log("This installer will not install repository docs/archive as runtime assets.");
  log("This installer will not scan code, generate CLAUDE.md, generate AGENTS.md, or create .hicode/.");

  await confirm(state);

  runPlatform(state.installClaude, () => installClaudeCode(state, repoRoot), () => uninstallClaudeCode(state));
  runPlatform(state.installOpenCode, () => installOpenCode(state, repoRoot), () => uninstallOpenCode(state, repoRoot));
  runPlatform(state.installCodex, () => installCodex(state, repoRoot), () => uninstallCodex(state, repoRoot));
  runPlatform(state.installMoss, () => installMoss(state, repoRoot), () => uninstallMoss(state));

  log("");
  if (state.dryRun) log("Dry run complete. No files or user configuration were changed.");
  else if (state.uninstall) log("hicode uninstallation complete.");
  else log("hicode installation complete.");
}

main().catch((error) => {
  process.stderr.write(`Error: ${error && error.message ? error.message : String(error)}\n`);
  process.exit(1);
});
