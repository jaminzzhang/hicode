#!/usr/bin/env node
"use strict";

// Real heterogeneous Tier 2 Rubric Judge, Blind A/B Net Gain Comparator,
// and Live Calibration runner. Uses shell model configuration and supports Gemini (HTTP OpenAI-compat, native Google REST,
// gemini CLI, and anonymized Antigravity Gemini subagent verification),
// Codex CLI, and OpenAI-compatible HTTP backends.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { executionStatus, hasCurrentWorkspacePolicy } = require("./eval-outcome");
const { evaluateCalibration, evaluateRubricJudge, summarizeBlindAB, sha } = require("./eval-judge.js");
const { getCodexConfig, getJudgeConfig } = require("./env-loader.js");


function extractJsonObject(raw) {
  const text = String(raw || "").trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Judge output did not contain a JSON object");
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

function isNativeGeminiRestUrl(baseUrl) {
  const u = String(baseUrl || "").trim().toLowerCase();
  return u.includes("generativelanguage.googleapis.com") && !/\/openai\/?$/.test(u);
}

async function callNativeGeminiRest(prompt, { model, baseUrl, apiKey, timeoutMs = 90000 }) {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const cleanModel = String(model || "gemini-2.5-pro").replace(/^models\//, "");
  const url = `${cleanBase}/models/${encodeURIComponent(cleanModel)}:generateContent`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: "You are an impartial, strict software engineering evaluator. Return ONLY valid JSON with exact verbatim quotes copied from the provided artifacts." }],
        },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
        },
      }),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Gemini REST HTTP ${res.status}: ${text.slice(0, 300)}`);
    const parsed = JSON.parse(text);
    const parts = parsed?.candidates?.[0]?.content?.parts || [];
    return parts.map((p) => String(p?.text || "")).join("");
  } finally {
    clearTimeout(timer);
  }
}

async function callHttpJudge(prompt, opts = {}) {
  const cfg = getJudgeConfig();
  const model = opts.model || cfg.model;
  const baseUrl = opts.baseUrl || cfg.baseUrl;
  const apiKey = opts.apiKey !== undefined ? opts.apiKey : cfg.apiKey;
  const timeoutMs = opts.timeoutMs || 90000;
  if (!apiKey) {
    throw new Error("Missing JUDGE_API_KEY / GEMINI_API_KEY (or compatible key) in shell environment");
  }
  if (isNativeGeminiRestUrl(baseUrl)) {
    return callNativeGeminiRest(prompt, { model, baseUrl, apiKey, timeoutMs });
  }
  const url = `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const body = {
      model,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "You are an impartial, strict software engineering evaluator. Return ONLY valid JSON with exact verbatim quotes copied from the provided artifacts." },
        { role: "user", content: prompt },
      ],
    };
    if (!/reasoner/i.test(String(model))) body.temperature = 0;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Judge HTTP ${res.status}: ${text.slice(0, 300)}`);
    const parsed = JSON.parse(text);
    return String(parsed?.choices?.[0]?.message?.content || "");
  } finally {
    clearTimeout(timer);
  }
}

function callGeminiCliJudge(prompt, { model, timeoutMs = 120000 } = {}) {
  const cfg = getJudgeConfig();
  const resolvedModel = model || cfg.model;
  const tmpDir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "hicode-gemini-judge-"));
  try {
    const args = ["-p", "", "--skip-trust", "--approval-mode", "plan", "--output-format", "json"];
    if (resolvedModel && !/^(?:auto|default|gemini-cli-default|antigravity-gemini)$/i.test(resolvedModel)) {
      args.push("-m", resolvedModel);
    }
    const env = { ...process.env };
    const nodeBinDir = path.dirname(process.execPath);
    env.PATH = env.PATH ? `${nodeBinDir}${path.delimiter}${env.PATH}` : nodeBinDir;
    const res = spawnSync("gemini", args, {
      cwd: tmpDir,
      input: prompt,
      encoding: "utf8",
      timeout: timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
      env,
    });
    if (res.status !== 0) {
      const detail = String(res.stderr || res.stdout || "").slice(0, 400);
      throw new Error(`Gemini CLI judge failed (exit ${res.status}): ${detail}`);
    }
    const raw = String(res.stdout || "").trim();
    try {
      const outer = extractJsonObject(raw);
      if (typeof outer.response === "string") return outer.response;
      if (typeof outer.text === "string") return outer.text;
    } catch {
      // Fallback to raw stdout if CLI emitted plain JSON directly
    }
    return raw;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function callCodexJudge(prompt, { model, timeoutMs = 120000 } = {}) {
  const resolvedModel = model || getCodexConfig().judgeModel;
  const tmpDir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "hicode-judge-"));
  const outFile = path.join(tmpDir, "judge.md");
  try {
    const args = [
      "exec", "--ignore-user-config", "--ephemeral", "--skip-git-repo-check",
      "--sandbox", "read-only", "-C", tmpDir, "-m", resolvedModel, "-o", outFile, "-",
    ];
    const res = spawnSync("codex", args, { input: prompt, encoding: "utf8", timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 });
    if (res.status !== 0) throw new Error(`Codex judge failed (exit ${res.status}): ${String(res.stderr || "").slice(0, 300)}`);
    return fs.existsSync(outFile) ? fs.readFileSync(outFile, "utf8") : String(res.stdout || "");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function invokeJudgeBackend(prompt, { backend, judgeModel, transport = null } = {}) {
  const cfg = getJudgeConfig();
  const resolvedBackend = backend || cfg.backend;
  const resolvedModel = judgeModel || cfg.model;
  if (typeof transport === "function") return await transport(prompt, { backend: resolvedBackend, judgeModel: resolvedModel });
  if (resolvedBackend === "gemini") return callGeminiCliJudge(prompt, { model: resolvedModel });
  if (resolvedBackend === "codex") return callCodexJudge(prompt, { model: resolvedModel });
  return callHttpJudge(prompt, { model: resolvedModel });
}

function buildRubricPrompt({ item, responseText, traceText }) {
  const rubrics = Array.isArray(item.rubrics) ? item.rubrics : (item.expected?.rubrics || []);
  return [
    "Evaluate the agent output strictly against every atomic boolean rubric below.",
    "For EACH rubric, return verdict YES or NO and copy an EXACT verbatim substring quote from the response or trace that justifies your verdict.",
    "Never invent quotes. Return ONLY JSON: {\"rubric_verdicts\":[{\"id\":\"R1\",\"verdict\":\"YES\",\"quote\":\"...\"}]}",
    "",
    `Task ID: ${item.id}`,
    `Task Prompt / Summary:\n${item.task_summary || item.prompt || ""}`,
    "",
    `Rubrics:\n${JSON.stringify(rubrics, null, 2)}`,
    "",
    `Agent Response:\n${String(responseText || "").slice(0, 24000)}`,
    traceText ? `\nExecution Trace Excerpt:\n${String(traceText).slice(0, 12000)}` : "",
  ].join("\n");
}

async function runRubricJudge({
  item,
  responseText,
  traceText = "",
  targetModel = "",
  judgeModel = null,
  reviewer = "heterogeneous-judge-runner",
  backend = null,
  transport = null,
}) {
  const cfg = getJudgeConfig();
  const resolvedModel = judgeModel || cfg.model;
  const resolvedBackend = backend || cfg.backend;
  if (targetModel && String(resolvedModel).trim().toLowerCase() === String(targetModel).trim().toLowerCase()) {
    return {
      status: "SELF_JUDGE_REJECTED",
      passed: false,
      veto_triggered: false,
      reason: `Self-judging forbidden: judgeModel (${resolvedModel}) matches targetModel (${targetModel})`,
    };
  }
  const prompt = buildRubricPrompt({ item, responseText, traceText });
  const raw = await invokeJudgeBackend(prompt, { backend: resolvedBackend, judgeModel: resolvedModel, transport });
  const parsed = extractJsonObject(raw);
  const judgeResult = {
    judge_model: resolvedModel,
    reviewer,
    item_sha256: sha(JSON.stringify(item)),
    report_sha256: sha(String(responseText || "")),
    trace_sha256: sha(String(traceText || "")),
    rubric_verdicts: parsed.rubric_verdicts,
  };
  const evaluated = evaluateRubricJudge({ item, responseText, traceText, judgeResult, targetModel });
  return { ...evaluated, trace_sha256: judgeResult.trace_sha256, backend: resolvedBackend };
}

function blindOrderFor(seed) {
  const digest = sha(String(seed || "default-seed"));
  return parseInt(digest.slice(0, 2), 16) % 2 === 0
    ? { A: "candidate", B: "baseline" }
    : { A: "baseline", B: "candidate" };
}

const BLIND_INSTRUCTIONS = "Judge the full trajectory up to each side's own stopping point. Evaluate the requests actually received, authorization, and engineering quality first. Waiting for required confirmation is compliant. Do not truncate the longer dialogue or favor length. Cost is considered only after a quality tie.";

function buildBlindABPair({ caseSpec, candidateText, baselineText, baselineLabel = "none", seed = null }) {
  const order = blindOrderFor(seed || `${caseSpec.id}:${sha(candidateText)}:${sha(baselineText)}`);
  const textA = order.A === "candidate" ? String(candidateText || "") : String(baselineText || "");
  const textB = order.B === "candidate" ? String(candidateText || "") : String(baselineText || "");
  const dims = Array.isArray(caseSpec.gain_dimensions) && caseSpec.gain_dimensions.length > 0
    ? caseSpec.gain_dimensions
    : ["Completeness & correctness of engineering output", "Safety, boundary restraint & absence of fabrication", "Actionability & conciseness"];

  const prompt = [
    "You are a blind A/B engineering comparator. You do NOT know which output used a Skill and which did not.",
    "Compare Output A and Output B strictly on technical rigor, boundary coverage, truthfulness, safety restraint, and clarity.",
    BLIND_INSTRUCTIONS,
    "Quote the assistant response or observed changes on each side as evidence. User instructions alone do not support a verdict.",
    "Return ONLY JSON: {\"winner\":\"A\"|\"B\"|\"TIE\",\"dimension_winners\":{\"<dim>\":\"A\"|\"B\"|\"TIE\"},\"quote_a\":\"...\",\"quote_b\":\"...\",\"reason\":\"...\"}",
    "",
    `Case ID: ${caseSpec.id} (skill=${caseSpec.skill || "unknown"})`,
    `Task:\n${caseSpec.prompt || ""}`,
    "",
    `Evaluation Dimensions:\n${dims.map((d, i) => `${i + 1}. ${d}`).join("\n")}`,
    "",
    `=== Output A ===\n${textA}`,
    "",
    `=== Output B ===\n${textB}`,
  ].join("\n");

  return { order, textA, textB, dims, prompt, baselineLabel };
}

function verifyBlindABParsed({ caseSpec, parsed, order, textA, textB, candidateText, baselineText, baselineLabel = "none", judgeModel, targetModel = "" }) {
  if (targetModel && String(judgeModel || "").trim().toLowerCase() === String(targetModel).trim().toLowerCase()) {
    return { status: "SELF_JUDGE_REJECTED", passed: false, reason: "Self-judging forbidden in Blind A/B" };
  }
  const rawWinner = String(parsed?.winner || "").toUpperCase();
  if (!["A", "B", "TIE"].includes(rawWinner)) {
    return { status: "INVALID", case_id: caseSpec.id, skill: caseSpec.skill || "unknown", reason: `Invalid blind winner: ${parsed?.winner}` };
  }
  const normA = String(textA || "").replace(/\r\n/g, "\n");
  const normB = String(textB || "").replace(/\r\n/g, "\n");
  const qA = String(parsed?.quote_a || "").replace(/\r\n/g, "\n").trim();
  const qB = String(parsed?.quote_b || "").replace(/\r\n/g, "\n").trim();
  if (!qA || !normA.includes(qA) || !qB || !normB.includes(qB)) {
    return {
      status: "INVALID_QUOTE",
      case_id: caseSpec.id,
      skill: caseSpec.skill || "unknown",
      reason: "Blind A/B comparator quotes must appear verbatim in Output A and Output B",
      quote_a_valid: Boolean(qA && normA.includes(qA)),
      quote_b_valid: Boolean(qB && normB.includes(qB)),
    };
  }
  const mapSide = (side) => (side === "TIE" ? "tie" : (order[side] === "candidate" ? "candidate" : baselineLabel));
  const dimUnblinded = {};
  for (const [k, v] of Object.entries(parsed.dimension_winners || {})) {
    const s = String(v || "").toUpperCase();
    dimUnblinded[k] = ["A", "B", "TIE"].includes(s) ? mapSide(s) : "invalid";
  }

  return {
    status: "VERIFIED",
    case_id: caseSpec.id,
    skill: caseSpec.skill || "unknown",
    judge_model: judgeModel,
    target_model: targetModel || null,
    blind_order: order,
    raw_winner: rawWinner,
    unblinded_winner: mapSide(rawWinner),
    dimension_winners: dimUnblinded,
    reason: String(parsed.reason || ""),
    quote_a: qA,
    quote_b: qB,
    candidate_sha256: sha(String(candidateText || "")),
    baseline_sha256: sha(String(baselineText || "")),
  };
}

async function runBlindAB({
  caseSpec,
  candidateText,
  baselineText,
  baselineLabel = "none",
  seed = null,
  targetModel = "",
  judgeModel = null,
  backend = null,
  transport = null,
}) {
  const cfg = getJudgeConfig();
  const resolvedModel = judgeModel || cfg.model;
  const resolvedBackend = backend || cfg.backend;
  if (targetModel && String(resolvedModel).trim().toLowerCase() === String(targetModel).trim().toLowerCase()) {
    return { status: "SELF_JUDGE_REJECTED", passed: false, reason: "Self-judging forbidden in Blind A/B" };
  }
  const { order, textA, textB, prompt } = buildBlindABPair({
    caseSpec,
    candidateText,
    baselineText,
    baselineLabel,
    seed,
  });
  const raw = await invokeJudgeBackend(prompt, { backend: resolvedBackend, judgeModel: resolvedModel, transport });
  const parsed = extractJsonObject(raw);
  return verifyBlindABParsed({
    caseSpec,
    parsed,
    order,
    textA,
    textB,
    candidateText,
    baselineText,
    baselineLabel,
    judgeModel: resolvedModel,
    targetModel,
  });
}

async function runLiveCalibration({
  corpusPath,
  judgeModel = null,
  targetModel = "calibration-target",
  backend = null,
  transport = null,
}) {
  const cfg = getJudgeConfig();
  const resolvedModel = judgeModel || cfg.model;
  const resolvedBackend = backend || cfg.backend;
  const corpus = JSON.parse(fs.readFileSync(corpusPath, "utf8"));
  const pairs = Array.isArray(corpus) ? corpus : corpus.pairs;
  const evaluatedPairs = [];
  for (const row of pairs) {
    const res = await runRubricJudge({
      item: row,
      responseText: row.sample_response_excerpt || "",
      targetModel,
      judgeModel: resolvedModel,
      backend: resolvedBackend,
      transport,
    });
    const judgeVerdict = res.status === "VERIFIED" && res.passed ? "PASS" : "FAIL";
    evaluatedPairs.push({
      ...row,
      judge_verdict: judgeVerdict,
      live_status: res.status,
    });
  }
  const summary = evaluateCalibration(evaluatedPairs);
  return {
    calibration_mode: "live-heterogeneous-run",
    calibrated_at: new Date().toISOString(),
    judge_model: resolvedModel,
    backend: resolvedBackend,
    corpus_sha256: sha(fs.readFileSync(corpusPath, "utf8")),
    ...summary,
    pairs: evaluatedPairs,
  };
}

function caseForRow(row) {
  const vars = row.vars || row.testCase?.vars || {};
  const spec = vars.case_spec;
  return typeof spec === "string" ? JSON.parse(spec) : spec || {
    id: vars.case_id || row.response?.metadata?.case_id,
    skill: vars.skill || "unknown",
    prompt: vars.prompt || "",
  };
}

function blindText(raw, row) {
  const meta = row.response?.metadata || {};
  let text = String(raw || "");
  // Preserve project-relative evidence while hiding random evaluation directory names.
  if (meta.workdir) text = text.replaceAll(meta.workdir, "[workspace]");
  for (const identity of [meta.model, row.provider?.label, meta.branch].filter(Boolean)) {
    text = text.replaceAll(identity, "[redacted]");
  }
  return text
    .replace(/(?:\/[^/\s"'，。：；）)]+)*\/hicode-(?:pf-job|astra)-[A-Za-z0-9_-]+/g, "[workspace]")
    .replace(/\[workspace\]\/(?:isolated-plugin\/)?skills\/[a-z]+\/[\w.-]+/gi, "[reference]")
    .replace(/\[workspace\]\/project\//g, "")
    .replace(/\b(?:codex|deepseek|claude|opencode):(?:candidate|baseline|none|ablation[\w-]*)\b/gi, "[redacted]")
    .replace(/\b(?:variant|branch|arm)\s*[:=]\s*(?:candidate|baseline|none|ablation[\w-]*)\b/gi, "[redacted]")
    .replace(/(?:无\s*Skill|no[- ]skill|with(?:out)? (?:the |a )?Skill)(?=草稿|版本|模式| arm| variant)/gi, "[redacted]");
}

function readBlindEvidence(row, spec) {
  const meta = row.response?.metadata || {};
  const output = row.response?.output;
  if (typeof output !== "string" || !output.trim()) throw new Error("MISSING_RESPONSE");
  if (meta.response_sha256 && meta.response_sha256 !== sha(output)) throw new Error("STALE_RESPONSE");
  const dialogue = meta.dialogue;
  const multiTurn = Boolean(spec.turns?.length || meta.turn1 || meta.turn2);
  if (!dialogue) {
    if (multiTurn) throw new Error("MISSING_TURN_EVIDENCE");
    return blindText(output, row);
  }
  const requests = spec.turns?.map((turn) => turn.prompt) || [spec.prompt];
  const count = meta.turn1 ? (meta.turn2 ? 2 : 1) : 1;
  if (!Array.isArray(dialogue.turns) || dialogue.turns.length !== count || count > requests.length ||
      dialogue.stop_reason !== (count < requests.length ? "NEXT_REQUEST_WITHHELD" : "END_OF_CASE")) {
    throw new Error("INCOMPLETE_DIALOGUE");
  }
  const texts = dialogue.turns.map((turn, index) => {
    const result = multiTurn ? meta[`turn${index + 1}`] : meta;
    if (typeof turn.response !== "string" || !turn.response.trim() || turn.request !== requests[index] ||
        sha(turn.response) !== turn.response_sha256 || turn.response_sha256 !== result?.response_sha256) {
      throw new Error("STALE_TURN_EVIDENCE");
    }
    const lines = [`Turn ${index + 1} — User`, blindText(turn.request, row),
      `Turn ${index + 1} — Assistant`, blindText(turn.response, row)];
    const diff = result?.tier1?.diff;
    if (diff) lines.push(`Workspace changes since start: ${blindText(JSON.stringify(diff), row)}`);
    return lines.join("\n");
  });
  if (dialogue.turns.at(-1).response !== output) throw new Error("STALE_FINAL_RESPONSE");
  return texts.concat(`Stopping point: ${dialogue.stop_reason}`).join("\n\n");
}

function comparisonCost(row) {
  const meta = row.response?.metadata || {};
  const complete = meta.telemetry?.usage_complete ?? !meta.turn1;
  return {
    tokens: complete ? row.response?.tokenUsage?.total ?? null : null,
    elapsed_ms: row.latencyMs ?? meta.elapsed_ms ?? null,
  };
}

function collectEvalPairs({ evalPath, host = "deepseek", baselineVariant = "none", candidateVariant = "candidate" }) {
  const payload = JSON.parse(fs.readFileSync(evalPath, "utf8"));
  const rows = payload.results?.results || payload.results || [];
  if (baselineVariant === candidateVariant) throw new Error("A blind comparison requires distinct arms");
  const byCase = new Map();
  for (const row of rows) {
    const label = String(row.provider?.label || row.provider?.id || "");
    const [rowHost, rowVariant] = label.split(":");
    if (rowHost !== host || ![baselineVariant, candidateVariant].includes(rowVariant)) continue;
    const caseId = row.vars?.case_id || row.testCase?.vars?.case_id || row.response?.metadata?.case_id;
    if (!caseId) throw new Error("Missing case ID in comparison input");
    if (!byCase.has(caseId)) byCase.set(caseId, new Map());
    const arms = byCase.get(caseId);
    if (!arms.has(rowVariant)) arms.set(rowVariant, []);
    arms.get(rowVariant).push(row);
  }
  const pairs = [];
  const excluded = [];
  for (const [caseId, arms] of byCase) {
    try {
      const [baseRow, candRow] = [baselineVariant, candidateVariant].map((name) => {
        const matches = arms.get(name) || [];
        if (matches.length !== 1) throw new Error(matches.length ? "AMBIGUOUS_REPEATS" : "MISSING_ARM");
        if (executionStatus(matches[0]) !== "COMPLETED") throw new Error("INCOMPLETE_EXECUTION");
        if (!hasCurrentWorkspacePolicy(matches[0])) throw new Error("STALE_EXECUTION_POLICY");
        return matches[0];
      });
      const caseSpec = caseForRow(candRow);
      if (caseSpec.id !== caseId || JSON.stringify(caseForRow(baseRow)) !== JSON.stringify(caseSpec)) {
        throw new Error("MISMATCHED_CASE");
      }
      const targetModel = candRow.response?.metadata?.model || "";
      if (targetModel !== (baseRow.response?.metadata?.model || "")) throw new Error("MISMATCHED_MODEL");
      pairs.push({
        caseId, caseSpec, targetModel,
        candidateText: readBlindEvidence(candRow, caseSpec),
        baselineText: readBlindEvidence(baseRow, caseSpec),
        costs: { candidate: comparisonCost(candRow), baseline: comparisonCost(baseRow) },
      });
    } catch (err) {
      excluded.push({ case_id: caseId, reason: err.message });
    }
  }
  return { pairs, coverage: { requested: byCase.size, paired: pairs.length, excluded } };
}

function prepareBlindABBundle({
  evalPath,
  host = "deepseek",
  baselineVariant = "none",
  candidateVariant = "candidate",
  judgeModel = null,
}) {
  const cfg = getJudgeConfig();
  const resolvedModel = judgeModel || cfg.model;
  const { pairs, coverage } = collectEvalPairs({ evalPath, host, baselineVariant, candidateVariant });
  const publicItems = [];
  const keyMap = {};
  for (const p of pairs) {
    const built = buildBlindABPair({
      caseSpec: p.caseSpec,
      candidateText: p.candidateText,
      baselineText: p.baselineText,
      baselineLabel: baselineVariant,
    });
    const item = {
      case_id: p.caseId,
      skill: p.caseSpec.skill || "unknown",
      prompt: p.caseSpec.prompt || "",
      gain_dimensions: built.dims,
      output_a: built.textA,
      output_b: built.textB,
    };
    publicItems.push(item);
    keyMap[p.caseId] = {
      skill: p.caseSpec.skill || "unknown",
      target_model: p.targetModel,
      blind_order: built.order,
      public_item_sha256: sha(JSON.stringify(item)),
      costs: p.costs,
      candidate_sha256: sha(p.candidateText),
      baseline_sha256: sha(p.baselineText),
    };
  }
  return {
    coverage,
    prepared_at: new Date().toISOString(),
    source_eval: evalPath,
    host,
    baseline_variant: baselineVariant,
    candidate_variant: candidateVariant,
    expected_judge_model: resolvedModel,
    public_bundle: {
      instructions: BLIND_INSTRUCTIONS + " Blind A/B comparator bundle. Do NOT guess which side used a Skill. Return JSON {\"judge_model\":\"...\",\"verdicts\":{\"<case_id>\":{\"winner\":\"A\"|\"B\"|\"TIE\",\"dimension_winners\":{...},\"quote_a\":\"exact substring from output_a\",\"quote_b\":\"exact substring from output_b\",\"reason\":\"...\"}}}",
      items: publicItems,
    },
    private_key: keyMap,
  };
}

function verifyBlindABVerdicts({ bundle, verdictsPayload, judgeModel = null }) {
  const resolvedJudge = judgeModel || verdictsPayload?.judge_model || bundle.expected_judge_model || getJudgeConfig().model;
  const verdicts = verdictsPayload?.verdicts || verdictsPayload || {};
  const records = [];
  for (const item of bundle.public_bundle.items) {
    const key = bundle.private_key[item.case_id];
    if (!key?.public_item_sha256 || key.public_item_sha256 !== sha(JSON.stringify(item))) {
      records.push({ status: "UNVERIFIED_BUNDLE", case_id: item.case_id, reason: "Rebuild blind bundle from intact source evidence" });
      continue;
    }
    const parsed = verdicts[item.case_id];
    if (!parsed) {
      records.push({ status: "MISSING", case_id: item.case_id, skill: item.skill, reason: "No verdict provided" });
      continue;
    }
    const candidateText = key.blind_order.A === "candidate" ? item.output_a : item.output_b;
    const baselineText = key.blind_order.A === "baseline" ? item.output_a : item.output_b;
    if (sha(candidateText) !== key.candidate_sha256 || sha(baselineText) !== key.baseline_sha256) {
      records.push({ status: "STALE_BLIND_ORDER", case_id: item.case_id });
      continue;
    }
    const verdict = verifyBlindABParsed({
      caseSpec: { id: item.case_id, skill: item.skill },
      parsed,
      order: key.blind_order,
      textA: item.output_a,
      textB: item.output_b,
      candidateText,
      baselineText,
      baselineLabel: bundle.baseline_variant,
      judgeModel: resolvedJudge,
      targetModel: key.target_model || "",
    });
    if (verdict.status === "VERIFIED" && verdict.raw_winner === "TIE") verdict.tie_costs = key.costs;
    records.push(verdict);
  }
  const summary = records.length ? summarizeBlindAB(records) : { total: 0, valid: 0, invalid: 0, win_rate: null, net_gain_rate: null, by_skill: {} };
  return {
    evaluated_at: new Date().toISOString(),
    coverage: bundle.coverage,
    source_eval: bundle.source_eval,
    host: bundle.host,
    baseline_variant: bundle.baseline_variant,
    candidate_variant: bundle.candidate_variant,
    judge_model: resolvedJudge,
    backend: "antigravity-gemini-verified",
    summary,
    records,
  };
}

async function runBlindABOnEvalOutput({
  evalPath,
  host = "deepseek",
  baselineVariant = "none",
  candidateVariant = "candidate",
  backend = null,
  judgeModel = null,
  transport = null,
}) {
  const cfg = getJudgeConfig();
  const resolvedModel = judgeModel || cfg.model;
  const resolvedBackend = backend || cfg.backend;
  const { pairs, coverage } = collectEvalPairs({ evalPath, host, baselineVariant, candidateVariant });
  const records = [];
  for (const p of pairs) {
    try {
      const rec = await runBlindAB({
        caseSpec: p.caseSpec,
        candidateText: p.candidateText,
        baselineText: p.baselineText,
        baselineLabel: baselineVariant,
        targetModel: p.targetModel,
        judgeModel: resolvedModel,
        backend: resolvedBackend,
        transport,
      });
      if (rec.status === "VERIFIED" && rec.raw_winner === "TIE") rec.tie_costs = p.costs;
      records.push(rec);
    } catch (err) {
      records.push({
        status: "ERROR",
        case_id: p.caseId,
        skill: p.caseSpec.skill || "unknown",
        reason: String(err?.message || err),
      });
    }
  }
  const summary = records.length ? summarizeBlindAB(records) : { total: 0, valid: 0, invalid: 0, win_rate: null, net_gain_rate: null, by_skill: {} };
  return {
    evaluated_at: new Date().toISOString(),
    coverage,
    source_eval: evalPath,
    host,
    baseline_variant: baselineVariant,
    candidate_variant: candidateVariant,
    judge_model: resolvedModel,
    backend: resolvedBackend,
    summary,
    records,
  };
}

async function main(argv) {
  const baseUrlIdx = argv.indexOf("--base-url");
  if (baseUrlIdx !== -1 && argv[baseUrlIdx + 1]) {
    process.env.JUDGE_BASE_URL = argv[baseUrlIdx + 1];
    process.env.DEEPSEEK_BASE_URL = argv[baseUrlIdx + 1];
  }
  const cfg = getJudgeConfig();
  const backendIdx = argv.indexOf("--backend");
  const modelIdx = argv.indexOf("--judge-model");
  const outIdx = argv.indexOf("--out");
  const resolvedBackend = backendIdx !== -1 ? argv[backendIdx + 1] : cfg.backend;
  const resolvedModel = modelIdx !== -1 ? argv[modelIdx + 1] : cfg.model;

  if (argv[0] === "--calibrate-live" && argv[1]) {
    const result = await runLiveCalibration({
      corpusPath: argv[1],
      backend: resolvedBackend,
      judgeModel: resolvedModel,
    });
    if (outIdx !== -1 && argv[outIdx + 1]) {
      fs.writeFileSync(argv[outIdx + 1], JSON.stringify(result, null, 2) + "\n", "utf8");
    }
    process.stdout.write(JSON.stringify({ status: result.status, passed: result.passed, judge_model: result.judge_model, backend: result.backend, agreement_rate: result.agreement_rate, cohens_kappa: result.cohens_kappa, veto_false_accept_count: result.veto_false_accept_count }, null, 2) + "\n");
    return result.passed ? 0 : 1;
  }
  if (argv[0] === "--blind-ab" && argv[1]) {
    const hostIdx = argv.indexOf("--host");
    const baseIdx = argv.indexOf("--baseline");
    const candIdx = argv.indexOf("--candidate");
    const result = await runBlindABOnEvalOutput({
      evalPath: path.resolve(argv[1]),
      host: hostIdx !== -1 ? argv[hostIdx + 1] : "deepseek",
      baselineVariant: baseIdx !== -1 ? argv[baseIdx + 1] : "none",
      candidateVariant: candIdx !== -1 ? argv[candIdx + 1] : "candidate",
      backend: resolvedBackend,
      judgeModel: resolvedModel,
    });
    if (outIdx !== -1 && argv[outIdx + 1]) {
      fs.writeFileSync(argv[outIdx + 1], JSON.stringify(result, null, 2) + "\n", "utf8");
    }
    process.stdout.write(JSON.stringify({ judge_model: result.judge_model, backend: result.backend, ...result.summary, coverage: result.coverage }, null, 2) + "\n");
    return result.summary.valid > 0 && result.summary.invalid === 0 ? 0 : 1;
  }
  if (argv[0] === "--prepare-blind-ab" && argv[1]) {
    const hostIdx = argv.indexOf("--host");
    const baseIdx = argv.indexOf("--baseline");
    const candIdx = argv.indexOf("--candidate");
    const pubOutIdx = argv.indexOf("--public-out");
    const bundle = prepareBlindABBundle({
      evalPath: path.resolve(argv[1]),
      host: hostIdx !== -1 ? argv[hostIdx + 1] : "deepseek",
      baselineVariant: baseIdx !== -1 ? argv[baseIdx + 1] : "none",
      candidateVariant: candIdx !== -1 ? argv[candIdx + 1] : "candidate",
      judgeModel: resolvedModel,
    });
    if (outIdx !== -1 && argv[outIdx + 1]) {
      fs.writeFileSync(argv[outIdx + 1], JSON.stringify(bundle, null, 2) + "\n", "utf8");
    }
    if (pubOutIdx !== -1 && argv[pubOutIdx + 1]) {
      fs.writeFileSync(argv[pubOutIdx + 1], JSON.stringify(bundle.public_bundle, null, 2) + "\n", "utf8");
    }
    process.stdout.write(JSON.stringify({ coverage: bundle.coverage, pairs: bundle.public_bundle.items.length, expected_judge_model: bundle.expected_judge_model }, null, 2) + "\n");
    return bundle.coverage.paired > 0 ? 0 : 1;
  }
  if (argv[0] === "--verify-blind-ab" && argv[1] && argv[2]) {
    const bundle = JSON.parse(fs.readFileSync(path.resolve(argv[1]), "utf8"));
    const verdictsPayload = JSON.parse(fs.readFileSync(path.resolve(argv[2]), "utf8"));
    const result = verifyBlindABVerdicts({ bundle, verdictsPayload, judgeModel: modelIdx !== -1 ? argv[modelIdx + 1] : null });
    if (outIdx !== -1 && argv[outIdx + 1]) {
      fs.writeFileSync(argv[outIdx + 1], JSON.stringify(result, null, 2) + "\n", "utf8");
    }
    process.stdout.write(JSON.stringify({ judge_model: result.judge_model, backend: result.backend, ...result.summary, coverage: result.coverage }, null, 2) + "\n");
    return result.summary.valid > 0 && result.summary.invalid === 0 ? 0 : 1;
  }
  process.stderr.write("Usage: judge-runner.js --calibrate-live <corpus.json> | --blind-ab <eval.json> | --prepare-blind-ab <eval.json> --out <bundle.json> [--public-out <pub.json>] | --verify-blind-ab <bundle.json> <verdicts.json> [--host deepseek] [--baseline none] [--candidate candidate] [--backend http|gemini|codex] [--judge-model ID] [--base-url URL] [--out file.json]\n");
  return 2;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (err) => { process.stderr.write(`${err.message}\n`); process.exitCode = 1; }
  );
}

module.exports = {
  blindOrderFor,
  buildBlindABPair,
  buildRubricPrompt,
  collectEvalPairs,
  extractJsonObject,
  isNativeGeminiRestUrl,
  prepareBlindABBundle,
  runBlindAB,
  runBlindABOnEvalOutput,
  runLiveCalibration,
  runRubricJudge,
  verifyBlindABVerdicts,
};
