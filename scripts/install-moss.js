const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { AGENT_NAMES, SKILL_NAMES, copyDir } = require("./install-constants");
const { updateEnabledSkills, checkSkillStatus } = require("./install-moss-utils");
const { rewriteAgentReferences, rewriteSkillLinks } = require("./install-skill-links");
const { die, log, quote, requireFile } = require("./install-cli");

function fixSkillName(skillDir, expectedName) {
  const skPath = path.join(skillDir, "SKILL.md");
  if (!fs.existsSync(skPath)) return;
  let content = fs.readFileSync(skPath, "utf8").replace(/\r\n/g, "\n");
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (match) {
    const lines = match[1].split("\n");
    let nameFound = false;
    const newLines = lines.map((line) => {
      if (line.startsWith("name:")) {
        nameFound = true;
        return `name: ${expectedName}`;
      }
      return line;
    });
    if (!nameFound) newLines.unshift(`name: ${expectedName}`);
    content = `---\n${newLines.join("\n")}\n---${content.slice(match[0].length)}`;
  } else {
    content = `---\nname: ${expectedName}\n---\n${content}`;
  }
  fs.writeFileSync(skPath, content, "utf8");
}

function mossSkillsDir(agentId) {
  return path.join(os.homedir(), ".moss", "agents", agentId, "learned-skills");
}

function mossConfigPath(agentId) {
  return path.join(os.homedir(), ".moss", "agents", agentId, "config.yaml");
}

function allMossSkillIdentifiers() {
  return [
    ...SKILL_NAMES.map((skill) => `hicode-${skill}`),
    ...AGENT_NAMES.map((agent) => `hicode-agent-${agent}`),
  ];
}

function preflightMoss(state) {
  const config = mossConfigPath(state.mossAgentId);
  if (!state.uninstall) requireFile(config, "Initialize the Moss agent first; missing config.yaml");
  if (fs.existsSync(config)) {
    updateEnabledSkills(fs.readFileSync(config, "utf8"), allMossSkillIdentifiers(), state.uninstall);
  }
}

function installMoss(state, repoRoot) {
  const learnDir = mossSkillsDir(state.mossAgentId);
  const configPath = mossConfigPath(state.mossAgentId);

  log("");
  log("Moss install plan:");
  log(`  Agent ID: ${state.mossAgentId}`);
  log(`  Target dir: ${learnDir}`);
  log("  Action: copy skills/ and agents/ to Moss learned-skills, fix name fields, enable in config.yaml");

  if (state.dryRun) {
    log(`+ mkdir -p ${learnDir}/hicode-{hi,init,scope,tdd,review,release}`);
    log(`+ mkdir -p ${learnDir}/hicode-agent-{${AGENT_NAMES.join(",")}}`);
    log(`+ copy skills/{hi,init,scope,tdd,review,release}/. to ${learnDir}/hicode-*`);
    log(`+ copy agents/*.md to ${learnDir}/hicode-agent-*/SKILL.md`);
    log(`+ fix name frontmatter in all SKILL.md`);
    log(`+ append ${allMossSkillIdentifiers().length} entries to ${configPath} skills.enabled`);
    return;
  }

  if (!fs.existsSync(configPath)) {
    die(`未找到 Moss config.yaml (${configPath})，请先初始化 Moss agent: ${state.mossAgentId}`);
  }

  log("");
  log("[1/4] 安装 6 个 hicode Skill...");
  for (const skill of SKILL_NAMES) {
    const targetDir = path.join(learnDir, `hicode-${skill}`);
    fs.rmSync(targetDir, { recursive: true, force: true });
    copyDir(path.join(repoRoot, "skills", skill), targetDir);
    rewriteSkillLinks(targetDir, SKILL_NAMES, "hicode-agent-");
    log(`  ✅ hicode-${skill}`);
  }

  log("[2/4] 安装 8 个 hicode Agent...");
  for (const agent of AGENT_NAMES) {
    const targetDir = path.join(learnDir, `hicode-agent-${agent}`);
    fs.rmSync(targetDir, { recursive: true, force: true });
    fs.mkdirSync(targetDir, { recursive: true });
    let content = fs.readFileSync(path.join(repoRoot, "agents", `${agent}.md`), "utf8");
    for (const skill of SKILL_NAMES) {
      content = content.replaceAll(`../skills/${skill}/SKILL.md`, `../hicode-${skill}/SKILL.md`);
    }
    content = rewriteAgentReferences(content, "hicode-agent-");
    fs.writeFileSync(path.join(targetDir, "SKILL.md"), content);
    log(`  ✅ hicode-agent-${agent}`);
  }

  log("[3/4] 修正 SKILL.md name 字段（目录名 = name）...");
  for (const skill of SKILL_NAMES) {
    fixSkillName(path.join(learnDir, `hicode-${skill}`), `hicode-${skill}`);
    log(`  ✅ hicode-${skill}`);
  }
  for (const agent of AGENT_NAMES) {
    fixSkillName(path.join(learnDir, `hicode-agent-${agent}`), `hicode-agent-${agent}`);
    log(`  ✅ hicode-agent-${agent}`);
  }

  log("[4/4] 启用 hicode Skill（写入 config.yaml）...");
  const content = fs.readFileSync(configPath, "utf8");
  const updated = updateEnabledSkills(content, allMossSkillIdentifiers());
  if (updated !== content) fs.writeFileSync(configPath, updated, "utf8");

  log("");
  log("==========================================");
  log("  ✅ 安装完成！");
  log("==========================================");
  log("");
  log("下一步：重启 Moss server");
  log("");
  log("  方式一（推荐）：关闭 Moss 桌面端再重新打开");
  log("");
  log("重启后验证：");
  log(`    node scripts/install.js --check --moss-agent-id ${state.mossAgentId}`);
  log("==========================================");
}

