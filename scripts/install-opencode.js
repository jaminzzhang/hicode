#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const { AGENT_NAMES: agentNames, SKILL_NAMES: skillNames, copyDir } = require("./install-constants");
const { rewriteAgentReferences, rewriteSkillLinks } = require("./install-skill-links");

const [, , mode, root, skillsOut, agentsOut, scope = "user"] = process.argv;

function assertSafeOwnedTarget(target, allowedPrefix) {
  const base = path.basename(target);
  if (base !== allowedPrefix && !base.startsWith(`${allowedPrefix}-`)) {
    throw new Error(`Refusing to replace non-hicode target: ${target}`);
  }
}

function resetTarget(target, allowedPrefix) {
  assertSafeOwnedTarget(target, allowedPrefix);
  fs.rmSync(target, { recursive: true, force: true });
}

function removePath(target, expectedBase) {
  const base = path.basename(target);
  if (base !== expectedBase) {
    throw new Error(`Refusing to remove non-hicode target: ${target}`);
  }
  fs.rmSync(target, { recursive: true, force: true });
}

function upsertFrontmatterName(content, name) {
  content = content.replace(/\r\n/g, "\n");
  const match = content.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!match) return `---\nname: ${name}\n---\n\n${content}`;

  const body = content.slice(match[0].length);
  const lines = match[1].split("\n").filter((line) => !line.match(/^name\s*:/));
  return `---\nname: ${name}\n${lines.join("\n")}\n---\n${body}`;
}

function setFrontmatterFields(content, fields, removeKeys = [], extraBlocks = []) {
  content = content.replace(/\r\n/g, "\n");
  const match = content.match(/^---\n([\s\S]*?)\n---\n?/);
  const keys = new Set([...Object.keys(fields), ...removeKeys]);
  const body = match ? content.slice(match[0].length) : content;
  const lines = match ? match[1].split("\n") : [];
  const filtered = [];
  let skippingBlock = false;
  for (const line of lines) {
    const keyMatch = line.match(/^([A-Za-z0-9_-]+)\s*:/);
    if (keyMatch) {
      skippingBlock = keys.has(keyMatch[1]);
      if (!skippingBlock) filtered.push(line);
      continue;
    }
    if (!skippingBlock) filtered.push(line);
  }

  for (const [key, value] of Object.entries(fields)) {
    filtered.push(`${key}: ${value}`);
  }
  for (const block of extraBlocks) {
    filtered.push(...block);
  }

  return `---\n${filtered.join("\n")}\n---\n${body.startsWith("\n") ? body : `\n${body}`}`;
}

function skillReferencePath(skill) {
  if (scope === "project") return `.opencode/skills/hicode-${skill}/SKILL.md`;
  return path.join(skillsOut, `hicode-${skill}/SKILL.md`);
}

function transformAgentContent(content, agentName) {
  const isReadOnly = agentName !== "coding-assistant";
  const extraBlocks = isReadOnly
    ? [["permission:", "  edit: deny", "  write: deny", "  bash: ask"]]
    : [];
  let next = setFrontmatterFields(content, { mode: "subagent" }, ["name", "permission"], extraBlocks);
  for (const skill of skillNames) {
    const target = skillReferencePath(skill);
    next = next.replaceAll(`../skills/${skill}/SKILL.md`, target);
    next = next.replaceAll(`skills/${skill}/SKILL.md`, target);
  }
  return rewriteAgentReferences(next, "hicode-");
}

function install() {
  for (const skill of skillNames) {
    const dest = path.join(skillsOut, `hicode-${skill}`);
    resetTarget(dest, "hicode");
    copyDir(path.join(root, "skills", skill), dest);
    rewriteSkillLinks(dest, skillNames, "hicode-");
    const skillPath = path.join(dest, "SKILL.md");
    fs.writeFileSync(
      skillPath,
      upsertFrontmatterName(fs.readFileSync(skillPath, "utf8"), `hicode-${skill}`)
    );
  }

  for (const agent of agentNames) {
    const dest = path.join(agentsOut, `hicode-${agent}.md`);
    assertSafeOwnedTarget(dest, "hicode");
    const source = path.join(root, "agents", `${agent}.md`);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, transformAgentContent(fs.readFileSync(source, "utf8"), agent));
  }
}

function uninstall() {
  for (const skill of skillNames) {
    removePath(path.join(skillsOut, `hicode-${skill}`), `hicode-${skill}`);
  }
  for (const agent of agentNames) {
    removePath(path.join(agentsOut, `hicode-${agent}.md`), `hicode-${agent}.md`);
  }
}

if (require.main === module) {
  if (mode === "install") {
    install();
  } else if (mode === "uninstall") {
    uninstall();
  } else {
    throw new Error(`Unknown OpenCode install mode: ${mode}`);
  }
}

function openCodeTargets(state) {
  const { validateOpenCodeScope } = require("./install-cli");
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

function installOpenCode(state, repoRoot) {
  const { log, quote } = require("./install-cli");
  const { runNodeAdapter } = require("./install-claude");
  const targets = openCodeTargets(state);
  const skillsLabel = skillNames.map((skill) => `hicode-${skill}`).join(", ");
  log("");
  log("OpenCode plan:");
  log(`  Scope: ${state.openCodeScope}`);
  log(`  Skills target: ${targets.skillsDir}`);
  log(`  Agents target: ${targets.agentsDir}`);
  log(`  Skills installed as: ${skillsLabel}`);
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
  runNodeAdapter(repoRoot, [
    path.join(repoRoot, "scripts", "install-opencode.js"),
    "install",
    repoRoot,
    targets.skillsDir,
    targets.agentsDir,
    state.openCodeScope,
  ]);
}

function uninstallOpenCode(state, repoRoot) {
  const { log, quote } = require("./install-cli");
  const { runNodeAdapter } = require("./install-claude");
  const targets = openCodeTargets(state);
  const skillsLabel = skillNames.map((skill) => `hicode-${skill}`).join(", ");
  log("");
  log("OpenCode uninstall plan:");
  log(`  Scope: ${state.openCodeScope}`);
  log(`  Skills target: ${targets.skillsDir}`);
  log(`  Agents target: ${targets.agentsDir}`);
  log(`  Skills removed: ${skillsLabel}`);
  log("  Agents removed: hicode-<agent-name>.md");
  log("  Action: remove hicode-owned OpenCode skills and agents only");

  if (state.dryRun) {
    log(`+ remove ${quote(`${targets.skillsDir}/hicode-{hi,init,scope,tdd,review,release}`)}`);
    log(`+ remove ${quote(`${targets.agentsDir}/hicode-*.md`)}`);
    return;
  }

  runNodeAdapter(repoRoot, [
    path.join(repoRoot, "scripts", "install-opencode.js"),
    "uninstall",
    repoRoot,
    targets.skillsDir,
    targets.agentsDir,
    state.openCodeScope,
  ]);
}

module.exports = { installOpenCode, openCodeTargets, uninstallOpenCode };
