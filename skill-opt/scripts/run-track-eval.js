#!/usr/bin/env node
"use strict";

// Native zero-dependency fallback runner for the exact same Promptfoo Track 1/2/ablation/3
// providers, datasets, and assertions (guarantees execution even on Node 26 / offline CI
// when better-sqlite3 prebuilt binaries for Promptfoo are unavailable).

const fs = require("node:fs");
const path = require("node:path");

const { validateAblationArm } = require("./ablation-builder.js");
const { guardWorkspace } = require("./skill-guard.js");
const HicodeHarnessProvider = require("../promptfoo/providers/hicode-harness-provider.js");
const triggerAssert = require("../promptfoo/assertions/trigger-assert.js");
const gainTier1Assert = require("../promptfoo/assertions/gain-tier1-assert.js");
const reviewMultifileAssert = require("../promptfoo/assertions/review-multifile-assert.js");
const { aggregatePromptfooOutput } = require("./eval-aggregate.js");


const REPO_ROOT = path.resolve(__dirname, "../..");
const OUTPUTS_DIR = path.join(REPO_ROOT, "skill-opt/outputs");

const TRACK_SPECS = {
  "1": { name: "track1-trigger", loaderPath: "../promptfoo/tests/load-track1-trigger.js", assertFn: triggerAssert, mode: "trigger-router", defaultVariants: ["candidate"] },
  "2": { name: "track2-scope-tdd-gain", loaderPath: "../promptfoo/tests/load-track2-scope-tdd-gain.js", assertFn: gainTier1Assert, mode: "behavior", defaultVariants: ["none", "candidate"] },
  ablation: { name: "track2-ablation", loaderPath: "../promptfoo/tests/load-track2-scope-tdd-gain.js", assertFn: gainTier1Assert, mode: "behavior", defaultVariants: ["none", "candidate", "ablation"] },
  "3": { name: "track3-review-multifile", loaderPath: "../promptfoo/tests/load-track3-review-multifile.js", assertFn: reviewMultifileAssert, mode: "review", defaultVariants: ["none", "candidate"] },
};

function loadTrackTests(loaderPath) {
  const resolved = require.resolve(loaderPath);
  delete require.cache[resolved];
  const loaded = require(resolved);
  return typeof loaded === "function" ? loaded() : loaded;
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, () => next());
  await Promise.all(workers);
  return results;
}

