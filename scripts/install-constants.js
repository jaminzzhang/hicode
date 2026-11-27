const fs = require("fs");
const path = require("path");

const PLUGIN_NAME = "hicode";
const MARKETPLACE_NAME = "hicode";

const SKILL_NAMES = ["hi", "init", "scope", "tdd", "review", "release"];

const AGENT_NAMES = [
  "requirement-reviewer",
  "coding-planner",
  "tdd-guide",
  "coding-assistant",
  "code-reviewer",
  "security-reviewer",
  "java-reviewer",
  "release-reviewer",
];

const RUNTIME_DOCS = [
  "skills/hi/coding-rules.md",
  "skills/hi/rules-architecture-security.md",
  "skills/hi/rules-state-reliability.md",
  "skills/hi/rules-verification-integrity.md",
  "skills/hi/system-profiles.md",
  "skills/init/hicode-entry-section.md",
  "skills/init/maintenance.md",
  "skills/init/project-rules.md",
  "skills/init/DOMAIN_KNOWLEDGE.md",
  "skills/init/PROJ_CONTEXT.md",
  "skills/scope/design-tree.md",
  "skills/scope/design-visualization.md",
  "skills/scope/feature_context.md",
  "skills/scope/scope-plan.md",
  "skills/scope/ADR-template.md",
  "skills/tdd/behavior-testing.md",
  "skills/tdd/execution.md",
  "skills/tdd/tdd-report.md",
  "skills/review/project-review.md",
  "skills/review/review-report.md",
  "skills/release/branch-review.md",
  "skills/release/preparation.md",
  "skills/release/release-report.md",
];

const RUNTIME_TOOLS = [
  "skills/hi/hicode-tool.js",
  "skills/hi/tool-evidence.js",
  "skills/hi/tool-entry.js",
  "skills/hi/tool-design.js",
];

const IGNORED_NAMES = new Set([".DS_Store", "Thumbs.db"]);

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (IGNORED_NAMES.has(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

module.exports = {
  AGENT_NAMES,
  IGNORED_NAMES,
  MARKETPLACE_NAME,
  PLUGIN_NAME,
  RUNTIME_DOCS,
  RUNTIME_TOOLS,
  SKILL_NAMES,
  copyDir,
};
