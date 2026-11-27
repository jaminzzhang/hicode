const fs = require('node:fs');
const path = require('node:path');
const { AGENT_NAMES } = require('./install-constants');

function rewriteAgentReferences(content, prefix) {
  for (const role of AGENT_NAMES) {
    content = content.replaceAll('`' + role + '`', '`' + prefix + role + '`');
  }
  return content;
}

// OpenCode and Moss rename sibling skill directories to hicode-<name>.
// Rewrite bundled Markdown links in entries and conditional resources alike.
function rewriteSkillLinks(directory, skillNames, rolePrefix = '') {
  const siblings = new Set(skillNames);
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) rewriteSkillLinks(file, skillNames, rolePrefix);
    else if (entry.isFile() && entry.name.endsWith('.md')) {
      const source = fs.readFileSync(file, 'utf8');
      const linked = source.replace(/\]\(\.\.\/([^/\s)]+)\//g, (link, name) =>
        siblings.has(name) ? `](../hicode-${name}/` : link);
      const rewritten = rewriteAgentReferences(linked, rolePrefix);
      if (rewritten !== source) fs.writeFileSync(file, rewritten);
    }
  }
}

module.exports = { rewriteAgentReferences, rewriteSkillLinks };
