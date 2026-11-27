#!/usr/bin/env node
const {
  coverageForJson,
  readJsonlFile,
  validateDataset,
} = require("./review-dataset.js");

function parseArgs(argv) {
  let filePath = "";
  let profile = "golden";
  for (let index = 2; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--profile") {
      const value = argv[++index];
      if (!value || !["golden", "public-corpus"].includes(value)) {
        throw new Error(`Invalid --profile value: ${value || "<missing>"}. Expected golden or public-corpus.`);
      }
      profile = value;
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!filePath) {
      filePath = arg;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }
  return { filePath, profile };
}

function main(argv) {
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.stderr.write("Usage: node skill-opt/scripts/validate-review-dataset.js [--profile golden|public-corpus] <items.jsonl>\n");
    return 2;
  }
  if (!parsed.filePath) {
    process.stderr.write("Usage: node skill-opt/scripts/validate-review-dataset.js [--profile golden|public-corpus] <items.jsonl>\n");
    return 2;
  }

  const rows = readJsonlFile(parsed.filePath);
  const result = validateDataset(rows.map((row) => row.item), { profile: parsed.profile });
  const output = {
    valid: result.valid,
    profile: result.profile,
    item_count: rows.length,
    errors: result.errors,
    coverage: coverageForJson(result.coverage),
    ...(parsed.profile === "public-corpus" ? { diagnostics: result.diagnostics } : {}),
  };
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  return result.valid ? 0 : 1;
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv);
  } catch (error) {
    process.stderr.write(`${error && error.message ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

module.exports = { main };
