const fs = require("fs");
const os = require("os");
const path = require("path");
const readline = require("readline");
const { spawnSync } = require("child_process");

function log(message = "") {
  if (process.stdout.writable) process.stdout.write(`${message}\n`);
}

function die(message) {
  process.stderr.write(`Error: ${message}\n`);
  process.exit(1);
}

function quote(value) {
  return `"${String(value).replaceAll('"', '\\"')}"`;
}

function commandExists(command) {
  const checker = process.platform === "win32" ? "where" : "command";
  const args = process.platform === "win32" ? [command] : ["-v", command];
  return spawnSync(checker, args, { stdio: "ignore", shell: process.platform !== "win32" }).status === 0;
}

function requireCommand(command) {
  if (!commandExists(command)) die(`Required command not found: ${command}`);
}

function requireDir(target, message) {
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) die(`${message}: ${target}`);
}

function requireFile(target, message) {
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) die(`${message}: ${target}`);
}

function createInitialState() {
  return {
    installClaude: false,
    installOpenCode: false,
    installCodex: false,
    installMoss: false,
    check: false,
    uninstall: false,
    dryRun: false,
    yes: false,
    installScope: "user",
    openCodeScope: "user",
    openCodeConfigDir: process.env.OPENCODE_CONFIG_DIR || path.join(os.homedir(), ".config", "opencode"),
    openCodeProjectDir: process.cwd(),
    codexScope: "user",
    codexUserMarketplacePath:
      process.env.CODEX_MARKETPLACE_PATH || path.join(os.homedir(), ".agents", "plugins", "marketplace.json"),
    codexUserPluginRoot: process.env.CODEX_PLUGIN_ROOT || path.join(os.homedir(), "plugins"),
    codexProjectDir: process.cwd(),
    mossAgentId: "zhangdalong",
  };
}

function usage() {
  process.stdout.write(`hicode Coding Agent installer

Usage:
  install.sh [--uninstall] [--claude-code] [--opencode] [--codex] [--moss] [--moss-agent-id id] [--check] [--all] [--scope user|local|project] [--opencode-scope user|project] [--codex-scope user|project] [--dry-run] [--yes]
  pwsh ./install.ps1 [-Uninstall] [-ClaudeCode] [-OpenCode] [-Codex] [-Moss] [-MossAgentId id] [-Check] [-All] [-Scope user|local|project] [-OpenCodeScope user|project] [-CodexScope user|project] [-DryRun] [-Yes]
  node scripts/install.js [same long options as install.sh]

Options:
  --uninstall           Remove hicode from the selected target platform(s).
  --claude-code          Target the hicode Claude Code plugin.
  --opencode            Target hicode agents and skills for OpenCode.
  --codex               Target the hicode Codex plugin through a local marketplace.
  --moss                Target hicode skills and agents for Moss (learned-skills).
  --moss-agent-id       Moss agent ID. Default: zhangdalong.
  --all                 Target all supported platforms (Claude Code, OpenCode, Codex, Moss).
  --scope               Claude Code scope. Default: user.
  --opencode-scope      OpenCode scope: user or project. Default: user.
  --opencode-config-dir OpenCode user config directory. Default: $OPENCODE_CONFIG_DIR or ~/.config/opencode.
  --opencode-project-dir
                       Target project directory for --opencode-scope project. Default: current directory.
  --codex-scope        Codex plugin scope: user or project. Default: user.
  --codex-project-dir  Target project directory for --codex-scope project. Default: current directory.
  --check               Verify hicode installation on Moss. Run after install + server restart.
  --dry-run             Print the operation plan without changing user configuration.
  --yes                 Run without interactive confirmation. Without platform flags, defaults to Claude Code.
  -h, --help            Show this help.

Platform support:
  Node.js 18 or later is required.
  Linux/macOS/WSL/Git Bash/MSYS/Cygwin: use ./install.sh or node scripts/install.js.
  Windows PowerShell: use ./install.ps1 or node scripts/install.js.

When no platform flag is specified and --yes is not used, an interactive menu prompts
for platform selection. With --yes and no platform flag, Claude Code is installed by default.
Non-interactive runs use --yes (defaults to Claude Code) or explicit platform flags with --dry-run.

This installer supports Claude Code plugin installation, OpenCode local agents/skills installation,
Codex plugin installation through a local marketplace, and Moss learned-skills installation.
With --uninstall, it removes only
hicode-owned plugin entries, bundles, and hicode-* OpenCode/Moss assets.
It exposes only Claude Code plugin assets, Codex plugin skill assets, or transformed OpenCode/Moss runtime assets.
It does not install this repository's docs/ or archive/ as runtime assets.
It does not scan projects, generate CLAUDE.md or AGENTS.md, or create .hicode/.
`);
}

