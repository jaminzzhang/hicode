"use strict";

const fs = require("node:fs");
const path = require("node:path");

const START_RE = /<!--\s*hicode:entry\b([^>]*)-->/g;
const END_RE = /<!--\s*\/hicode:entry\s*-->/g;
const CUSTOM_BLOCK_RE = /<!--\s*hicode:custom(?:\s+name=([A-Za-z0-9_-]+))?\s*-->[\s\S]*?<!--\s*\/hicode:custom\s*-->/g;
const UNMARKED_HINTS = [/^##\s+hicode\s+工作边界\s*$/m, /^##\s+hicode\s+Skill\s+路由\s*$/m];

function detectEol(text) {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

function normalizeLf(text) {
  return String(text || "").replace(/\r\n/g, "\n");
}

function extractVersion(blockText) {
  const match = blockText.match(/<!--\s*hicode:entry\b[^>]*\bversion=([A-Za-z0-9._-]+)[^>]*-->/);
  return match ? match[1] : null;
}

function splitSections(blockBody) {
  const lines = normalizeLf(blockBody).split("\n");
  const sections = [];
  let current = { heading: null, lines: [] };
  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      sections.push(current);
      current = { heading: line.trim(), lines: [line] };
    } else {
      current.lines.push(line);
    }
  }
  sections.push(current);
  return sections;
}

function extractPreservedCustom(existingBlock, templateBlock) {
  const preserved = [];
  const templateHeadings = new Set(
    splitSections(templateBlock)
      .map((section) => section.heading)
      .filter(Boolean)
  );
  const inner = normalizeLf(existingBlock).replace(START_RE, "").replace(END_RE, "");
  const explicitBlocks = [...inner.matchAll(CUSTOM_BLOCK_RE)].map((m) => m[0].trim());
  for (const block of explicitBlocks) {
    preserved.push({ kind: "custom-marker", label: "hicode:custom", content: block });
  }
  const stripped = inner.replace(CUSTOM_BLOCK_RE, "");
  for (const section of splitSections(stripped)) {
    if (!section.heading || templateHeadings.has(section.heading)) continue;
    const text = section.lines.join("\n").trim();
    if (text) preserved.push({ kind: "custom-heading", label: section.heading, content: text });
  }
  return preserved;
}

function injectPreservedIntoTemplate(templateBlock, preserved) {
  if (preserved.length === 0) return templateBlock;
  const endMatch = templateBlock.match(/<!--\s*\/hicode:entry\s*-->\s*$/);
  if (!endMatch) return templateBlock;
  const insertAt = endMatch.index;
  const beforeEnd = templateBlock.slice(0, insertAt).trimEnd();
  const suffix = templateBlock.slice(insertAt);
  const combinedCustom = preserved.map((item) => item.content).join("\n\n");
  return `${beforeEnd}\n\n${combinedCustom}\n${suffix}`;
}

function buildLineDiff(beforeText, afterText) {
  const before = normalizeLf(beforeText).split("\n");
  const after = normalizeLf(afterText).split("\n");
  if (beforeText === afterText) return "";
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const removed = before.slice(prefix, before.length - suffix);
  const added = after.slice(prefix, after.length - suffix);
  const lines = [`@@ -${prefix + 1},${removed.length} +${prefix + 1},${added.length} @@`];
  for (const line of removed) lines.push(`-${line}`);
  for (const line of added) lines.push(`+${line}`);
  return `${lines.join("\n")}\n`;
}

