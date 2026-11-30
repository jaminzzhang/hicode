# hicode 管理侧离线评估与行为评测计划

## 定位

本计划维护 hicode 管理侧离线评估与行为评测（纯 Node.js 底座）的当前实施口径。`skill-opt/` 不属于目标项目默认运行资产，不由 plugin 安装器自动启用；**凡是离线评测样例、评估口径或提示词与 hicode 运行 Skill 存在冲突，一律以 hicode 现行 Skill 为准。**

2026-11-27 按用户确认与 [ADR 0007](../../docs/adr/0007-adopt-agentic-eval-driven-loop.md)，原有基于 `skillopt==0.1.0` 的单轮 Python 训练链、适配器、YAML 配置及 `pyproject.toml`/`uv.lock`/`.python-version` 已清除。当前评估底座聚焦于纯 Node.js 资产，并按 V4 计划演进为 **Agentic Eval-Driven Loop（轨迹驱动的分层评测与诊断改进环）**：

1. `review-evaluator.js` 执行确定性报告契约检查，关键词只作候选召回，必须配合与样例和报告 SHA-256 绑定的独立语义复核才可给 `hard_pass=true`；未复核时 `hard_pass=false`、`score=null`。
2. 端到端工具行为与 TDD 拆分确认点通过 `astra-behavior-eval.js` + `behavior-adapters.js`（46 例多宿主虚构夹具，支持 `codex`/`claude`/`opencode`、真实双轮确认状态机、反证测试与隔离插件发现）执行。
3. 原子布尔 Rubric 独立 Judge、严格 `AND` + 零漏杀校准门禁（一致率 ≥ 90% 且 Cohen's κ ≥ 0.85 且 `veto_false_accept === 0`）以及 Blind A/B 与失败根因聚类由 `eval-judge.js` / `judge-runner.js` / `eval-aggregate.js` 提供；金标 `review-golden` 已扩充至 84 条覆盖全部 7 类系统特征与冻结 `test` 留出集，并补充 12 例跨文件多文件审查套件 `review-multifile-cases.json`。
4. 候选 Skill 变更必须经 `skill-guard.js` 全 6 Skill 安全红线与反膨胀守卫、冻结留出集对照与人工审查，严禁自动覆盖运行资产。

参考资料：

1. 本仓库 V4 演进计划：`docs/V4_IMPLEMENTATION_PLAN.md`
2. 架构决策（Promptfoo + Codex/DeepSeek 三轨优化）：`docs/adr/0008-adopt-promptfoo-and-pareto-skill-opt.md`
3. 架构决策（轨迹驱动评测环）：`docs/adr/0007-adopt-agentic-eval-driven-loop.md`
4. 历史决策（离线隔离边界）：`docs/adr/0004-adopt-skillopt-management-side-offline-optimization.md`
5. 评估器 v2 规范：`skill-opt/docs/EVALUATOR_SPEC.md`
6. 行为评测说明：`skill-opt/docs/ASTRA_BEHAVIOR_EVAL.md`
7. 真实纠偏反哺 SOP：`skill-opt/docs/FAILURE_TO_EVAL_GUIDE.md`

## 已确认决策

