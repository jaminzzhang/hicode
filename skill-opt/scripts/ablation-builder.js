#!/usr/bin/env node
"use strict";

// Track 2 Leave-One-Section-Out & Compact-Prune ablation builder (OP-3 PRUNE_COMPRESS).
// Generates isolated ablation candidate copies strictly inside skill-opt/outputs/
// (never modifies skills/ in the main workspace) and validates them via skill-guard.js.

const fs = require("node:fs");
const path = require("node:path");
const { guardWorkspace, readRuntimeSnapshot, digest } = require("./skill-guard.js");
const SECTION_SPECS = require("../data/ablation-sections.json");

const REPO_ROOT = path.resolve(__dirname, "../..");
const OUTPUTS_ROOT = path.join(REPO_ROOT, "skill-opt/outputs");
const MANIFEST = "ablation-manifest.json";

function verifyOutputDir(directory) {
  const absolute = path.resolve(directory);
  if (absolute !== OUTPUTS_ROOT && !absolute.startsWith(OUTPUTS_ROOT + path.sep)) {
    throw new Error("Ablation directory must be inside skill-opt/outputs");
  }
  if (fs.realpathSync(absolute) !== absolute || !fs.lstatSync(absolute).isDirectory()) {
    throw new Error(`Linked or invalid ablation directory: ${absolute}`);
  }
  return absolute;
}

function createRunDirectory(requested) {
  verifyOutputDir(OUTPUTS_ROOT);
  if (!requested) return fs.mkdtempSync(path.join(OUTPUTS_ROOT, "ablation-"));
  const target = path.resolve(requested);
  verifyOutputDir(path.dirname(target));
  fs.mkdirSync(target, { mode: 0o700 });
  return target;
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

function plansForSkill(skill, original) {
  if (!Object.hasOwn(SECTION_SPECS, skill)) throw new Error(`Unsupported ablation skill: ${skill}`);
  const sections = splitMarkdownSections(original);
  const specs = SECTION_SPECS[skill];
  if (sections.length !== specs.length + 1) throw new Error(`Section manifest drift: ${skill}`);
  const plans = [{ id: `${skill}-compact`, skill, strategy: "compact-paragraphs", text: compressVerboseParagraphs(original) }];
  for (const spec of specs) {
    const matches = sections.filter((section) => section.heading === spec.heading);
    if (matches.length !== 1 || digest(matches[0].lines.join("\n").trimEnd() + "\n") !== spec.sha256) {
      throw new Error(`Section identity or content drift: ${skill}/${spec.id}`);
    }
    const text = sections.filter((section) => section !== matches[0]).map((section) => section.lines.join("\n")).join("\n").trimEnd() + "\n";
    plans.push({
      id: `${skill}-drop-${spec.id}`, skill, strategy: "leave-one-section-out",
      section_id: spec.id, dropped_heading: spec.heading, section_sha256: spec.sha256, text,
    });
  }
  return plans;
}

function buildAblationCandidates({ targetSkills = ["tdd", "review"], outRoot } = {}) {
  const source = readRuntimeSnapshot(REPO_ROOT);
  if (source.errors.length) throw new Error(source.errors.join("\n"));
  const plans = [];
  for (const skill of new Set(targetSkills)) {
    if (!Object.hasOwn(SECTION_SPECS, skill)) throw new Error(`Unsupported ablation skill: ${skill}`);
    plans.push(...plansForSkill(skill, source.files.get(`skills/${skill}/SKILL.md`).toString("utf8")));
  }
  const runDir = createRunDirectory(outRoot);
  const candidates = [];
  for (const { text, ...plan } of plans) {
    const dir = path.join(runDir, plan.id);
    const entry = `skills/${plan.skill}/SKILL.md`;
    for (const [rel, data] of source.files) {
      const dest = path.join(dir, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, rel === entry ? text : data, { flag: "wx" });
    }
    const guard = guardWorkspace({ candidateRoot: dir });
    candidates.push({
      ...plan, dir, baseline_bytes: source.files.get(entry).length,
      candidate_bytes: Buffer.byteLength(text), net_bytes_delta: guard.net_entry_bytes_delta,
      guard_passed: guard.passed, snapshot_sha256: guard.snapshot_sha256,
      guard_errors: [...guard.skills.flatMap((s) => s.errors), ...guard.asset_errors, ...guard.coding_rules_errors],
    });
  }
  const manifest = {
    schema_version: 2, generated_at: new Date().toISOString(), out_root: runDir,
    baseline_sha256: source.sha256, target_skills: targetSkills, total_candidates: candidates.length,
    guard_passing_candidates: candidates.filter((c) => c.guard_passed).map((c) => c.id), candidates,
  };
  fs.writeFileSync(path.join(runDir, MANIFEST), JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
  return manifest;
}

// Both entry points verify the selected arm against the current sources and the
// freshly evaluated Gate 0. Historical manifests cannot authorize a model run.
function validateAblationArm(directory = process.env.HICODE_ABLATION_DIR) {
  if (!directory) throw new Error("Select a built candidate directory using HICODE_ABLATION_DIR or --ablation-dir");
  const dir = verifyOutputDir(directory);
  const manifestFile = path.join(path.dirname(dir), MANIFEST);
  const stat = fs.lstatSync(manifestFile, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.nlink !== 1) throw new Error("Missing or linked ablation manifest");
  const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  const id = path.basename(dir);
  const entry = manifest.candidates?.find((c) => c.id === id);
  if (manifest.schema_version !== 2 || !entry?.guard_passed || !manifest.guard_passing_candidates?.includes(id)) {
    throw new Error(`Ablation candidate absent from Gate 0 passing manifest: ${id}`);
  }
  const guard = guardWorkspace({ candidateRoot: dir });
  if (!guard.passed) throw new Error(`Ablation Gate 0 failed: ${id}`);
  if (guard.baseline_sha256 !== manifest.baseline_sha256 || guard.snapshot_sha256 !== entry.snapshot_sha256) {
    throw new Error(`Ablation baseline or candidate snapshot drift: ${id}`);
  }
  if (!Object.hasOwn(SECTION_SPECS, entry.skill)) throw new Error(`Invalid ablation skill: ${id}`);
  const rel = `skills/${entry.skill}/SKILL.md`;
  const source = readRuntimeSnapshot(REPO_ROOT);
  const plan = plansForSkill(entry.skill, source.files.get(rel).toString("utf8")).find((p) => p.id === id);
  if (!plan || plan.section_sha256 !== entry.section_sha256 || plan.section_id !== entry.section_id) {
    throw new Error(`Ablation section identity drift: ${id}`);
  }
  const candidate = readRuntimeSnapshot(dir);
  source.files.set(rel, Buffer.from(plan.text));
  for (const [file, expected] of source.files) {
    if (!candidate.files.get(file)?.equals(expected)) throw new Error(`Unexpected ablation change: ${file}`);
  }
  return dir;
}

function main(argv) {
  const skillsIdx = argv.indexOf("--skills");
  const outIdx = argv.indexOf("--out");
  const targetSkills = skillsIdx !== -1 && argv[skillsIdx + 1] ? argv[skillsIdx + 1].split(",") : ["tdd", "review"];
  const outRoot = outIdx !== -1 && argv[outIdx + 1] ? path.resolve(argv[outIdx + 1]) : undefined;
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

module.exports = { buildAblationCandidates, compressVerboseParagraphs, splitMarkdownSections, validateAblationArm, plansForSkill };