function syncEntry({ targetPath, templatePath, apply = false }, guard) {
  const resolvedTarget = path.resolve(targetPath);
  const resolvedTemplate = path.resolve(templatePath);
  if (guard.isSensitiveRelativePath(path.basename(resolvedTarget)).blocked) {
    throw guard.createExitError(2, `Refusing sensitive target file: ${targetPath}`);
  }
  if (!fs.existsSync(resolvedTemplate) || !fs.statSync(resolvedTemplate).isFile()) {
    throw guard.createExitError(2, `Template file not found: ${templatePath}`);
  }
  const rawTemplate = normalizeLf(fs.readFileSync(resolvedTemplate, "utf8")).trimEnd();
  const tplStarts = [...rawTemplate.matchAll(START_RE)];
  const tplEnds = [...rawTemplate.matchAll(END_RE)];
  if (tplStarts.length !== 1 || tplEnds.length !== 1 || tplStarts[0].index >= tplEnds[0].index) {
    throw guard.createExitError(2, "Template must contain exactly one valid hicode:entry block");
  }
  const nextVersion = extractVersion(rawTemplate);

  const existed = fs.existsSync(resolvedTarget);
  const rawExisting = existed ? fs.readFileSync(resolvedTarget, "utf8") : "";
  const eol = existed ? detectEol(rawExisting) : "\n";
  const lfExisting = normalizeLf(rawExisting);

  const starts = [...lfExisting.matchAll(START_RE)];
  const ends = [...lfExisting.matchAll(END_RE)];
  if (starts.length !== ends.length || starts.length > 1 || (starts.length === 1 && starts[0].index >= ends[0].index)) {
    throw guard.createExitError(
      2,
      `Malformed or duplicate hicode:entry markers in ${targetPath} (starts=${starts.length}, ends=${ends.length}); refusing write`
    );
  }

  let nextLf;
  let mode;
  let previousVersion = null;
  let preserved = [];

  if (starts.length === 0) {
    if (UNMARKED_HINTS.some((pattern) => pattern.test(lfExisting))) {
      throw guard.createExitError(
        2,
        `Ambiguous unmarked hicode section found in ${targetPath}; add explicit markers or review manually before syncing`
      );
    }
    mode = existed ? "append" : "create";
    const trimmed = lfExisting.trimEnd();
    nextLf = trimmed ? `${trimmed}\n\n${rawTemplate}\n` : `${rawTemplate}\n`;
  } else {
    mode = "update";
    const startIdx = starts[0].index;
    const endIdx = ends[0].index + ends[0][0].length;
    const existingBlock = lfExisting.slice(startIdx, endIdx);
    previousVersion = extractVersion(existingBlock);
    preserved = extractPreservedCustom(existingBlock, rawTemplate);
    const mergedBlock = injectPreservedIntoTemplate(rawTemplate, preserved);
    const before = lfExisting.slice(0, startIdx);
    const after = lfExisting.slice(endIdx);
    nextLf = `${before}${mergedBlock}${after}`;
  }

  const nextContent = eol === "\r\n" ? nextLf.replace(/\n/g, "\r\n") : nextLf;
  const changed = !existed || nextContent !== rawExisting;
  const diff = changed ? buildLineDiff(lfExisting, nextLf) : "";

  if (apply && changed) {
    fs.mkdirSync(path.dirname(resolvedTarget), { recursive: true });
    fs.writeFileSync(resolvedTarget, nextContent, "utf8");
  }

  return {
    schema_version: 1,
    tool: "hicode-entry-sync",
    mode,
    applied: Boolean(apply && changed),
    changed,
    target: targetPath,
    previous_version: previousVersion,
    next_version: nextVersion,
    eol: eol === "\r\n" ? "CRLF" : "LF",
    preserved_custom_sections: preserved.map((item) => ({ kind: item.kind, label: item.label })),
    diff,
  };
}

function isPlaceholderPath(candidate) {
  return /<[^>]+>|\*|\.\.\./.test(candidate);
}