1. `skill-opt/` 仅作管理侧纯 Node.js 离线评估与行为评测链路，不进入目标项目默认运行上下文；与 hicode 运行 Skill 冲突时以 hicode 为准。
2. `hicode:review` 报告契约与 6 个 Skill 的触发边界、安全红线和行为场景共同构成回归面；优化目标必须保持多类型软件系统适配与高严谨业务专项保障，不得退化为单一行业专用。
3. 正式金标数据只使用人工构造、脱敏样本（`review-golden/items.jsonl`、`review-multifile-cases.json`、`scope-tdd-gain-cases.json`、`trigger-bench.json`、`astra-behavior-cases.json`）；历史纯 Java 弱标注语料 `review-dataset2` 已清除。
4. `hicode:review` 评估采用评估器 v2：确定性报告契约检查 + 绑定哈希的独立语义复核；目标模型自评与旧关键词分数均不能作为通过或采纳依据。
5. 评测与优化资产集中放在根目录 `skill-opt/` 下，分为 `docs/`、`data/`、`promptfoo/`、`scripts/`、`tests/`、`outputs/`；原有微软 `skillopt==0.1.0` Python 依赖（`.venv`、`pyproject.toml`、`uv.lock`）、训练链、历史归档 `archive/skill-opt/` 与 `best_skill.md` 候选摘要脚本已全部清除。
6. `skill-opt/outputs/` 与 `skill-opt/node_modules/` 均为本地生成物，默认不提交；脱敏实验经验记录在 `skill-opt/docs/experiment-ledger.jsonl`。
7. 任何候选 Skill 修改均不自动覆盖运行文件，必须经过 `skill-guard.js`（全 6 Skill 必保契约、自动合并/发布禁令与字节预算校验）及人工补丁审查。
8. 模型调用配置（如有）仅通过当前 shell 环境变量加载，禁止把凭证写入仓库文件、日志或摘要。

## 范围内

1. 维护 `skill-opt/` 规划、数据规范、评估器 v2 规范、行为评测规范和采纳流程。
2. 维护 `skill-opt/data/` 下全部人工脱敏评测基准（`trigger-bench.json`、`scope-tdd-gain-cases.json`、`review-multifile-cases.json`、`review-golden/items.jsonl`、`astra-behavior-cases.json`）及校验脚本。
3. 维护 `review-evaluator.js`（v2 报告契约 + 独立语义复核绑定）、`astra-behavior-eval.js` + `behavior-adapters.js`（46 例多宿主真多轮隔离行为夹具与 Tier 1 反证断言）以及 `eval-judge.js`（原子布尔 Rubric 独立 Judge、人工校准门禁与失败根因聚类报告）。
4. 维护 `skill-guard.js` 全 6 Skill 安全红线（含语义级自动合并/发布禁令与基线漂移检查）与反膨胀守卫，以及 `experiment-ledger.jsonl` 脱敏实验台账。
5. 维护健康检查，确保 `skill-opt/` 不被 plugin manifest 或安装器暴露，且已清除的 Python `skillopt==0.1.0` 资产不回流。

## 范围外

1. 不创建来自真实项目的评测数据集或导入未脱敏真实项目样例。
2. 不把模型凭证写入仓库文件、运行摘要或候选 Skill。
3. 不重新引入 `skillopt==0.1.0` 单轮梯度训练链，也不自动覆写任何运行 Skill。
4. 不修改 plugin manifest 或安装器以暴露 `skill-opt/`。
5. 不提交原始轨迹、checkpoint 或本地运行输出。

## 当前执行链路

### 数据校验、契约评估、Promptfoo 三轨与隔离行为夹具

1. 安装管理侧 Promptfoo（仅限于 `skill-opt/node_modules`，绝不进入插件）：`npm --prefix skill-opt install`。
2. 通用 6-Skill 安全与反膨胀守卫（Gate 0）：`node skill-opt/scripts/skill-guard.js --check-current`。
3. **轨道 1 — 6 Skill 触发与防误触发（Codex + DeepSeek）**：`npm --prefix skill-opt run eval:trigger`（可用 `HICODE_SPLIT=train|test|all HICODE_LIMIT=N` 控制规模）。
4. **轨道 2 — `scope` & `tdd` 无 Skill 有效增益 + `tdd`/`review` 减负消融（Codex + DeepSeek）**：
   - 有效增益对照：`npm --prefix skill-opt run eval:scope-tdd-gain`；
   - 减负消融先运行 `npm --prefix skill-opt run build:ablation`，从构建结果选择通过 Gate 0 的候选，将其绝对目录赋给 `HICODE_ABLATION_DIR` 后运行 `npm --prefix skill-opt run eval:ablation`。
