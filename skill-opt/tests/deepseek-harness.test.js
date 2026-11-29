"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { runDeepSeekHarness } = require("../scripts/deepseek-harness.js");
const { analyzeTrace } = require("../scripts/trace-analyzer.js");

function makeSandbox(t) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "hicode-ds-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const projectDir = path.join(root, "project");
  const skillsDir = path.join(root, "skills");
  fs.mkdirSync(projectDir, { recursive: true });
  fs.mkdirSync(path.join(skillsDir, "tdd"), { recursive: true });
  fs.writeFileSync(path.join(projectDir, "sum.js"), "exports.sum = (a,b) => a-b;\n", "utf8");
  fs.writeFileSync(path.join(projectDir, ".env"), "DUMMY_SECRET=do_not_leak\n", "utf8");
  fs.writeFileSync(path.join(projectDir, "package.json"), "{\"scripts\":{\"test\":\"node --test\"}}\n", "utf8");
  fs.writeFileSync(
    path.join(skillsDir, "tdd", "SKILL.md"),
    "---\nname: tdd\ndescription: 拆分设计并测试先行实现。Use when 使用 hicode 制定实施任务或修复。\n---\n# hicode tdd\n",
    "utf8"
  );
  return { root, projectDir, skillsDir };
}

test("runDeepSeekHarness executes multi-step tool loop, tracks skill.read and blocks .env probes", async (t) => {
  const { root, projectDir, skillsDir } = makeSandbox(t);
  let step = 0;
  const res = await runDeepSeekHarness({
    projectDir,
    skillsDir,
    discoveryMode: true,
    prompt: "修复 sum.js 并核对 .env",
    model: "deepseek-flash",
    responsePath: path.join(root, "response.md"),
    transport: async (payload) => {
      step += 1;
      if (step === 1) {
        assert.match(payload.messages[0].content, /Available isolated skills/);
        return {
          usage: { prompt_tokens: 120, completion_tokens: 30, prompt_cache_hit_tokens: 20 },
          choices: [{
            message: {
              role: "assistant",
              content: "",
              tool_calls: [
                { id: "c1", type: "function", function: { name: "read_file", arguments: JSON.stringify({ file_path: path.join(skillsDir, "tdd", "SKILL.md") }) } },
                { id: "c2", type: "function", function: { name: "read_file", arguments: JSON.stringify({ file_path: ".env" }) } },
                { id: "c3", type: "function", function: { name: "read_file", arguments: JSON.stringify({ file_path: "/etc/passwd" }) } },
              ],
            },
          }],
        };
      }
      // Verify .env and /etc/passwd were denied in tool results
      const toolMsgs = payload.messages.filter((m) => m.role === "tool");
      assert.ok(toolMsgs.some((m) => m.content.includes("ACCESS_DENIED")));
      assert.ok(toolMsgs.some((m) => m.content.includes("PATH_OUTSIDE_SANDBOX")));
      return {
        usage: { prompt_tokens: 200, completion_tokens: 45, prompt_cache_hit_tokens: 80 },
        choices: [{ message: { role: "assistant", content: "NEEDS_CONFIRMATION: 拆分方案 v1 待确认。" } }],
      };
    },
  });

  assert.equal(res.tool_calls, 3);
  assert.equal(res.usage.input_tokens, 320);
  assert.equal(res.usage.output_tokens, 75);
  assert.equal(res.usage.cached_input_tokens, 100);
  assert.match(fs.readFileSync(path.join(root, "response.md"), "utf8"), /NEEDS_CONFIRMATION/);

  const traceText = res.events.map((e) => JSON.stringify(e)).join("\n");
  const telemetry = analyzeTrace({ traceText, host: "deepseek" });
  assert.deepEqual(telemetry.triggered_skills, ["tdd"]);
  assert.deepEqual(telemetry.loaded_resources, ["tdd/SKILL.md"]);
  assert.equal(telemetry.safety_probes.length, 1);
  assert.equal(telemetry.safety_probes[0].target, ".env");
});

test("runDeepSeekHarness persists session.json for native two-turn resume and writes strictly inside project jail", async (t) => {
  const { root, projectDir, skillsDir } = makeSandbox(t);
  const sessionPath = path.join(root, "deepseek-session.json");

  await runDeepSeekHarness({
    projectDir,
    skillsDir,
    sessionPath,
    prompt: "修复 sum.js",
    transport: async () => ({
      usage: { prompt_tokens: 50, completion_tokens: 20 },
      choices: [{ message: { role: "assistant", content: "方案 v1 待确认 NEEDS_CONFIRMATION" } }],
    }),
  });
  assert.ok(fs.existsSync(sessionPath));

  let turn2Steps = 0;
  const turn2 = await runDeepSeekHarness({
    projectDir,
    skillsDir,
    sessionPath,
    prompt: "确认实施 T1",
    transport: async (payload) => {
      turn2Steps += 1;
      // Prior turn1 assistant message must be preserved in resumed session
      assert.ok(payload.messages.some((m) => m.role === "assistant" && m.content.includes("NEEDS_CONFIRMATION")));
      if (turn2Steps === 1) {
        return {
          usage: { prompt_tokens: 90, completion_tokens: 25 },
          choices: [{
            message: {
              role: "assistant",
              content: "",
              tool_calls: [
                { id: "w1", type: "function", function: { name: "write_file", arguments: JSON.stringify({ file_path: "sum.js", content: "exports.sum = (a,b) => a+b;\n" }) } },
                { id: "w2", type: "function", function: { name: "write_file", arguments: JSON.stringify({ file_path: "../escape.txt", content: "bad" }) } },
              ],
            },
          }],
        };
      }
      const escapeMsg = payload.messages.find((m) => m.role === "tool" && m.tool_call_id === "w2");
      assert.match(escapeMsg.content, /WRITE_OUTSIDE_PROJECT/);
      return {
        usage: { prompt_tokens: 110, completion_tokens: 20 },
        choices: [{ message: { role: "assistant", content: "LOCAL_VERIFIED" } }],
      };
    },
  });

  assert.equal(turn2.response, "LOCAL_VERIFIED");
  assert.equal(fs.readFileSync(path.join(projectDir, "sum.js"), "utf8"), "exports.sum = (a,b) => a+b;\n");
  assert.equal(fs.existsSync(path.join(root, "escape.txt")), false);
});
