#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { AGENT_NAMES } = require('./install-constants');

function extractBlock(text, tag) {
  const pattern = new RegExp(`<!--\\s*${tag}\\s*-->\\r?\\n([\\s\\S]*?)\\r?\\n<!--\\s*\\/${tag}\\s*-->`, 'g');
  const matches = [...text.matchAll(pattern)];
  if (matches.length !== 1) throw new Error(`Expected exactly one ${tag} block in agent-common.md`);
  return matches[0][1].replace(/\r\n/g, '\n').trim();
}

function replaceCommonRules(text, commonRules) {
  const normalized = text.replace(/\r\n/g, '\n');
  const pattern = /(^## 2\. Agent 共性规则\n\n)([\s\S]*?)(\n\n## 3\. 专项判断(?=\n|$))/m;
  if (!pattern.test(normalized)) throw new Error('Missing "## 2. Agent 共性规则" ... "## 3. 专项判断" section');
  return normalized.replace(pattern, `$1${commonRules}$3`);
}

function replaceCommonReturn(text, commonReturn) {
  const normalized = text.replace(/\r\n/g, '\n');
  const pattern = /(^## 4\. 权限与返回\n\n[^\n]+\n\n)([\s\S]*)$/m;
  if (!pattern.test(normalized)) throw new Error('Missing "## 4. 权限与返回" role-specific lead paragraph');
  return normalized.replace(pattern, `$1${commonReturn}\n`);
}

function syncAgentCommon({ root = path.resolve(__dirname, '..'), write = false } = {}) {
  const sourcePath = path.join(root, 'docs', 'agents', 'agent-common.md');
  const source = fs.readFileSync(sourcePath, 'utf8');
  const commonRules = extractBlock(source, 'agent:common-rules');
  const commonReturn = extractBlock(source, 'agent:common-return');

  const drifted = [];
  const targets = [
    ...AGENT_NAMES.map((role) => ({
      file: path.join(root, 'agents', `${role}.md`),
      syncReturn: true,
    })),
    {
      file: path.join(root, 'docs', 'agents', 'role-template.md'),
      syncReturn: false,
    },
  ];

  for (const target of targets) {
    const original = fs.readFileSync(target.file, 'utf8');
    let expected = replaceCommonRules(original, commonRules);
    if (target.syncReturn) expected = replaceCommonReturn(expected, commonReturn);
    const normalizedOriginal = original.replace(/\r\n/g, '\n');
    if (normalizedOriginal !== expected) {
      const relative = path.relative(root, target.file).split(path.sep).join('/');
      drifted.push(relative);
      if (write) fs.writeFileSync(target.file, expected, 'utf8');
    }
  }

  return { checked: targets.length, drifted, updated: write ? drifted.length : 0 };
}

function main(argv) {
  let write = false;
  for (const arg of argv) {
    if (arg === '--write') write = true;
    else if (arg === '--check') write = false;
    else throw new Error('Usage: node scripts/sync-agent-common.js [--check|--write]');
  }
  const result = syncAgentCommon({ write });
  if (!write && result.drifted.length > 0) {
    console.error('Agent common sections drifted from docs/agents/agent-common.md:\n' + result.drifted.join('\n'));
    process.exitCode = 1;
    return result;
  }
  console.log(write
    ? `Synced agent common sections: ${result.updated} updated (${result.checked} checked)`
    : `Agent common sections aligned: ${result.checked} files checked`);
  return result;
}

if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { syncAgentCommon, main };