function extractDeclaredLocalPaths(markdown) {
  const found = new Set();
  const text = normalizeLf(markdown);
  for (const match of text.matchAll(/\[[^\]\n]+\]\(([^)\n]+)\)/g)) {
    const raw = match[1].trim().replace(/^<|>$/g, "").split("#")[0];
    if (!raw || /^(?:https?:|mailto:|#)/i.test(raw) || isPlaceholderPath(raw)) continue;
    found.add(raw);
  }
  const pathPrefix = /(?:docs|src|scripts|tests?|config|packages|apps|services)\/[A-Za-z0-9._/-]+/;
  const rootDocs = /^(?:AGENTS\.md|CLAUDE\.md|README\.md|CONTEXT\.md|package\.json|pom\.xml|pyproject\.toml|go\.mod|Cargo\.toml)$/;
  for (const match of text.matchAll(/`([^`\n]+)`/g)) {
    const raw = match[1].trim();
    if (!raw || raw.includes(" ") || /^(?:https?:|\/)/i.test(raw) || isPlaceholderPath(raw)) continue;
    if (pathPrefix.test(raw) || rootDocs.test(raw)) {
      found.add(raw.replace(/\/+$/, ""));
    }
  }
  return [...found].sort();
}

function checkEntryLinks({ targetPath, rootDir }, guard) {
  const realRoot = guard.resolveContainedPath(rootDir, ".", { allowMissing: false, checkSensitive: false }).root;
  const resolvedTarget = guard.resolveContainedPath(realRoot, targetPath, { allowMissing: false, checkSensitive: true });
  const text = fs.readFileSync(resolvedTarget.absolute, "utf8");
  const declared = extractDeclaredLocalPaths(text);
  const existing = [];
  const missing = [];
  const skippedSensitive = [];

  for (const item of declared) {
    if (guard.isSensitiveRelativePath(item).blocked) {
      skippedSensitive.push(item);
      continue;
    }
    const candidate = path.resolve(realRoot, item);
    const rel = path.relative(realRoot, candidate);
    if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      missing.push({ path: item, reason: "outside-root" });
      continue;
    }
    if (fs.existsSync(candidate)) existing.push(item);
    else missing.push({ path: item, reason: "not-found" });
  }

  return {
    schema_version: 1,
    tool: "hicode-entry-check-links",
    status: missing.length === 0 ? "OK" : "DRIFT_DETECTED",
    target: resolvedTarget.relative,
    checked_count: existing.length + missing.length,
    existing_paths: existing,
    missing_paths: missing,
    skipped_sensitive: skippedSensitive,
  };
}

function formatSyncMarkdown(result) {
  const lines = [
    `### 入口同步${result.applied ? "完成" : "预览"}：\`${result.mode}\``,
    "",
    `- 目标: \`${result.target}\` | 变更: ${result.changed ? "是" : "否"} | 版本: \`${result.previous_version || "无"}\` -> \`${result.next_version || "未知"}\` | 换行: ${result.eol}`,
    `- 保留区内定制: ${result.preserved_custom_sections.length ? result.preserved_custom_sections.map((s) => s.label).join(", ") : "无"}`,
  ];
  if (result.diff) lines.push("", "```diff", result.diff.trimEnd(), "```");
  return `${lines.join("\n")}\n`;
}

function formatLinksMarkdown(result) {
  const lines = [
    `### 入口路径漂移检查：\`${result.status}\``,
    "",
    `- 目标: \`${result.target}\` | 检查路径数: ${result.checked_count} | 失效数: ${result.missing_paths.length}`,
  ];
  if (result.missing_paths.length) {
    lines.push("", "失效路径：");
    for (const item of result.missing_paths) lines.push(`- \`${item.path}\` (${item.reason})`);
  }
  return `${lines.join("\n")}\n`;
}

function runEntryCommand(argv, guard) {
  const opts = { target: null, template: null, root: process.cwd(), apply: false, checkLinks: false, format: "json" };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length || argv[i + 1].startsWith("--")) {
        throw guard.createExitError(2, `Missing value for ${arg}`);
      }
      i += 1;
      return argv[i];
    };
    if (arg === "--target") opts.target = next();
    else if (arg === "--template") opts.template = next();
    else if (arg === "--root") opts.root = next();
    else if (arg === "--apply") opts.apply = true;
    else if (arg === "--diff") opts.apply = false;
    else if (arg === "--check-links") opts.checkLinks = true;
    else if (arg === "--format") opts.format = next();
    else throw guard.createExitError(2, `Unknown option for entry-sync: ${arg}`);
  }
  if (!opts.target) throw guard.createExitError(2, "entry-sync requires --target <file>");
  if (!["json", "markdown"].includes(opts.format)) throw guard.createExitError(2, `Unsupported --format: ${opts.format}`);

  if (opts.checkLinks) {
    const report = checkEntryLinks({ targetPath: opts.target, rootDir: opts.root }, guard);
    return {
      exitCode: report.status === "OK" ? 0 : 1,
      stdout: opts.format === "markdown" ? formatLinksMarkdown(report) : `${JSON.stringify(report, null, 2)}\n`,
      stderr: "",
    };
  }
  if (!opts.template) throw guard.createExitError(2, "entry-sync requires --template <file>");
  const report = syncEntry({ targetPath: opts.target, templatePath: opts.template, apply: opts.apply }, guard);
  return {
    exitCode: 0,
    stdout: opts.format === "markdown" ? formatSyncMarkdown(report) : `${JSON.stringify(report, null, 2)}\n`,
    stderr: "",
  };
}

module.exports = { checkEntryLinks, runEntryCommand, syncEntry };