function uninstallMoss(state) {
  const learnDir = mossSkillsDir(state.mossAgentId);
  const configPath = mossConfigPath(state.mossAgentId);

  log("");
  log("Moss uninstall plan:");
  log(`  Agent ID: ${state.mossAgentId}`);
  log(`  Target dir: ${learnDir}`);
  log("  Action: remove hicode-* directories from Moss learned-skills");

  if (state.dryRun) {
    for (const id of allMossSkillIdentifiers()) log(`+ remove ${quote(path.join(learnDir, id))}`);
    log(`+ remove owned entries from ${quote(configPath)} skills.enabled`);
    return;
  }

  for (const id of allMossSkillIdentifiers()) {
    const targetDir = path.join(learnDir, id);
    if (fs.existsSync(targetDir)) {
      fs.rmSync(targetDir, { recursive: true, force: true });
      log(`  🗑️  ${id}`);
    }
  }

  if (fs.existsSync(configPath)) {
    const content = fs.readFileSync(configPath, "utf8");
    const updated = updateEnabledSkills(content, allMossSkillIdentifiers(), true);
    if (updated !== content) fs.writeFileSync(configPath, updated, "utf8");
  }

  log("");
  log("✅ Moss hicode 卸载完成。重启 Moss server 后生效。");
}

function checkMossInstallation(agentId) {
  const serverInfo = path.join(os.homedir(), ".moss", "server-info.json");
  if (!fs.existsSync(serverInfo)) die("Moss 未运行（未找到 server-info.json）");

  let info;
  try {
    info = JSON.parse(fs.readFileSync(serverInfo, "utf8"));
  } catch {
    die("Invalid Moss server connection metadata");
  }
  const { token, port } = info && typeof info === "object" ? info : {};
  if (!Number.isInteger(port) || port < 1 || port > 65535 || typeof token !== "string" || !token) {
    die("Invalid Moss server connection metadata");
  }

  log(`检查 Moss Server (端口 ${port})...`);
  const url = `http://localhost:${port}/api/skills?agentId=${encodeURIComponent(agentId)}`;

  const request = http.get(url, { headers: { Authorization: `Bearer ${token}` } }, (res) => {
    if (res.statusCode !== 200) {
      res.resume();
      die(`Moss API returned HTTP ${res.statusCode}`);
    }
    let body = "";
    res.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) request.destroy(new Error("Moss API response too large"));
    });
    res.on("error", () => die("Moss API response interrupted"));
    res.on("end", () => {
      try {
        const data = JSON.parse(body);
        const hicode = checkSkillStatus(data, allMossSkillIdentifiers());
        const disabled = hicode.filter((skill) => !skill.enabled);

        log("");
        log("hicode 技能状态：");
        for (const skill of hicode) log(`  ${skill.enabled ? "✅" : "❌"} ${skill.name}`);
        log("");
        if (disabled.length > 0) {
          log(`  有 ${disabled.length} 个技能缺失、重复或未启用`);
          process.exit(1);
        }
        log(`  ✅ 全部 ${hicode.length} 个 hicode 技能已启用！`);
        process.exit(0);
      } catch {
        die("解析 Moss API 响应失败：需要包含 skills 数组的有效 JSON。");
      }
    });
  }).on("error", (err) => {
    die(`Moss API 无响应: ${err.message}，是否重启了 server？`);
  });
  request.setTimeout(10000, () => request.destroy(new Error("Moss API timeout")));
}

module.exports = {
  allMossSkillIdentifiers,
  checkMossInstallation,
  installMoss,
  mossConfigPath,
  mossSkillsDir,
  preflightMoss,
  uninstallMoss,
};
