#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const {
  REPOS,
  SPLITS,
  TARGET_COUNTS,
  computeDatasetStats,
  normalizeExistingItem,
  toItem,
  validComment,
} = require("./review-dataset2-transform.js");

const OUTPUT_ROOT = path.resolve("skill-opt/data/review-dataset2");
const RETRIEVED_AT = new Date().toISOString().slice(0, 10);

function curlJson(url) {
  const text = execFileSync("curl", ["--noproxy", "*", "--connect-timeout", "8", "--max-time", "20", "-sL", url], {
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 20,
  });
  const parsed = JSON.parse(text);
  if (parsed && parsed.message && !Array.isArray(parsed)) {
    throw new Error(`${url}: ${parsed.message}`);
  }
  return parsed;
}

function fetchCandidates() {
  const candidates = [];
  for (const repoInfo of REPOS) {
    for (let page = 1; page <= 4; page += 1) {
      const url = `https://api.github.com/repos/${repoInfo.repo}/pulls/comments?per_page=100&page=${page}&sort=created&direction=desc`;
      process.stderr.write(`fetch ${repoInfo.repo} page ${page}\n`);
      let comments;
      try {
        comments = curlJson(url);
      } catch (error) {
        process.stderr.write(`skip ${repoInfo.repo} page ${page}: ${error.message}\n`);
        continue;
      }
      if (!Array.isArray(comments) || comments.length === 0) break;
      for (const comment of comments) {
        if (validComment(comment)) candidates.push({ comment, repoInfo });
      }
    }
  }
  return candidates;
}

function splitCandidates(candidates, retrievedAt = RETRIEVED_AT) {
  const total = Object.values(TARGET_COUNTS).reduce((sum, count) => sum + count, 0);
  if (candidates.length < total) {
    throw new Error(`Need ${total} candidates, got ${candidates.length}`);
  }
  const selected = candidates.slice(0, total);
  const items = [];
  let cursor = 0;
  for (const split of SPLITS) {
    const count = TARGET_COUNTS[split];
    for (let offset = 0; offset < count; offset += 1) {
      const entry = selected[cursor];
      items.push(toItem(entry.comment, entry.repoInfo, offset, split, retrievedAt));
      cursor += 1;
    }
  }
  return items;
}

function buildManifest(items, existingManifest = {}) {
  const stats = computeDatasetStats(items);
  return {
    generated_at: existingManifest.generated_at || new Date().toISOString(),
    retrieved_at: existingManifest.retrieved_at || RETRIEVED_AT,
    target_counts: TARGET_COUNTS,
    actual_counts_by_repo: stats.actual_counts_by_repo,
    sources: REPOS.map((repo) => ({
      repo: repo.repo,
      license: repo.license,
      api: `https://api.github.com/repos/${repo.repo}/pulls/comments`,
      html: `https://github.com/${repo.repo}/pulls`,
      tech_stack: repo.techStack,
      domain: repo.domain,
    })),
    category_counts: stats.category_counts,
    category_counts_by_split: stats.category_counts_by_split,
    tag_coverage_by_split: stats.tag_coverage_by_split,
    pr_overlap_between_splits: stats.pr_overlap_between_splits,
    unknown_pr_item_ids_by_split: stats.unknown_pr_item_ids_by_split,
  };
}

function writeOutputs(items, { outputRoot = OUTPUT_ROOT, existingManifest = {} } = {}) {
  fs.mkdirSync(outputRoot, { recursive: true });
  for (const split of SPLITS) {
    const dir = path.join(outputRoot, split);
    fs.mkdirSync(dir, { recursive: true });
    const splitItems = items.filter((item) => item.split === split);
    fs.writeFileSync(path.join(dir, "items.json"), `${JSON.stringify(splitItems, null, 2)}\n`);
  }
  fs.writeFileSync(
    path.join(outputRoot, "items.jsonl"),
    `${items.map((item) => JSON.stringify(item)).join("\n")}\n`
  );
  const manifest = buildManifest(items, existingManifest);
  fs.writeFileSync(path.join(outputRoot, "source-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

function normalizeExistingOutputs(outputRoot = OUTPUT_ROOT) {
  const jsonlPath = path.join(outputRoot, "items.jsonl");
  const manifestPath = path.join(outputRoot, "source-manifest.json");
  const existingManifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, "utf8"))
    : {};
  const items = fs
    .readFileSync(jsonlPath, "utf8")
    .trim()
    .split(/\n/)
    .filter(Boolean)
    .map((line) => normalizeExistingItem(JSON.parse(line)));
  const manifest = writeOutputs(items, { outputRoot, existingManifest });
  process.stdout.write(
    `${JSON.stringify(
      {
        output_root: outputRoot,
        normalized: items.length,
        actual_counts_by_repo: manifest.actual_counts_by_repo,
        category_counts: manifest.category_counts,
        pr_overlap_between_splits: manifest.pr_overlap_between_splits,
        unknown_pr_item_ids_by_split: manifest.unknown_pr_item_ids_by_split,
      },
      null,
      2
    )}\n`
  );
  return { items, manifest };
}

function main() {
  if (process.argv.includes("--normalize-existing")) {
    normalizeExistingOutputs();
    return;
  }
  const candidates = fetchCandidates();
  const items = splitCandidates(candidates);
  const manifest = writeOutputs(items);
  process.stdout.write(
    `${JSON.stringify(
      {
        output_root: OUTPUT_ROOT,
        candidates: candidates.length,
        written: items.length,
        splits: Object.fromEntries(SPLITS.map((split) => [split, items.filter((item) => item.split === split).length])),
        pr_overlap_between_splits: manifest.pr_overlap_between_splits,
        unknown_pr_item_ids_by_split: manifest.unknown_pr_item_ids_by_split,
      },
      null,
      2
    )}\n`
  );
}

if (require.main === module) {
  main();
}

module.exports = { buildManifest, normalizeExistingOutputs, splitCandidates, writeOutputs };