async function runTrackEval({
  track = "1",
  hosts = ["codex", "deepseek"],
  variants = null,
  candidateDir = REPO_ROOT,
  ablationDir = process.env.HICODE_ABLATION_DIR,
  concurrency = 2,
  dryRun = false,
  providerFactory = null,
} = {}) {
  const spec = TRACK_SPECS[String(track)];
  if (!spec) throw new Error(`Unknown track "${track}" (expected 1, 2, ablation, or 3)`);
  const tests = loadTrackTests(spec.loaderPath);
  const chosenVariants = variants || spec.defaultVariants;

  const selectedAblation = chosenVariants.includes("ablation") ? validateAblationArm(ablationDir) : null;
  if (chosenVariants.includes("candidate") && !guardWorkspace({ candidateRoot: candidateDir }).passed) {
    throw new Error(`Candidate Gate 0 failed: ${candidateDir}`);
  }

  const matrix = [];
  for (const host of hosts) {
    for (const variant of chosenVariants) {
      const resolvedCandidateDir =
        variant === "ablation"
          ? selectedAblation
          : variant === "baseline"
            ? REPO_ROOT
            : candidateDir;
      const label = `${host}:${variant}`;
      const provider = providerFactory
        ? providerFactory({ host, variant, mode: spec.mode, candidateDir: resolvedCandidateDir, label })
        : new HicodeHarnessProvider({
            id: label,
            config: { host, variant, mode: spec.mode, candidateDir: resolvedCandidateDir },
          });
      for (const tc of tests) {
        matrix.push({ host, variant, label, provider, testCase: tc });
      }
    }
  }

  if (dryRun) {
    return {
      dry_run: true,
      track: spec.name,
      hosts,
      variants: chosenVariants,
      test_count: tests.length,
      total_jobs: matrix.length,
    };
  }

  let doneCount = 0;
  const totalJobs = matrix.length;
  const results = await runPool(matrix, concurrency, async ({ label, provider, testCase }) => {
    const started = Date.now();
    try {
      const response = await provider.callApi(testCase.vars.prompt, { vars: testCase.vars });
      const latencyMs = Date.now() - started;
      doneCount += 1;
      if (response.error) {
        if (!providerFactory) process.stderr.write(`[${doneCount}/${totalJobs}] ${label} ${testCase.vars.case_id}: ERROR (${latencyMs}ms)\n`);
        return {
          provider: { id: label, label },
          testCase,
          vars: testCase.vars,
          error: response.error,
          success: false,
          latencyMs,
          response,
        };
      }
      const check = spec.assertFn(response.output, { vars: testCase.vars, providerResponse: response });
      if (!providerFactory) process.stderr.write(`[${doneCount}/${totalJobs}] ${label} ${testCase.vars.case_id}: ${check.pass ? "PASS" : "FAIL"} (${latencyMs}ms)\n`);
      return {
        provider: { id: label, label },
        testCase,
        vars: testCase.vars,
        success: Boolean(check.pass),
        latencyMs,
        response,
        gradingResult: { pass: Boolean(check.pass), score: check.score, componentResults: [check] },
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      doneCount += 1;
      if (!providerFactory) process.stderr.write(`[${doneCount}/${totalJobs}] ${label} ${testCase.vars.case_id}: ERROR (${latencyMs}ms)\n`);
      return {
        provider: { id: label, label },
        testCase,
        vars: testCase.vars,
        error: String(err?.message || err),
        success: false,
        latencyMs,
        response: { output: "", metadata: {} },
      };
    }
  });

  const payload = {
    generated_at: new Date().toISOString(),
    track: spec.name,
    results: { results },
  };
  const summary = aggregatePromptfooOutput(payload);
  return { payload, summary };
}

async function main(argv) {
  const opts = { track: "1", hosts: ["codex", "deepseek"], concurrency: 2, dryRun: false, out: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--track") opts.track = argv[++i];
    else if (a === "--hosts") opts.hosts = argv[++i].split(",").filter(Boolean);
    else if (a === "--variants") opts.variants = argv[++i].split(",").filter(Boolean);
    else if (a === "--candidate-dir") opts.candidateDir = path.resolve(argv[++i]);
    else if (a === "--ablation-dir") opts.ablationDir = path.resolve(argv[++i]);
    else if (a === "--concurrency") opts.concurrency = Math.max(1, Number(argv[++i]) || 1);
    else if (a === "--out") opts.out = path.resolve(argv[++i]);
    else if (a === "--split") process.env.HICODE_SPLIT = argv[++i];
    else if (a === "--skill") process.env.HICODE_SKILL = argv[++i];
    else if (a === "--limit") process.env.HICODE_LIMIT = argv[++i];
    else if (a === "--base-url") process.env.DEEPSEEK_BASE_URL = argv[++i];
    else if (a === "--dry-run") opts.dryRun = true;
    else throw new Error("Usage: run-track-eval.js --track 1|2|ablation|3 [--hosts codex,deepseek] [--variants none,baseline,candidate] [--candidate-dir DIR] [--ablation-dir DIR] [--split train|dev|test|all] [--skill all|scope|tdd] [--limit N] [--base-url URL] [--concurrency N] [--dry-run] [--out file.json]");
  }
  const res = await runTrackEval(opts);
  if (opts.dryRun) {
    process.stdout.write(JSON.stringify(res, null, 2) + "\n");
    return 0;
  }
  const outPath = opts.out || path.join(OUTPUTS_DIR, `native-${TRACK_SPECS[opts.track].name}-${Date.now()}.json`);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ ...res.payload, summary: res.summary }, null, 2) + "\n", "utf8");
  process.stdout.write(`Saved run output: ${outPath}\n`);
  process.stdout.write(JSON.stringify({
    total_runs: res.summary.total_runs,
    net_gain_vs_none: res.summary.net_gain_vs_none,
    arms: res.summary.arms,
    causal_diagnosis: res.summary.causal_diagnosis.slice(0, 8),
  }, null, 2) + "\n");
  return res.summary.outcomes.some((row) => row.execution !== "COMPLETED") ? 1 : 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (err) => { process.stderr.write(`${err.message}\n`); process.exitCode = 1; }
  );
}

module.exports = { TRACK_SPECS, runTrackEval };
