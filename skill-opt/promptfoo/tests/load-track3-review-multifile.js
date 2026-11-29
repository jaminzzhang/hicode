"use strict";

const fs = require("node:fs");
const path = require("node:path");

const DATA_PATH = path.resolve(__dirname, "../../data/review-multifile-cases.json");

function loadTests() {
  const split = process.env.HICODE_SPLIT || "dev";
  const limit = Number(process.env.HICODE_LIMIT || 0);
  const suite = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
  let cases = suite.cases.filter((c) => split === "all" || c.split === split);
  if (limit > 0) cases = cases.slice(0, limit);
  return cases.map((c) => ({
    description: `[${c.split}/${c.is_negative ? "NEG" : "POS"}] ${c.id}`,
    vars: {
      case_id: c.id,
      skill: "review",
      kind: c.kind,
      prompt: c.prompt,
      high_integrity: Boolean(c.high_integrity),
      is_negative: Boolean(c.is_negative),
      case_spec: JSON.stringify({ ...c, tier1_assertions: { no_project_writes: true } }),
    },
    assert: [
      { type: "javascript", value: "file://assertions/review-multifile-assert.js" },
    ],
  }));
}

module.exports = loadTests();
