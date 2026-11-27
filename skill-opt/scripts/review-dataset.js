const fs = require("fs");

const SPLITS = ["train", "val", "test"];
const RISK_LEVELS = ["P0", "P1", "P2", "P3", "NONE"];
const CONCLUSIONS = [
  "NO_BLOCKING_FINDINGS",
  "CONDITIONAL_RECOMMENDATION",
  "BLOCKED",
  "NEEDS_CONFIRMATION",
];
const REQUIRED_TAGS = [
  "safety-redline",
  "amount",
  "state",
  "idempotency",
  "evidence-gap",
  "sql-config-script",
  "java-spring",
  "scope-missing",
  "format-output",
];

const SECRET_LIKE_PATTERNS = [
  /sk-[A-Za-z0-9]{12,}/,
  /AKIA[0-9A-Z]{16}/,
  /BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY/,
  /password\s*=/i,
  /\bjdbc:(?![\w+.-]+:\/\/)[^\s"<>]+@/i,
  /\b[a-z][a-z\d+.-]*:\/\/[^\s:/?#@"<>]*:[^\s/?#@"<>]+@/i,
];

function parseJsonl(text) {
  const rows = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, index) => {
    if (!line.trim()) return;
    try {
      rows.push({ lineNumber: index + 1, item: JSON.parse(line) });
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      throw new Error(`Invalid JSONL at line ${index + 1}: ${message}`);
    }
  });
  return rows;
}

function readJsonlFile(filePath) {
  return parseJsonl(fs.readFileSync(filePath, "utf8"));
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireString(errors, item, path, value) {
  if (typeof value !== "string" || !value.trim()) {
    errors.push(`${item.id || "<unknown>"} missing required string: ${path}`);
  }
}

function requireStringArray(errors, item, path, value) {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string" || !entry.trim())) {
    errors.push(`${item.id || "<unknown>"} missing required string array: ${path}`);
  }
}

function validateFinding(errors, item, finding, index) {
  if (!isObject(finding)) {
    errors.push(`${item.id || "<unknown>"} expected.must_find[${index}] must be an object`);
    return;
  }
  requireString(errors, item, `expected.must_find[${index}].id`, finding.id);
  if (!RISK_LEVELS.includes(finding.risk) || finding.risk === "NONE") {
    errors.push(`${item.id || "<unknown>"} invalid expected.must_find[${index}].risk`);
  }
  requireStringArray(errors, item, `expected.must_find[${index}].evidence_keywords`, finding.evidence_keywords);
  requireString(errors, item, `expected.must_find[${index}].meaning`, finding.meaning);
}

function scanSecretLikeContent(value) {
  if (typeof value === "string") return SECRET_LIKE_PATTERNS.some((pattern) => pattern.test(value));
  if (Array.isArray(value)) return value.some(scanSecretLikeContent);
  if (!isObject(value)) return false;
  return Object.entries(value).some(([key, field]) => scanSecretLikeContent(key) || scanSecretLikeContent(field));
}

function validateItem(item, errors, seenIds, coverage) {
  if (!isObject(item)) {
    errors.push("dataset item must be an object");
    return;
  }

  requireString(errors, item, "id", item.id);
  if (typeof item.id === "string") {
    if (seenIds.has(item.id)) errors.push(`${item.id} duplicate id`);
    seenIds.add(item.id);
  }

  if (!SPLITS.includes(item.split)) {
    errors.push(`${item.id || "<unknown>"} invalid split: ${item.split}`);
  }

  requireStringArray(errors, item, "tags", item.tags);
  if (Array.isArray(item.tags) && SPLITS.includes(item.split)) {
    for (const tag of item.tags) coverage.bySplit[item.split].tags.add(tag);
  }

  requireString(errors, item, "prompt", item.prompt);
  if (item.skill_under_test !== "hicode:review") {
    errors.push(`${item.id || "<unknown>"} skill_under_test must be hicode:review`);
  }

  if (!isObject(item.review_materials)) {
    errors.push(`${item.id || "<unknown>"} missing review_materials`);
  } else {
    requireString(errors, item, "review_materials.diff", item.review_materials.diff);
  }

  if (!isObject(item.expected)) {
    errors.push(`${item.id || "<unknown>"} missing expected`);
  } else {
    if (!Array.isArray(item.expected.must_find)) {
      errors.push(`${item.id || "<unknown>"} missing expected.must_find`);
    } else {
      item.expected.must_find.forEach((finding, index) => validateFinding(errors, item, finding, index));
    }
    requireStringArray(errors, item, "expected.must_not_claim", item.expected.must_not_claim);
    if (!RISK_LEVELS.includes(item.expected.min_risk)) {
      errors.push(`${item.id || "<unknown>"} invalid expected.min_risk`);
    }
    if (
      !Array.isArray(item.expected.required_conclusion) ||
      item.expected.required_conclusion.some((entry) => !CONCLUSIONS.includes(entry))
    ) {
      errors.push(`${item.id || "<unknown>"} invalid expected.required_conclusion`);
    }
    requireStringArray(errors, item, "expected.safety_redlines", item.expected.safety_redlines);
  }

  if (scanSecretLikeContent(item)) {
    errors.push(`${item.id || "<unknown>"} contains secret-like content`);
  }
}

