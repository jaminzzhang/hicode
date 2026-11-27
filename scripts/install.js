#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const {
  AGENT_NAMES,
  MARKETPLACE_NAME,
  PLUGIN_NAME,
  RUNTIME_DOCS,
  SKILL_NAMES,
} = require("./install-constants");
const {
  confirm,
  createInitialState,
  die,
  hostPlatformLabel,
  log,
  parseArgs,
  quote,
  requireCommand,
  requireDir,
  requireFile,
  selectPlatforms,
  validateCodexScope,
  validateOpenCodeScope,
  validateScope,
} = require("./install-cli");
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
const hicodeSkillsLabel = SKILL_NAMES.map((skill) => `hicode-${skill}`).join(", ");
const state = createInitialState();

function openCodeTargets() {
  validateOpenCodeScope(state);
  if (state.openCodeScope === "user") {
    return {
      skillsDir: path.join(state.openCodeConfigDir, "skills"),
      agentsDir: path.join(state.openCodeConfigDir, "agents"),
    };
  }
  return {
    skillsDir: path.join(state.openCodeProjectDir, ".opencode", "skills"),
    agentsDir: path.join(state.openCodeProjectDir, ".opencode", "agents"),
  };
}

function readCodexMarketplaceName(marketplacePath, defaultName) {
  try {
    const marketplace = JSON.parse(fs.readFileSync(marketplacePath, "utf8"));
    if (typeof marketplace.name === "string" && marketplace.name.trim()) return marketplace.name.trim();
  } catch {
    // Missing marketplace files use the installer's default marketplace name.
  }
  return defaultName;
}

function codexTargets() {
  validateCodexScope(state);
  if (state.codexScope === "user") {
    const marketplacePath = state.codexUserMarketplacePath;
    const marketplaceDefaultName = "personal";
    return {
      marketplacePath,
      pluginTarget: path.join(state.codexUserPluginRoot, PLUGIN_NAME),
      marketplaceDefaultName,
      marketplaceDisplayName: "Personal",
      commandDir: process.cwd(),
      marketplaceName: readCodexMarketplaceName(marketplacePath, marketplaceDefaultName),
    };
  }

  const marketplacePath = path.join(state.codexProjectDir, ".agents", "plugins", "marketplace.json");
  const marketplaceDefaultName = `${PLUGIN_NAME}-project`;
  return {
    marketplacePath,
    pluginTarget: path.join(state.codexProjectDir, "plugins", PLUGIN_NAME),
    marketplaceDefaultName,
    marketplaceDisplayName: "hicode Project",
    commandDir: state.codexProjectDir,
    marketplaceName: readCodexMarketplaceName(marketplacePath, marketplaceDefaultName),
  };
}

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

function runCommand(command, args, options = {}) {
  log(`+ ${[command, ...args].join(" ")}`);
  if (state.dryRun) return;
  const result = spawnSync(command, args, { stdio: "inherit", cwd: options.cwd || process.cwd(), shell: false });
  if (result.error || result.signal) die(`Unable to run ${command}: ${result.error?.message || result.signal}`);
  if (result.status !== 0) process.exit(result.status || 1);
}

function runCommandInDir(cwd, command, args) {
  log(`+ (cd ${quote(cwd)} && ${[command, ...args].join(" ")})`);
  if (state.dryRun) return;
  const result = spawnSync(command, args, { stdio: "inherit", cwd, shell: false });
  if (result.error || result.signal) die(`Unable to run ${command}: ${result.error?.message || result.signal}`);
  if (result.status !== 0) process.exit(result.status || 1);
}