function validateScope(state) {
  if (!["user", "local", "project"].includes(state.installScope)) {
    die(`Invalid --scope value: ${state.installScope}. Expected user, local, or project.`);
  }
}

function validateOpenCodeScope(state) {
  if (!["user", "project"].includes(state.openCodeScope)) {
    die(`Invalid --opencode-scope value: ${state.openCodeScope}. Expected user or project.`);
  }
}

function validateCodexScope(state) {
  if (!["user", "project"].includes(state.codexScope)) {
    die(`Invalid --codex-scope value: ${state.codexScope}. Expected user or project.`);
  }
}

function parseArgs(argv, state) {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const nextValue = () => {
      index += 1;
      if (index >= argv.length || !argv[index].trim() || argv[index].startsWith("-")) die(`Missing value for ${arg}`);
      return argv[index];
    };

    switch (arg) {
      case "--uninstall":
        state.uninstall = true;
        break;
      case "--claude-code":
        state.installClaude = true;
        break;
      case "--opencode":
        state.installOpenCode = true;
        break;
      case "--codex":
        state.installCodex = true;
        break;
      case "--moss":
        state.installMoss = true;
        break;
      case "--check":
        state.check = true;
        break;
      case "--all":
        state.installClaude = true;
        state.installOpenCode = true;
        state.installCodex = true;
        state.installMoss = true;
        break;
      case "--scope":
        state.installScope = nextValue();
        break;
      case "--opencode-scope":
        state.openCodeScope = nextValue();
        break;
      case "--opencode-config-dir":
        state.openCodeConfigDir = nextValue();
        break;
      case "--opencode-project-dir":
        state.openCodeProjectDir = nextValue();
        break;
      case "--codex-scope":
        state.codexScope = nextValue();
        break;
      case "--codex-project-dir":
        state.codexProjectDir = nextValue();
        break;
      case "--moss-agent-id":
        state.mossAgentId = nextValue();
        break;
      case "--dry-run":
        state.dryRun = true;
        break;
      case "--yes":
        state.yes = true;
        break;
      case "-h":
      case "--help":
        usage();
        process.exit(0);
        break;
      default:
        die(`Unknown option: ${arg}`);
    }
  }
}

function ask(question) {
  if (!process.stdin.isTTY) die("Non-interactive input: specify platform flags and --yes (or --dry-run).");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve, reject) => {
    rl.once("close", () => reject(new Error("Input closed; no changes made.")));
    rl.question(question, (answer) => {
      resolve(answer);
      rl.close();
    });
  });
}

async function selectPlatforms(state) {
  log("");
  log(state.uninstall ? "Select target platform(s) to uninstall hicode:" : "Select target platform(s) to install hicode:");
  log("  1) Claude Code");
  log("  2) OpenCode");
  log("  3) Codex CLI");
  log("  4) Moss");
  log("  a) All platforms");
  log("");
  const answer = await ask('Enter choice(s), space-separated (e.g. "1 3" for Claude Code + Codex): ');

  for (const choice of answer.split(/\s+/).filter(Boolean)) {
    switch (choice) {
      case "1":
        state.installClaude = true;
        break;
      case "2":
        state.installOpenCode = true;
        break;
      case "3":
        state.installCodex = true;
        break;
      case "4":
        state.installMoss = true;
        break;
      case "a":
      case "A":
        state.installClaude = true;
        state.installOpenCode = true;
        state.installCodex = true;
        state.installMoss = true;
        break;
      default:
        die(`Invalid choice: ${choice}. Expected 1, 2, 3, 4, or a.`);
    }
  }

  if (!state.installClaude && !state.installOpenCode && !state.installCodex && !state.installMoss) {
    die("No platform selected.");
  }
}

async function confirm(state) {
  if (state.yes || state.dryRun) return;
  const answer = await ask(
    state.uninstall ? "Proceed with hicode plugin uninstallation? [y/N] " : "Proceed with hicode plugin installation? [y/N] "
  );
  if (!["y", "yes"].includes(answer.trim().toLowerCase())) {
    die(state.uninstall ? "Uninstallation cancelled" : "Installation cancelled");
  }
}

function hostPlatformLabel() {
  const platform = os.platform();
  const release = os.release();
  if (platform === "win32") return `windows (${release})`;
  if (platform === "linux" && /microsoft/i.test(release)) return `wsl (${release})`;
  return `${platform} (${release})`;
}

module.exports = {
  commandExists,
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
  usage,
  validateCodexScope,
  validateOpenCodeScope,
  validateScope,
};
