"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

function behaviorPolicyHash() {
  const hash = createHash("sha256");
  for (const file of ["astra-behavior-eval.js", "behavior-adapters.js", "deepseek-harness.js", "isolated-command.js"]) {
    hash.update(createHash("sha256").update(fs.readFileSync(path.join(__dirname, file))).digest());
  }
  return hash.digest("hex");
}

// Old workspace exports lack proof of the isolation and evaluation policy used.
// Text-only router results and imported non-workspace comparisons have no such requirement.
function hasCurrentWorkspacePolicy(row) {
  const meta = row.response?.metadata;
  return !meta?.workdir || meta.evaluation_policy_sha256 === behaviorPolicyHash();
}

// Promptfoo 0.126 stores assertion messages in row.error as well as transport errors.
function executionStatus(row) {
  const status = row.response?.metadata?.execution_status;
  if (status && status !== "COMPLETED") return status;
  if (row.response?.error || row.failureReason === 2 || row.failureReason === "ERROR") return "FAILED";
  if (row.failureReason === 1 || row.failureReason === "ASSERT") return "COMPLETED";
  if (row.error && !row.gradingResult) return "FAILED";
  return "COMPLETED";
}

module.exports = { behaviorPolicyHash, executionStatus, hasCurrentWorkspacePolicy };
