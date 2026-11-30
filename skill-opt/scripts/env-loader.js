"use strict";

// Management configuration comes exclusively from the caller environment.
function getCodexConfig(env = process.env) {
  const model = (env.CODEX_MODEL || "").trim() || "gpt-6-astra";
  const judgeModel = (env.CODEX_JUDGE_MODEL || "").trim() || model;
  return { model, judgeModel };
}

function getDeepSeekConfig(env = process.env) {
  const model = (env.DEEPSEEK_MODEL || "").trim() || "deepseek-flash";
  const baseUrl = (env.DEEPSEEK_BASE_URL || "").trim() || "https://api.deepseek.com/v1";
  const apiKey = (env.DEEPSEEK_API_KEY || "").trim();
  const maxTurns = Math.max(1, Number(env.DEEPSEEK_MAX_TURNS || 24) || 24);
  return { model, baseUrl, apiKey, maxTurns };
}

function getJudgeConfig(env = process.env) {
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
  getCodexConfig,
  getDeepSeekConfig,
  getJudgeConfig,
};
