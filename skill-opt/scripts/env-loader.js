"use strict";

// Management-side local .env loader & dynamic model resolver for skill-opt.
// Never prints, logs, or returns secret values; skips repo .env during node:test runs.

const fs = require("node:fs");
const path = require("node:path");

const REPO_ROOT = path.resolve(__dirname, "../..");
const DEFAULT_ENV_PATH = path.join(REPO_ROOT, ".env");

const ALLOWED_KEYS = new Set([
  "CODEX_MODEL",
  "CODEX_JUDGE_MODEL",
  "DEEPSEEK_API_KEY",
  "DEEPSEEK_BASE_URL",
  "DEEPSEEK_MODEL",
  "DEEPSEEK_MAX_TURNS",
  "JUDGE_BACKEND",
  "JUDGE_API_KEY",
  "JUDGE_BASE_URL",
  "JUDGE_MODEL",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GEMINI_MODEL",
  "PROMPTFOO_DISABLE_TELEMETRY",
  "PROMPTFOO_CONFIG_DIR",
  "HICODE_SPLIT",
  "HICODE_SKILL",
  "HICODE_LIMIT",
  "HICODE_RUN_MODE",
]);

const SECRET_ENV_KEYS = [
  "DEEPSEEK_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "JUDGE_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
];

let defaultLoaded = false;

function parseDotEnvText(text) {
  const entries = [];
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const cleaned = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eq = cleaned.indexOf("=");
    if (eq <= 0) continue;
    const key = cleaned.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = cleaned.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    } else {
      const commentIdx = value.indexOf(" #");
      if (commentIdx !== -1) value = value.slice(0, commentIdx).trim();
    }
    entries.push([key, value]);
  }
  return entries;
}

function loadLocalEnv({ envPath = DEFAULT_ENV_PATH, targetEnv = process.env, force = false } = {}) {
  if (!force && envPath === DEFAULT_ENV_PATH) {
    if (defaultLoaded) return { loaded: false, loaded_keys: [] };
    if (process.env.NODE_TEST_CONTEXT || process.env.HICODE_SKIP_DOTENV === "1") {
      return { loaded: false, loaded_keys: [] };
    }
    defaultLoaded = true;
  }
  if (!fs.existsSync(envPath)) return { loaded: false, loaded_keys: [] };
  const text = fs.readFileSync(envPath, "utf8");
  const loadedKeys = [];
  for (const [key, value] of parseDotEnvText(text)) {
    if (!ALLOWED_KEYS.has(key)) continue;
    if (!value) continue;
    if (typeof targetEnv[key] === "string" && targetEnv[key].trim() !== "") continue;
    targetEnv[key] = value;
    loadedKeys.push(key);
  }
  return { loaded: true, loaded_keys: loadedKeys };
}

function stripSecretsFromEnv(baseEnv = process.env) {
  const env = { ...baseEnv };
  for (const key of SECRET_ENV_KEYS) delete env[key];
  return env;
}

function getCodexConfig(env = process.env) {
  loadLocalEnv({ targetEnv: env });
  const model = (env.CODEX_MODEL || "").trim() || "gpt-6-astra";
  const judgeModel = (env.CODEX_JUDGE_MODEL || "").trim() || model;
  return { model, judgeModel };
}

function getDeepSeekConfig(env = process.env) {
  loadLocalEnv({ targetEnv: env });
  const model = (env.DEEPSEEK_MODEL || "").trim() || "deepseek-flash";
  const baseUrl = (env.DEEPSEEK_BASE_URL || "").trim() || "https://api.deepseek.com/v1";
  const apiKey = (env.DEEPSEEK_API_KEY || "").trim();
  const maxTurns = Math.max(1, Number(env.DEEPSEEK_MAX_TURNS || 24) || 24);
  return { model, baseUrl, apiKey, maxTurns };
}

function getJudgeConfig(env = process.env) {
  loadLocalEnv({ targetEnv: env });
  const model = (env.JUDGE_MODEL || "").trim() || (env.GEMINI_MODEL || "").trim() || "gemini-2.5-pro";
  const isGeminiModel = /^gemini/i.test(model);
  const explicitBackend = (env.JUDGE_BACKEND || "").trim().toLowerCase();
  const judgeApiKey = (env.JUDGE_API_KEY || "").trim();
  const geminiApiKey = (env.GEMINI_API_KEY || env.GOOGLE_API_KEY || "").trim();
  const deepseekApiKey = (env.DEEPSEEK_API_KEY || "").trim();

  let backend = explicitBackend;
  if (!backend) {
    if (judgeApiKey) backend = "http";
    else if (isGeminiModel && geminiApiKey) backend = "http";
    else if (!isGeminiModel && deepseekApiKey) backend = "http";
    else if (isGeminiModel) backend = "gemini";
    else backend = "http";
  }

  const baseUrl =
    (env.JUDGE_BASE_URL || "").trim() ||
    (isGeminiModel
      ? "https://generativelanguage.googleapis.com/v1beta/openai"
      : ((env.DEEPSEEK_BASE_URL || "").trim() || "https://api.deepseek.com/v1"));

  const apiKey =
    judgeApiKey ||
    (isGeminiModel ? geminiApiKey : deepseekApiKey);

  return { backend, model, baseUrl, apiKey, isGeminiModel };
}

module.exports = {
  ALLOWED_KEYS,
  DEFAULT_ENV_PATH,
  SECRET_ENV_KEYS,
  getCodexConfig,
  getDeepSeekConfig,
  getJudgeConfig,
  loadLocalEnv,
  parseDotEnvText,
  stripSecretsFromEnv,
};
