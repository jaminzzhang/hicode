const fs = require('node:fs');
const path = require('node:path');
const { AGENT_NAMES } = require('./install-constants');

function rewriteAgentReferences(content, prefix) {
  for (const role of AGENT_NAMES) {
    content = content.replaceAll('`' + role + '`', '`' + prefix + role + '`');
  }
  return content;
}

function rewriteSkillRoutes(content, skillNames) {
  let next = content;
  for (const name of skillNames) {
    if (name === 'hi') continue;
    next = next.replaceAll('`hicode:' + name + '`', '`hicode-' + name + '`');
  }
  // Rewrite logical shared resource names without double-prefixing already rewritten paths.
  next = next.replace(/(^|[^a-zA-Z0-9_/-])hi\/(coding-rules|system-profiles)\.md\b/g, '$1hicode-hi/$2.md');
  return next;
}

// OpenCode and Moss rename sibling skill directories to hicode-<name>.
// Rewrite bundled Markdown links, route tokens, logical shared paths and role names alike.
function rewriteSkillLinks(directory, skillNames, rolePrefix = '') {
  const siblings = new Set(skillNames);
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) rewriteSkillLinks(file, skillNames, rolePrefix);
    else if (entry.isFile() && entry.name.endsWith('.md')) {
      const source = fs.readFileSync(file, 'utf8');
      const linked = source.replace(/\]\(\.\.\/([^/\s)]+)\//g, (link, name) =>
        siblings.has(name) ? `](../hicode-${name}/` : link);
      const routed = rewriteSkillRoutes(linked, skillNames);
      const rewritten = rewriteAgentReferences(routed, rolePrefix);
      if (rewritten !== source) fs.writeFileSync(file, rewritten);
    }
  }
}

module.exports = { rewriteAgentReferences, rewriteSkillLinks, rewriteSkillRoutes };
