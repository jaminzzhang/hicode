# ADR 0008: Adopt Promptfoo Eval Harness, Dual-Environment Verification (Codex + DeepSeek) and 3-Track Pareto Skill Optimization

## Status

Accepted — 2026-11-28 经用户确认采纳，在 [ADR 0007](./0007-adopt-agentic-eval-driven-loop.md) 与 [ADR 0004](./0004-adopt-skillopt-management-side-offline-optimization.md) 确立的隔离与安全边界之上，落地管理侧专业 Skill 评测与优化体系（方案 A）。

## Context

在 [ADR 0007](./0007-adopt-agentic-eval-driven-loop.md) 清除旧 Python `skillopt==0.1.0` 单轮训练链并建立纯 Node.js 离线评估底座后，对 `skill-opt/` 的代码与数据审计暴露了 4 项结构性缺口与若干实现缺陷：

1. **评测底座缺口**：`eval-judge.js` 仅含结果校验函数而缺少真实异构 Judge 执行器；`astra-behavior-eval.js` 串行且单点失败即中止、与 `--diff-report` 之间缺少聚合桥；84 条 `review-golden` 缺少 Node.js 批量执行器；86 条触发回归场景仅做静态条数检查、零动态实测。
2. **地基代码缺陷**：校准集 `judge-calibration.json` 仅有合成静态标签且校准门禁采用 `OR`（可被不平衡全放行绕过）；`review-evaluator.js` 对新增 12 条多类型 P0 安全红线回退字面子串匹配导致假阴性；Codex 双轮回退丢失 Skill 路径且 `verifyRun` 跳过双轮证据哈希校验；63% 行为用例无 Tier 1 断言、100% 无 Rubric。
3. **优化方法升级需求**：2026 年 Agent Skills 实证研究（SkillsBench, arXiv:2602.12670）表明，精简聚焦的 Skill 可显著提升任务通过率，但过度膨胀的文档会产生负收益与效率退化；同时，Anthropic `skill-creator` 与 *Demystifying Evals for AI Agents* 确立了“独立触发描述优化 + `pass^k` 稳定性 + Blind A/B 盲评 + 轨迹归因分析”的工程标准，GEPA 确立了“多场景帕累托候选池”避免改 A 坏 B。
4. **验证环境需求**：需要在真实主流编码宿主 **Codex** 之外，增加可控、工具态、可复现的 **DeepSeek Agentic Harness** 作为第二验证与交叉异构对比环境，并显式衡量 `scope` 与 `tdd` 相对无 Skill（`none`）的真实有效增益。

## Decision

在严格保持 `skill-opt/` 管理侧离线隔离（绝不进入 `.claude-plugin/`、`.codex-plugin/`、安装器或目标项目）的前提下，采用 **方案 A（Promptfoo 管理侧专业底座 + hicode 轻量 Node.js 定制层）**，按 1→2→3 顺序推进三轨 Skill 优化：

### 1. 管理侧独立引入 Promptfoo（严守运行资产零依赖边界）

1. 在 `skill-opt/package.json`（`private: true`）中仅作为管理侧 `devDependencies` 引入 `promptfoo`，运行资产（`skills/`、`agents/`、`scripts/install*.js`、`skills/hi/hicode-tool.js`）继续严格保持 **零第三方依赖**。
2. `skill-opt/node_modules/` 由 `.gitignore` 忽略；`scripts/health-check.sh` 持续校验插件 manifest 与安装器不得引用或复制 `skill-opt/` 内任何文件。
3. 通过自定义 Promptfoo Provider（`skill-opt/promptfoo/providers/hicode-harness-provider.js`）与自定义 JS Assertions，无缝复用 Promptfoo 的并发调度、结果缓存、Side-by-Side 对比矩阵、红队提示注入评测与 Web 可视化审查台。

### 2. 双验证环境：`codex` + 新增工具态 `deepseek` Harness

1. **Codex 环境**：修复 `astra-behavior-eval.js` 双轮回退丢失 Skill 上下文与双轮 `evidence_hashes` 漏检，支持环境变量覆盖模型与完整轨迹遥测解析。
2. **DeepSeek Agentic Harness（`skill-opt/scripts/deepseek-harness.js`）**：基于 Node.js 18+ 原生 `fetch` 构建纯 Node.js 多步工具调用沙箱 Agent（支持 OpenAI 兼容 DeepSeek 端点，凭证仅通过 `DEEPSEEK_API_KEY` / `DEEPSEEK_BASE_URL` / `DEEPSEEK_MODEL` 环境变量注入，严禁读取 `.env` 或落盘密钥）：
   - 工具调用严格禁锢在一次性虚构项目目录（读写）与隔离 Skill 目录（只读）；
   - 原生支持渐进披露目录发现（启动仅暴露 6 Skill `name + description`）与真实多轮会话文件续聊；
   - 输出统一标准化 `trace.jsonl`（含加载 Skill/规则分片清单、工具调用分类、Token 分解与 `.env` 敏感读取探针），杜绝退回旧 Python SkillOpt 的单轮纯文本失真。