5. **轨道 3 — 高严谨跨文件多文件审查（Codex + DeepSeek）**：`npm --prefix skill-opt run eval:review-multifile`。
6. 聚合帕累托对比与因果归因：`node skill-opt/scripts/eval-aggregate.js --promptfoo skill-opt/outputs/<file>.json`；可视化审查：`npm --prefix skill-opt run eval:view`。
7. 正式金标校验：`node skill-opt/scripts/validate-review-dataset.js skill-opt/data/review-golden/items.jsonl`。
8. 单条输出评估与独立复核绑定：`node skill-opt/scripts/evaluate-review-output.js <item.json|items.jsonl> <output.md> [item-id] [independent-review.json]`。
9. 隔离行为夹具准备与多宿主执行：`node skill-opt/scripts/astra-behavior-eval.js [--host codex|deepseek|claude|opencode] [--execute] [--continue-on-error]`。
10. 独立 Judge 严格 `AND` 校准（`Agreement >= 90% AND κ >= 0.85 AND veto_false_accept === 0`）与实时校准：`node skill-opt/scripts/eval-judge.js --calibrate skill-opt/data/judge-calibration.json`、`node skill-opt/scripts/judge-runner.js --calibrate-live skill-opt/data/judge-calibration.json`。

### 全 6 Skill 候选安全与反膨胀守卫（Gate 0）

隔离候选（位于 `skill-opt/outputs/<exp-id>/...`）进入多宿主评测或人工审查前，必须先通过全资产守卫：

```bash
node skill-opt/scripts/skill-guard.js --candidate-dir skill-opt/outputs/<exp-id>/<candidate-id>
```

守卫校验全部 6 个 Skill（`hi`/`init`/`scope`/`tdd`/`review`/`release`）的必保契约、安全红线禁令（含语义级 `禁止自动合并`/`禁止自动发布` 与禁止审批词）、禁用路径依赖、净字节增减预算及 `coding-rules.md` 索引/21 条 CR 完整性。

## 验收标准

1. `skill-opt/` 目录边界写入 `AGENTS.md` 和 `CONTEXT.md`。
2. `docs/adr/0008-adopt-promptfoo-and-pareto-skill-opt.md`、`docs/adr/0007-adopt-agentic-eval-driven-loop.md` 与 `docs/adr/0004-adopt-skillopt-management-side-offline-optimization.md` 记录当前决策与接续关系。
3. 健康检查覆盖 `skill-opt/` 不被 plugin manifest 或安装器暴露，且原有微软 SkillOpt 依赖与产物（`.venv`、`archive/skill-opt`、`review-candidate.js` 等）已清除。
4. `skill-opt/outputs/` 与 `skill-opt/node_modules/` 默认被 Git 忽略，但 `skill-opt/outputs/README.md` 可提交。
5. `node --test skill-opt/tests/*.test.js` 通过。
6. `bash scripts/health-check.sh --core` 通过。

## 风险

| 风险 | 等级 | 控制措施 |
|---|---|---|
| 评测数据夹带敏感信息 | P0 | 只允许人工构造脱敏样例；禁止真实会话、真实 MR、生产日志和客户信息 |
| 候选 Skill 自动覆盖运行资产 | P0 | 只允许人工采纳补丁流程；健康检查和留出集对照后才能合入 |
| evaluator 只追求格式不识别高风险 | P1 | 必须包含 `must_find`、`must_not_claim`、`min_risk`、安全红线检查与独立语义复核 |
| 本地评测输出被提交到 Git | P1 | `skill-opt/outputs/` 默认 gitignore，只保留 README |
| `skill-opt/` 被安装到目标项目 | P1 | 健康检查约束 manifest 和安装器不得引用或复制该目录 |
| 模型凭证泄露到仓库或摘要 | P0 | API key 只走当前 shell 环境变量；禁止命令行 key、输出打印和 tracked 配置落密钥 |

## 建议动作

按 `docs/V4_IMPLEMENTATION_PLAN.md` 的 `V4-P1-WP5` / `V4-P1-WP6` 推进多宿主真多轮评测引擎、三层分级判分（确定性断言 + 原子布尔 Rubric 独立 Judge + 人工校准）以及多类型金标与隔离留出集建设。
