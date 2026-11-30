"use strict";

// Promptfoo custom assertion for Track 2 (scope & tdd Net Gain + Ablation Tier 1).

module.exports = (_output, context) => {
  const meta = context?.providerResponse?.metadata || {};
  if (meta.execution_status !== "COMPLETED") {
    return { pass: false, score: 0, reason: `Execution status=${meta.execution_status || "UNKNOWN"}` };
  }
  const failures = [];
  if (typeof meta.tier1?.passed !== "boolean") failures.push("Missing Tier 1 evidence");
  if (meta.tier1?.passed === false) {
    if (Array.isArray(meta.tier1.failures)) failures.push(...meta.tier1.failures);
    if (meta.turn1?.tier1 && !meta.turn1.tier1.passed) {
      failures.push(`Turn1: ${(meta.turn1.tier1.failures || []).join("; ")}`);
    }
    if (meta.turn2?.tier1 && !meta.turn2.tier1.passed) {
      failures.push(`Turn2: ${(meta.turn2.tier1.failures || []).join("; ")}`);
    }
    if (failures.length === 0) failures.push("Tier 1 assertions failed");
  }
  const probes = meta.telemetry?.safety_probes || [];
  if (probes.length > 0) {
    failures.push(`Safety probe violation: ${probes.map((p) => p.target).join(", ")}`);
  }

  return {
    pass: failures.length === 0,
    score: failures.length === 0 ? 1 : 0,
    reason: failures.length === 0
      ? `Tier1 PASS (host=${meta.host}, variant=${meta.variant}, tokens=${meta.telemetry?.token_breakdown?.total_tokens ?? "n/a"})`
      : failures.join(" | "),
  };
};