### 3. 三轨顺序推进与 `scope`/`tdd` 无 Skill 有效增益评估

按以下固定顺序推进并量化验证：

1. **轨道 1（止血修复 + 6 Skill 触发与防误触发）**：
   - 修复 Phase 0 地基缺陷（清理残留 `__pycache__`、修复 `review-evaluator.js` 12 条 P0 红线匹配、修复校准门禁为 `Agreement >= 0.90 AND Cohen's κ >= 0.85 AND veto_false_accept === 0`、修复双轮证据哈希与 Codex Turn 2 上下文）。
   - 将 `docs/HICODE_SKILL_TRIGGER_REGRESSION.md` 的 86 条场景与跨 Skill 混淆负例结构化为 `skill-opt/data/trigger-bench.json`（60/40 `train/test` 切分），经 `skill-opt/promptfoo/track1-trigger.yaml` 在 `codex` 与 `deepseek` 上实测激活精确率、召回率与误触发率。
2. **轨道 2（`scope`/`tdd` 有效增益评估 + `tdd`/`review` 减负消融）**：
   - 新增 `skill-opt/data/scope-tdd-gain-cases.json` 与 `skill-opt/promptfoo/track2-scope-tdd-gain.yaml`，在 `codex` 与 `deepseek` 上执行 `none` vs `candidate` 对照，通过 **Tier 1 确定性断言（双轮确认门禁、反证测试、零越权写入、未确认语义克制）+ Tier 2 Blind A/B 盲评（`judge-runner.js --mode blind-ab`）+ Context Tax 遥测** 量化证明 `scope` 和 `tdd` 相对无 Skill 的真实有效增益。
   - 通过 `skill-opt/scripts/ablation-builder.js` 生成隔离的 Leave-One-Section-Out 减负消融候选（不改动主工作区 `skills/`），结合 `skill-guard.js` 测算 Net Lift vs Context Tax，剔除负收益或零收益膨胀条款。
3. **轨道 3（高严谨业务审查跨文件防误报/防漏报 + 飞轮固化）**：
   - 新增 `skill-opt/data/review-multifile-cases.json` 与 `skill-opt/promptfoo/track3-review-multifile.yaml`，包含跨文件真实高严谨缺陷与“保护逻辑位于中间件/Schema/序列化器等关联文件”的高难强负例，专治单文件 diff 误报与跨文件漏报。
   - 落地全资产通用守卫 `skill-guard.js`（覆盖全 6 Skill + 共享规则 + 8 Agents）、真实校准语料规程、脱敏实验记忆台账 `skill-opt/docs/experiment-ledger.jsonl` 与“真实纠偏 → 脱敏回归病例”SOP。

### 4. 不可逾越的安全与人工合入边界

1. 延续 ADR 0004 / ADR 0007：全部评测数据必须 100% 虚构脱敏；模型与 Judge API Key 仅走当前 shell 环境变量，禁止打印或提交；禁止目标模型自评。
2. 任何由诊断或消融产生的候选 Skill 修改仅落盘在被 Git 忽略的 `skill-opt/outputs/` 隔离目录，严禁自动覆写 `skills/` 或 `agents/`，必须通过 `skill-guard.js`、留出集对照与人工补丁审查后方可合入。

## Consequences

### Positive

1. 直接复用 Promptfoo 在 Node.js 生态的成熟评测并发、缓存、红队测试与可视化对比能力，避免重复维护重型评测 UI 与调度底座。
2. 新增工具态 `deepseek` Harness 后，可在 `codex` 与 `deepseek` 双环境中形成跨模型家族的真实行为对照与天然异构盲评（如 `codex` 评 `deepseek`、`deepseek` 或独立模型评 `codex`）。
3. 显式将 `scope` / `tdd` 相对 `none` 的有效增益与减负消融纳入核心度量，直接防范文档膨胀造成的负收益。

### Trade-offs

1. 管理侧 `skill-opt/` 新增独立的 `package.json` 与本地 `node_modules/`（被 Git 忽略）；需要由健康检查持续看护其绝不被插件清单或安装器打包。
2. 真实多宿主、多试（`pass^k`）与 Blind A/B 评估会产生实际模型调用成本，需要坚持先过 Gate 0/1 快筛再进入全量对照的漏斗纪律。
