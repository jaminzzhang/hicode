# hicode SkillOpt 引入实施计划

## 定位

本计划用于维护 hicode 管理侧离线评估优化（SkillOpt + Astra 行为评测）的当前实施口径。`skill-opt/` 不属于目标项目默认运行资产，不由 plugin 安装器自动启用；**凡是 SkillOpt 样例、评估口径或提示词与 hicode 运行 Skill 存在冲突，一律以 hicode 现行 Skill 为准。**

当前口径已收敛为 **评估器 v2 + 隔离行为评测**：
1. `review-evaluator.js` 执行确定性报告契约检查，关键词只作候选召回，必须配合与样例和报告 SHA-256 绑定的独立语义复核才可给 `hard_pass=true`；未复核时 `hard_pass=false`、`score=null`。
2. `run-review-skillopt-eval.py` 可用于 direct chat 采集待复核报告；在逐报告独立语义复核接入前，`run-review-train.py` 仅保留 `--dry-run` 接线校验，非 `--dry-run` 返回退出码 2（不再以未复核全零奖励自动产出 `best_skill.md`）。
3. 端到端工具行为与 TDD 拆分确认点通过 `astra-behavior-eval.js`（29 例虚构夹具）独立复核。根目录 `pyproject.toml`、`uv.lock` 和 `.python-version` 仅作为管理侧 Python 依赖入口。

参考资料：

1. SkillOpt 官方指南：`https://microsoft.github.io/SkillOpt/docs/guideline.html`
2. SkillOpt GitHub：`https://github.com/microsoft/SkillOpt`
3. 本仓库 ADR：`docs/adr/0004-adopt-skillopt-management-side-offline-optimization.md`
4. 评估器 v2 规范：`skill-opt/docs/EVALUATOR_SPEC.md`
5. 行为评测说明：`skill-opt/docs/ASTRA_BEHAVIOR_EVAL.md`

## 已确认决策

1. SkillOpt 与行为评测仅作 hicode 管理侧离线评估优化链路，不进入目标项目默认运行上下文；与 hicode 运行 Skill 冲突时以 hicode 为准。
2. `hicode:review` 报告契约与 6 个 Skill 的触发边界、安全红线和行为场景共同构成回归面；优化目标必须保持多类型软件系统适配与高严谨业务专项保障，不得退化为单一行业专用。
3. 正式金标数据只使用人工构造、脱敏样本（`review-golden/items.jsonl`）；公开来源弱标注语料（`review-dataset2`）使用 `--profile public-corpus` 诚实报告分布、缺口与 PR 重叠，不做伪造补标，不冒充正式留出集。
4. `hicode:review` 评估采用评估器 v2：确定性报告契约检查 + 绑定哈希的独立语义复核；目标模型自评与旧关键词分数均不能作为通过或采纳依据。
5. SkillOpt 相关资产集中放在根目录 `skill-opt/` 下，分为 `docs/`、`data/`、`configs/`、`scripts/`、`tests/`、`outputs/`。
6. `skill-opt/outputs/` 与 `skill-opt/docs/runs/` 均为本地生成输出，默认不提交；历史早期运行记录已归档至 `archive/skill-opt/runs/`。
7. 候选 `best_skill.md` 不自动覆盖 `skills/review/SKILL.md`，必须经过候选红线差异检查（含语义级“禁止自动合并/禁止自动发布”检查与基线漂移检测）及人工补丁审查。
8. 真实 SkillOpt 接入采用本仓库本地 wrapper + adapter、外部安装 `skillopt==0.1.0` 包的形态，不 fork、不 vendoring、不修改上游源码。
9. 接入逐报告独立语义复核前，不以未复核的全零奖励驱动自动训练；`run-review-train.py` 非 `--dry-run` 直接退出 `2`，独立报告采集走 `run-review-skillopt-eval.py`。
10. 模型后端只支持 OpenAI-compatible 或 Azure OpenAI chat；配置通过当前 shell 或官方 `.env` 加载，禁止把凭证写入仓库文件、日志或摘要。
11. 正式金标 canonical 数据源为提交的 JSONL，SkillOpt split directory 按 run 派生至 `skill-opt/outputs/<run-id>/split/`，不手工维护。

## 范围内

1. 维护 `skill-opt/` 规划、数据规范、评估器 v2 规范、Astra 行为评测规范和采纳流程。
2. 维护 `skill-opt/data/review-golden/items.jsonl` 人工脱敏金标、`review-dataset2` 弱标注语料转换与 `--profile public-corpus` 诚实诊断脚本。
3. 维护 `review-evaluator.js`（v2 报告契约 + 独立语义复核绑定）和 `astra-behavior-eval.js`（29 例隔离行为夹具）。
4. 维护 `hicode_review` SkillOpt adapter、`run-review-skillopt-eval.py` 报告采集入口，以及 `run-review-train.py` / `run-review-train-deepseek.sh` 的 `--dry-run` 接线检查与禁用护栏。
5. 维护 `review-candidate.js` / `summarize-review-candidate.js` 候选红线差异摘要，仓库内文件展示相对路径，外部文件展示文件名与内容摘要。
6. 维护健康检查，确保 `skill-opt/` 不被 plugin manifest 或安装器暴露。

## 范围外

1. 不创建来自真实项目的训练数据集或导入未脱敏真实项目样例。
2. 不把模型凭证写入仓库文件、运行摘要或候选 Skill。
3. 不在缺少独立语义复核时以未复核奖励启动自动训练，也不自动修改 `skills/review/SKILL.md`。
4. 不修改 plugin manifest 或安装器以暴露 `skill-opt/`。
5. 不提交 SkillOpt 原始轨迹、rollout、checkpoint 或本地运行输出。
6. 不 fork 或 vendoring SkillOpt 上游源码。