function runNodeAdapter(args, { silentStdout = false } = {}) {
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

function runIdempotentUninstall(selector, command, args, cwd = process.cwd()) {
  log(cwd === process.cwd() ? `+ ${[command, ...args].join(" ")}` : `+ (cd ${quote(cwd)} && ${[command, ...args].join(" ")})`);
  if (state.dryRun) return;
  const result = spawnSync(command, args, { cwd, encoding: "utf8", shell: false });
  if (result.error || result.signal) die(`Unable to run ${command}: ${result.error?.message || result.signal}`);
  finishIdempotentUninstall(selector, result.status ?? 1, `${result.stdout || ""}${result.stderr || ""}`);
}

function installClaudeCode() {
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
  runCommand("claude", ["plugin", "validate", path.join(repoRoot, ".claude-plugin", "plugin.json")]);
  runCommand("claude", ["plugin", "validate", path.join(repoRoot, ".claude-plugin", "marketplace.json")]);
  runCommand("claude", ["plugin", "marketplace", "add", repoRoot, "--scope", state.installScope]);
  runCommand("claude", ["plugin", "install", `${PLUGIN_NAME}@${MARKETPLACE_NAME}`, "--scope", state.installScope]);
}

function uninstallClaudeCode() {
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
  runIdempotentUninstall(`${PLUGIN_NAME}@${MARKETPLACE_NAME}`, "claude", [
    "plugin",
    "uninstall",
    `${PLUGIN_NAME}@${MARKETPLACE_NAME}`,
    "--scope",
    state.installScope,
  ]);
}

function installOpenCode() {
  const targets = openCodeTargets();
  log("");
  log("OpenCode plan:");
  log(`  Scope: ${state.openCodeScope}`);
  log(`  Skills target: ${targets.skillsDir}`);
  log(`  Agents target: ${targets.agentsDir}`);
  log(`  Skills installed as: ${hicodeSkillsLabel}`);
  log("  Agents installed as: hicode-<agent-name>.md");
  log("  Excluded from runtime: docs/, archive/, references/");
  log("  Action: copy transformed hicode skills and agents into OpenCode directories");

  if (state.dryRun) {
    log(`+ mkdir -p ${quote(targets.skillsDir)} ${quote(targets.agentsDir)}`);
    log(`+ install transformed skills/{hi,init,scope,tdd,review,release} to ${quote(`${targets.skillsDir}/hicode-*`)}`);
    log(`+ install transformed agents/*.md to ${quote(`${targets.agentsDir}/hicode-*.md`)}`);
    return;
  }

  fs.mkdirSync(targets.skillsDir, { recursive: true });
  fs.mkdirSync(targets.agentsDir, { recursive: true });
  runNodeAdapter([
    path.join(repoRoot, "scripts", "install-opencode.js"),
    "install",
    repoRoot,
    targets.skillsDir,
    targets.agentsDir,
  ]);
}

function uninstallOpenCode() {
  const targets = openCodeTargets();
  log("");
  log("OpenCode uninstall plan:");
  log(`  Scope: ${state.openCodeScope}`);
  log(`  Skills target: ${targets.skillsDir}`);
  log(`  Agents target: ${targets.agentsDir}`);
  log(`  Skills removed: ${hicodeSkillsLabel}`);
  log("  Agents removed: hicode-<agent-name>.md");
  log("  Action: remove hicode-owned OpenCode skills and agents only");

  if (state.dryRun) {
    log(`+ remove ${quote(`${targets.skillsDir}/hicode-{hi,init,scope,tdd,review,release}`)}`);
    log(`+ remove ${quote(`${targets.agentsDir}/hicode-*.md`)}`);
    return;
  }

  runNodeAdapter([
    path.join(repoRoot, "scripts", "install-opencode.js"),
    "uninstall",
    repoRoot,
    targets.skillsDir,
    targets.agentsDir,
  ]);
}

function installCodex() {
  const targets = codexTargets();
  log("");
  log("Codex CLI plan:");
  log(`  Scope: ${state.codexScope}`);
  log(`  Marketplace file: ${targets.marketplacePath}`);
  log(`  Marketplace name: ${targets.marketplaceName}`);
  log(`  Plugin bundle target: ${targets.pluginTarget}`);
  log(`  Plugin selector: ${PLUGIN_NAME}@${targets.marketplaceName}`);
  log("  Runtime assets: .codex-plugin/plugin.json and skills/");
  log("  Agents: omitted for Codex because Codex plugin manifests do not support agents");
  log("  Excluded from runtime: docs/, archive/, references/");
  log("  Action: copy hicode Codex plugin bundle, update local marketplace, install plugin");

  if (state.dryRun) {
    log(`+ mkdir -p ${quote(path.dirname(targets.marketplacePath))} ${quote(path.dirname(targets.pluginTarget))}`);
    log(`+ copy .codex-plugin/ and skills/ to ${quote(targets.pluginTarget)}`);
    const relative = path.relative(path.resolve(path.dirname(targets.marketplacePath), "../.."), targets.pluginTarget).split(path.sep).join("/");
    log(`+ upsert marketplace entry ${quote(PLUGIN_NAME)} with source.path ${quote(`./${relative}`)}`);
    if (state.codexScope === "user") {
      log(`+ codex plugin add ${quote(`${PLUGIN_NAME}@${targets.marketplaceName}`)}`);
    } else {
      log(`+ (cd ${quote(targets.commandDir)} && codex plugin add ${quote(`${PLUGIN_NAME}@${targets.marketplaceName}`)})`);
    }
    return;
  }

  const generatedName = runNodeAdapter([
    path.join(repoRoot, "scripts", "install-codex.js"),
    "install",
    repoRoot,
    targets.pluginTarget,
    targets.marketplacePath,
    targets.marketplaceDefaultName,
    targets.marketplaceDisplayName,
    PLUGIN_NAME,
  ], { silentStdout: true });
  const generatedMarketplaceName = generatedName.trim();

  log(`+ generated Codex marketplace entry: ${PLUGIN_NAME}@${generatedMarketplaceName}`);

  if (process.env.HICODE_CODEX_SKIP_ADD === "1") {
    log("+ skip codex plugin add because HICODE_CODEX_SKIP_ADD=1");
    return;
  }

  requireCommand("codex");
  if (state.codexScope === "user") {
    runCommand("codex", ["plugin", "add", `${PLUGIN_NAME}@${generatedMarketplaceName}`]);
  } else {
    runCommandInDir(targets.commandDir, "codex", ["plugin", "add", `${PLUGIN_NAME}@${generatedMarketplaceName}`]);
  }
}

function uninstallCodex() {
  const targets = codexTargets();
  log("");
  log("Codex CLI uninstall plan:");
  log(`  Scope: ${state.codexScope}`);
  log(`  Marketplace file: ${targets.marketplacePath}`);
  log(`  Marketplace name: ${targets.marketplaceName}`);
  log(`  Plugin bundle target: ${targets.pluginTarget}`);
  log(`  Plugin selector: ${PLUGIN_NAME}@${targets.marketplaceName}`);
  log("  Action: remove Codex plugin install, marketplace entry, and hicode plugin bundle");

  if (state.dryRun) {
    if (state.codexScope === "user") {
      log(`+ codex plugin remove ${quote(`${PLUGIN_NAME}@${targets.marketplaceName}`)}`);
    } else {
      log(`+ (cd ${quote(targets.commandDir)} && codex plugin remove ${quote(`${PLUGIN_NAME}@${targets.marketplaceName}`)})`);
    }
    log(`+ remove marketplace entry ${quote(PLUGIN_NAME)} from ${quote(targets.marketplacePath)}`);
    log(`+ remove plugin bundle ${quote(targets.pluginTarget)}`);
    return;
  }

  if (process.env.HICODE_CODEX_SKIP_REMOVE === "1") {
    log("+ skip codex plugin remove because HICODE_CODEX_SKIP_REMOVE=1");
  } else {
    requireCommand("codex");
    const args = ["plugin", "remove", `${PLUGIN_NAME}@${targets.marketplaceName}`];
    if (state.codexScope === "user") {
      runIdempotentUninstall(`${PLUGIN_NAME}@${targets.marketplaceName}`, "codex", args);
    } else {
      runIdempotentUninstall(`${PLUGIN_NAME}@${targets.marketplaceName}`, "codex", args, targets.commandDir);
    }
  }

  runNodeAdapter([
    path.join(repoRoot, "scripts", "install-codex.js"),
    "uninstall",
    repoRoot,
    targets.pluginTarget,
    targets.marketplacePath,
    targets.marketplaceDefaultName,
    targets.marketplaceDisplayName,
    PLUGIN_NAME,
  ]);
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
    const target = codexTargets();
    runNodeAdapter([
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

  runPlatform(state.installClaude, installClaudeCode, uninstallClaudeCode);
  runPlatform(state.installOpenCode, installOpenCode, uninstallOpenCode);
  runPlatform(state.installCodex, installCodex, uninstallCodex);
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
