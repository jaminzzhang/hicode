# skill-opt scripts

## 定位

本目录用于放置管理侧纯 Node.js 离线评估与行为评测脚本。与 hicode 运行 Skill 存在冲突时，一律以 hicode 现行 Skill 为准。原有基于 `skillopt==0.1.0` 的 Python 训练链与配置/依赖已按 [ADR 0007](../../docs/adr/0007-adopt-agentic-eval-driven-loop.md) 清除；当前已建成纯 Node.js 18+ 的多宿主真多轮 Agentic Eval-Driven Loop 底座。

## 当前脚本

1. `review-dataset.js`：解析 JSONL、校验 `hicode_review` 样例 schema、明显密钥模式，支持默认 `golden` 严格覆盖校验与 `public-corpus` 真实分布及 PR 重叠诊断。
2. `validate-review-dataset.js`：命令行数据集校验入口（支持 `--profile golden|public-corpus`）。
3. `review-evaluator.js`：对保存的 Review 输出执行评估器 v2 确定性报告契约检查与独立语义复核绑定。
4. `evaluate-review-output.js`：命令行 Review 输出评估入口。
5. `review-candidate.js`：比较当前 `skills/review/SKILL.md` 与候选文件，生成红线防回归风险摘要。
6. `summarize-review-candidate.js`：命令行候选摘要入口。
7. `behavior-adapters.js`：多宿主 CLI 适配器（`codex`/`claude`/`opencode`）、Tier 1 确定性工作区/输出断言与反证测试执行器。
8. `astra-behavior-eval.js`：46 个虚构工作流场景（含 TDD 确认点、轻量快通道正反边界、真实双轮确认状态机、三大微工具与降级、多类型系统特征矩阵与隔离插件发现），准备与执行分离；绑定 Skill、夹具、运行产物和独立复核。边界与用法见 [ASTRA_BEHAVIOR_EVAL.md](../docs/ASTRA_BEHAVIOR_EVAL.md)。
9. `eval-judge.js`：Tier 2 原子布尔 Rubric 异构 Judge 裁决（禁自评、逐字引文校验、SHA-256 绑定、一票否决）、Tier 3 人工校准门禁（`--calibrate`）与三臂 Pareto 对照及失败根因聚类报告（`--diff-report`）。
10. `build-review-dataset2.js` 与 `review-dataset2-transform.js`：从公开 GitHub PR review comments 构造或离线重归一化并按 Repo+PR 整组切分（`--resplit-by-pr`）`skill-opt/data/review-dataset2/` 弱标注语料，确保跨 split PR 重叠为 0（不做伪造补标）。

## 候选红线摘要约定

候选文件默认位置：

```text
skill-opt/outputs/<run-id>/best_skill.md
```

执行：

```bash
node skill-opt/scripts/summarize-review-candidate.js <run-id>
```

脚本会比较当前 `skills/review/SKILL.md` 和候选文件，并把摘要写入：

```text
skill-opt/docs/runs/<run-id>-candidate.md
```

摘要只记录新增/删除行数量、关键词信号、禁止结论、关键术语缺失、缺失必保红线禁令、允许高危自动动作和禁止路径依赖，不包含完整候选正文。缺少候选时输出 `WAIT_FOR_CANDIDATE`，不会伪造采纳结论。命中任一高风险项时输出 `REJECT_RECOMMENDED`。

## 已落地的 V4 闭环能力（V4-P1-WP5 / WP6）

1. 多宿主真多轮行为评测引擎（`behavior-adapters.js` + `astra-behavior-eval.js`：支持 `codex` / `claude` / `opencode`、真实双轮确认状态机、反证测试与隔离插件发现）。
2. 三层分级判分与诊断（`eval-judge.js`：Tier 1 确定性断言 + Tier 2 原子布尔 Rubric 异构 Judge + Tier 3 人工校准集一致率/κ 门禁 + 失败根因聚类与三臂 Pareto 对照）。
3. 多类型金标与留出集（`review-golden` 84 条全 7 类系统特征 + 冻结 `test` 留出集；`review-dataset2` 按 PR 归组跨 split 重叠为 0）。

## 禁止动作

脚本不得：

1. 读取生产配置、生产凭证或连接串；模型配置只允许通过当前 shell 环境变量加载，不得打印或写入 tracked 文件。
2. 连接生产环境、调用生产接口、读取生产日志或执行生产 SQL。
3. 处理未脱敏客户信息、未脱敏生产数据或真实 MR 原文。
4. 自动覆盖任何运行 Skill 文件。
5. 修改 plugin manifest 或安装器，把 `skill-opt/` 暴露为运行资产。
6. 自动提交、推送、合并、发布或回滚。

## 依赖边界

本目录统一使用 Node.js 18+ 内置模块，不再维护 Python/`uv` 运行依赖或外部 `skillopt` 包。所有脚本不属于 hicode 运行资产，不安装到目标项目。