## 当前执行链路

### 数据与评估器 v2

1. 正式金标校验：`node skill-opt/scripts/validate-review-dataset.js skill-opt/data/review-golden/items.jsonl`。
2. 公开弱标注语料诊断：`node skill-opt/scripts/validate-review-dataset.js --profile public-corpus skill-opt/data/review-dataset2/items.jsonl`。
3. 单条输出评估与独立复核绑定：`node skill-opt/scripts/evaluate-review-output.js <item.json|items.jsonl> <output.md> [item-id] [independent-review.json]`。
4. 隔离行为夹具准备：`node skill-opt/scripts/astra-behavior-eval.js`（29 例 / 87 隔离任务，显式 `--execute` 才调用模型）。

### SkillOpt 接线与报告采集

检查训练接线时使用 `--dry-run`。

```bash
bash skill-opt/scripts/run-review-train-deepseek.sh --run-id train-preview --dry-run
```

预览评估输入时运行以下命令。它生成派生的 `split/` 和 `eval-dry-run.json`，无需调用模型。

```bash
uv run python skill-opt/scripts/run-review-skillopt-eval.py --run-id review-preview --skill skills/review/SKILL.md --dry-run
```

采集报告时先配置模型后端，再用单独的 run ID 执行评估。以下命令将报告写入 `skill-opt/outputs/review-collect/predictions/<样例 ID>/response.md`，每份报告都需独立语义复核。

```bash
uv run python skill-opt/scripts/run-review-skillopt-eval.py --run-id review-collect --skill skills/review/SKILL.md
```

不带 `--dry-run` 运行 `run-review-train.py` 当前返回退出码 `2`（零写入、零模型调用），待接入可信独立语义复核后再启用训练闭环。

### 候选采纳

若后续经独立复核链路产出候选 `skill-opt/outputs/<run-id>/best_skill.md`，先运行候选红线摘要：

```bash
node skill-opt/scripts/summarize-review-candidate.js <run-id>
```

候选摘要记录新增/删除行数、关键词信号、禁止结论、被移除关键术语、缺失必保红线禁令（`禁止自动合并`/`禁止自动发布`）、允许高危自动动作、基线红线漂移和禁止路径依赖。仓库内文件使用相对路径，仓库外的基线和候选只显示文件名，文件存在时附内容的 SHA-256。缺少候选输出 `WAIT_FOR_CANDIDATE`；命中任一高风险项输出 `REJECT_RECOMMENDED`。

## 验收标准

1. `skill-opt/` 目录边界写入 `AGENTS.md` 和 `CONTEXT.md`。
2. `docs/adr/0004-adopt-skillopt-management-side-offline-optimization.md` 记录关键决策。
3. 健康检查覆盖 `skill-opt/` 不被 plugin manifest 或安装器暴露。
4. `skill-opt/outputs/` 默认被 Git 忽略，但 `README.md` 可提交。
5. `uv run python -m unittest discover -s skill-opt/tests/python` 通过。
6. `node --test skill-opt/tests/*.test.js` 通过。
7. `bash scripts/health-check.sh` 通过。

## 风险

| 风险 | 等级 | 控制措施 |
|---|---|---|
| 训练数据夹带敏感信息 | P0 | 只允许人工构造脱敏样例；禁止真实会话、真实 MR、生产日志和客户信息 |
| 候选 Skill 自动覆盖运行资产 | P0 | 只允许人工采纳补丁流程；健康检查和 held-out eval 后才能合入 |
| evaluator 只追求格式不识别高风险 | P1 | 必须包含 `must_find`、`must_not_claim`、`min_risk` 和安全红线判分 |
| SkillOpt 输出被提交到 Git | P1 | `skill-opt/outputs/` 默认 gitignore，只保留 README |
| `skill-opt/` 被安装到目标项目 | P1 | 健康检查约束 manifest 和安装器不得引用或复制该目录 |
| 首版 rollout 误用真实 agent harness | P1 | 当前只用 direct chat target；exec 后端留作后续回归 |
| 模型凭证泄露到仓库或摘要 | P0 | API key 只走当前 shell 环境变量或 SkillOpt 官方 `.env` 约定；禁止命令行 key、输出打印和 tracked 配置落密钥 |
| JSONL 与 split 双维护导致数据漂移 | P2 | 只提交 JSONL，split directory 每次按 run 生成到本地输出 |
| 训练失败难定位 | P2 | 保留 train dry-run、极小训练参数、per-run 输出目录和运行摘要 |
| 上游 SkillOpt 接口漂移 | P2 | 首版固定 PyPI `skillopt==0.1.0`；不依赖 main 分支 |

## 建议动作

1. 下一轮优化优先补充更高区分度的脱敏 train/val 样例。
2. 候选采纳前必须复跑健康检查和 held-out eval。
3. 若需要真实 agent harness 回归，应新增独立阶段和 ADR，不混入当前 direct chat train 链路。

## 评估器 v2 兼容说明

当前契约以 `skill-opt/docs/EVALUATOR_SPEC.md` 为准。未完成独立语义复核时 hard_pass=false、score=null；旧关键词分数不能证明效果或驱动候选采纳。direct chat 仅可采集待复核报告，不能拿未复核的全零奖励启动训练优化。行为回放入口与实测边界见 `skill-opt/docs/ASTRA_BEHAVIOR_EVAL.md`。
