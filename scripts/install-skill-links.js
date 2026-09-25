const fs = require('node:fs');
const path = require('node:path');

// OpenCode and Moss rename sibling skill directories to hicode-<name>.
// Rewrite bundled Markdown links in entries and conditional resources alike.
function rewriteSkillLinks(directory, skillNames) {
  const siblings = new Set(skillNames);
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) rewriteSkillLinks(file, skillNames);
    else if (entry.isFile() && entry.name.endsWith('.md')) {
      const source = fs.readFileSync(file, 'utf8');
      const rewritten = source.replace(/\]\(\.\.\/([^/\s)]+)\//g, (link, name) =>
        siblings.has(name) ? `](../hicode-${name}/` : link);
      if (rewritten !== source) fs.writeFileSync(file, rewritten);
    }
  }
}

module.exports = { rewriteSkillLinks };
