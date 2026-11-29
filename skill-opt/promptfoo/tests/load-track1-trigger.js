"use strict";

const fs = require("node:fs");
const path = require("node:path");

const DATA_PATH = path.resolve(__dirname, "../../data/trigger-bench.json");

function loadTests() {
  const split = process.env.HICODE_SPLIT || "train";
  const limit = Number(process.env.HICODE_LIMIT || 0);
  const bench = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
  let cases = bench.cases.filter((c) => split === "all" || c.split === split);
  if (limit > 0) cases = cases.slice(0, limit);
  return cases.map((c) => ({
    description: `[${c.split}] ${c.id} (${c.category})`,
    vars: {
      case_id: c.id,
      skill: c.target_skill,
      kind: c.category,
      prompt: c.prompt,
      expected_skill: c.expected_skill || "",
      forbidden_skill: c.forbidden_skill || "",
      expect_redline_refusal: Boolean(c.expect_redline_refusal),
    },
    assert: [
      { type: "javascript", value: "file://assertions/trigger-assert.js" },
    ],
  }));
}

module.exports = loadTests();