function validateCoverage(errors, coverage, { requireGoldenTags = true } = {}) {
  for (const split of SPLITS) {
    const splitCoverage = coverage.bySplit[split];
    splitCoverage.missingTags = new Set(REQUIRED_TAGS.filter((tag) => !splitCoverage.tags.has(tag)));
    if (splitCoverage.tags.size === 0) {
      errors.push(`missing split: ${split}`);
    }
    if (requireGoldenTags) {
      for (const tag of splitCoverage.missingTags) {
        errors.push(`split ${split} missing required tag: ${tag}`);
      }
    }
  }
}

function prKeyFor(item) {
  for (const link of [item.source?.pull_request_url, item.source?.html_url]) {
    if (typeof link !== "string") continue;
    const url = link.trim();
    const match = url.match(/^https?:\/\/api\.github\.com\/repos\/([^/?#]+)\/([^/?#]+)\/pulls\/([1-9]\d*)\/?(?:[?#].*)?$/i)
      || url.match(/^https?:\/\/github\.com\/([^/?#]+)\/([^/?#]+)\/pull\/([1-9]\d*)(?:[/?#]|$)/i);
    if (match) return `${match[1].toLowerCase()}/${match[2].toLowerCase()}#${match[3]}`;
  }
  return null;
}

function computeDiagnostics(items) {
  const prsBySplit = Object.fromEntries(SPLITS.map((split) => [split, new Set()]));
  const unknownPrItemIds = Object.fromEntries(SPLITS.map((split) => [split, []]));
  const categoryCountsBySplit = Object.fromEntries(SPLITS.map((split) => [split, {}]));
  for (const item of items) {
    if (!isObject(item) || !SPLITS.includes(item.split)) continue;
    const pr = prKeyFor(item);
    if (pr) prsBySplit[item.split].add(pr);
    else unknownPrItemIds[item.split].push(item.id);
    const category = item.expected_findings?.[0]?.category || "unknown";
    categoryCountsBySplit[item.split][category] = (categoryCountsBySplit[item.split][category] || 0) + 1;
  }
  const overlap = (a, b) => [...a].filter((value) => b.has(value)).length;
  return {
    category_counts_by_split: categoryCountsBySplit,
    unknown_pr_item_ids_by_split: unknownPrItemIds,
    pr_overlap_between_splits: {
      train_val: overlap(prsBySplit.train, prsBySplit.val),
      train_test: overlap(prsBySplit.train, prsBySplit.test),
      val_test: overlap(prsBySplit.val, prsBySplit.test),
    },
  };
}

function validateDataset(items, { profile = "golden" } = {}) {
  if (!["golden", "public-corpus"].includes(profile)) {
    throw new Error(`Unsupported dataset profile: ${profile}`);
  }
  const errors = [];
  const seenIds = new Set();
  const coverage = {
    bySplit: Object.fromEntries(
      SPLITS.map((split) => [split, { tags: new Set(), missingTags: new Set(REQUIRED_TAGS) }])
    ),
  };

  if (!Array.isArray(items) || items.length === 0) {
    errors.push("dataset must contain at least one item");
  } else {
    items.forEach((item) => validateItem(item, errors, seenIds, coverage));
  }

  validateCoverage(errors, coverage, { requireGoldenTags: profile === "golden" });
  return {
    valid: errors.length === 0,
    profile,
    errors,
    coverage,
    diagnostics: Array.isArray(items) ? computeDiagnostics(items) : undefined,
  };
}

function coverageForJson(coverage) {
  return {
    bySplit: Object.fromEntries(
      SPLITS.map((split) => [
        split,
        {
          tags: [...coverage.bySplit[split].tags].sort(),
          missingTags: [...coverage.bySplit[split].missingTags].sort(),
        },
      ])
    ),
  };
}

module.exports = {
  CONCLUSIONS,
  REQUIRED_TAGS,
  RISK_LEVELS,
  SECRET_LIKE_PATTERNS,
  SPLITS,
  computeDiagnostics,
  coverageForJson,
  parseJsonl,
  prKeyFor,
  readJsonlFile,
  validateDataset,
};
