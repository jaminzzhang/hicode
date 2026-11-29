#!/usr/bin/env node
"use strict";

// Track 2 Leave-One-Section-Out & Compact-Prune ablation builder (OP-3 PRUNE_COMPRESS).
// Generates isolated ablation candidate copies strictly inside skill-opt/outputs/
// (never modifies skills/ in the main workspace) and validates them via skill-guard.js.

const fs = require("node:fs");
const path = require("node:path");
const { guardWorkspace } = require("./skill-guard.js");

const REPO_ROOT = path.resolve(__dirname, "../..");
const OUTPUTS_ROOT = path.join(REPO_ROOT, "skill-opt/outputs");
const SKILLS = ["hi", "init", "scope", "tdd", "review", "release"];

function copyAllSkills(dstRoot) {
  for (const skill of SKILLS) {
    const srcDir = path.join(REPO_ROOT, "skills", skill);
    const dstDir = path.join(dstRoot, "skills", skill);
    fs.mkdirSync(dstDir, { recursive: true });
    for (const name of fs.readdirSync(srcDir).sort()) {
      if (!name.endsWith(".md") && !name.endsWith(".js")) continue;
      const src = path.join(srcDir, name);
      if (fs.lstatSync(src).isFile()) fs.copyFileSync(src, path.join(dstDir, name));
    }
  }
}

function splitMarkdownSections(text) {
  const lines = text.split(/\r?\n/);
  const sections = [];
  let current = { heading: "__intro__", lines: [] };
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

function compressVerboseParagraphs(text) {
  // Deterministic non-destructive compaction: merges redundant blank lines and trims
  // secondary explanatory parentheticals while keeping all invariant tokens intact.
  const lines = text.split(/\r?\n/);
  const out = [];
  let blankStreak = 0;
  for (const line of lines) {
    if (!line.trim()) {
      blankStreak += 1;
      if (blankStreak <= 1) out.push("");
      continue;
    }
    blankStreak = 0;
    // Compress verbose parenthetical examples only when line is long (> 180 chars) and not a table or heading.
    let next = line;
    if (next.length > 180 && !next.startsWith("|") && !next.startsWith("#") && !next.startsWith("description:")) {
      next = next.replace(/（例如[^）]{15,}）/gu, "").replace(/\s{2,}/g, " ").trim();
    }
    out.push(next);
  }
  return out.join("\n").trimEnd() + "\n";
}

function buildAblationCandidates({
  targetSkills = ["tdd", "review"],
  outRoot = path.join(OUTPUTS_ROOT, "ablation-latest"),
} = {}) {
  fs.rmSync(outRoot, { recursive: true, force: true });
  fs.mkdirSync(outRoot, { recursive: true });

  const candidates = [];

  for (const skill of targetSkills) {
    const srcPath = path.join(REPO_ROOT, "skills", skill, "SKILL.md");
    const original = fs.readFileSync(srcPath, "utf8");
    const origBytes = Buffer.byteLength(original, "utf8");
    const sections = splitMarkdownSections(original);

    // 1. Compact-pruned candidate (guard-safe compression)
    const compactId = `${skill}-compact`;
    const compactDir = path.join(outRoot, compactId);
    copyAllSkills(compactDir);
    const compacted = compressVerboseParagraphs(original);
    fs.writeFileSync(path.join(compactDir, "skills", skill, "SKILL.md"), compacted, "utf8");
    const compactGuard = guardWorkspace({ candidateRoot: compactDir, baselineRoot: REPO_ROOT });
    candidates.push({
      id: compactId,
      skill,
      operator: "OP-3 PRUNE_COMPRESS",
      strategy: "compact-paragraphs",
      dir: compactDir,
      baseline_bytes: origBytes,
      candidate_bytes: Buffer.byteLength(compacted, "utf8"),
      net_bytes_delta: Buffer.byteLength(compacted, "utf8") - origBytes,
      guard_passed: compactGuard.passed,
      guard_errors: compactGuard.skills.find((s) => s.skill === skill)?.errors || [],
    });

    // 2. Leave-One-Section-Out ablation candidates (diagnostic: which section is load-bearing?)
    sections.forEach((sec, idx) => {
      if (idx === 0) return; // keep frontmatter + intro
      const slug = `drop-s${idx}`;
      const cid = `${skill}-${slug}`;
      const cDir = path.join(outRoot, cid);
      copyAllSkills(cDir);
      const ablated = sections.filter((_, i) => i !== idx).map((s) => s.lines.join("\n")).join("\n").trimEnd() + "\n";
      fs.writeFileSync(path.join(cDir, "skills", skill, "SKILL.md"), ablated, "utf8");
      const guard = guardWorkspace({ candidateRoot: cDir, baselineRoot: REPO_ROOT });
      candidates.push({
        id: cid,
        skill,
        operator: "OP-3 PRUNE_COMPRESS (LOSO)",
        strategy: `leave-out: ${sec.heading}`,
        dropped_heading: sec.heading,
        dir: cDir,
        baseline_bytes: origBytes,
        candidate_bytes: Buffer.byteLength(ablated, "utf8"),
        net_bytes_delta: Buffer.byteLength(ablated, "utf8") - origBytes,
        guard_passed: guard.passed,
        guard_errors: guard.skills.find((s) => s.skill === skill)?.errors || [],
      });
    });
  }

  const manifest = {
    generated_at: new Date().toISOString(),
    out_root: outRoot,
    target_skills: targetSkills,
    total_candidates: candidates.length,
    guard_passing_candidates: candidates.filter((c) => c.guard_passed).map((c) => c.id),
    candidates,
  };
  fs.writeFileSync(path.join(outRoot, "ablation-manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  return manifest;
}

function main(argv) {
  const skillsIdx = argv.indexOf("--skills");
  const outIdx = argv.indexOf("--out");
  const targetSkills = skillsIdx !== -1 && argv[skillsIdx + 1] ? argv[skillsIdx + 1].split(",") : ["tdd", "review"];
  const outRoot = outIdx !== -1 && argv[outIdx + 1] ? path.resolve(argv[outIdx + 1]) : path.join(OUTPUTS_ROOT, "ablation-latest");
  const manifest = buildAblationCandidates({ targetSkills, outRoot });
  process.stdout.write(JSON.stringify({
    out_root: manifest.out_root,
    total_candidates: manifest.total_candidates,
    guard_passing_candidates: manifest.guard_passing_candidates,
    candidates: manifest.candidates.map(({ id, strategy, net_bytes_delta, guard_passed }) => ({ id, strategy, net_bytes_delta, guard_passed })),
  }, null, 2) + "\n");
  return 0;
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (err) { process.stderr.write(`${err.message}\n`); process.exitCode = 1; }
}

module.exports = { buildAblationCandidates, compressVerboseParagraphs, splitMarkdownSections };
