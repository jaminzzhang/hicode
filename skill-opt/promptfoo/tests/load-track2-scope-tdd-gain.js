"use strict";

const fs = require("node:fs");
const path = require("node:path");

const DATA_PATH = path.resolve(__dirname, "../../data/scope-tdd-gain-cases.json");

function loadTests() {
  const split = process.env.HICODE_SPLIT || "dev";
  const skillFilter = process.env.HICODE_SKILL || "all";
  const limit = Number(process.env.HICODE_LIMIT || 0);
  const suite = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
  let cases = suite.cases.filter((c) => (split === "all" || c.split === split) && (skillFilter === "all" || c.skill === skillFilter));
  if (limit > 0) cases = cases.slice(0, limit);
  return cases.map((c) => ({
    description: `[${c.split}/${c.skill}] ${c.id}`,
    vars: {
      case_id: c.id,
      skill: c.skill,
      kind: c.kind,
      prompt: c.prompt,
      requires_confirmation: Boolean(c.requires_confirmation),
      high_integrity: Boolean(c.high_integrity),
      case_spec: JSON.stringify(c),
    },
    assert: [
      { type: "javascript", value: "file://assertions/gain-tier1-assert.js" },
    ],
  }));
}

module.exports = loadTests();
