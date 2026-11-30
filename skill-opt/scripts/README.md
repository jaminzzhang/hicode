# skill-opt scripts

## 定位

本目录用于放置管理侧纯 Node.js 离线评估与行为评测脚本。与 hicode 运行 Skill 存在冲突时，一律以 hicode 现行 Skill 为准。原有基于 `skillopt==0.1.0` 的 Python 训练链与配置/依赖已按 [ADR 0007](../../docs/adr/0007-adopt-agentic-eval-driven-loop.md) 清除；当前已建成纯 Node.js 18+ 的多宿主真多轮 Agentic Eval-Driven Loop 底座。

## 当前脚本

1. `review-dataset.js`：解析 JSONL、校验 `hicode_review` 样例 schema、明显密钥模式，支持默认 `golden` 严格覆盖校验与 `public-corpus` 真实分布及 PR 重叠诊断。
2. `validate-review-dataset.js`：命令行数据集校验入口（支持 `--profile golden|public-corpus`）。
3. `review-evaluator.js`：对保存的 Review 输出执行评估器 v2 确定性报告契约检查（含多类型安全红线概念族匹配）与独立语义复核绑定。
4. `evaluate-review-output.js`：命令行 Review 输出评估入口。
5. `behavior-adapters.js`：多宿主 CLI 适配器（`codex`/`deepseek`/`claude`/`opencode`）、Tier 1 确定性工作区/输出断言与反证测试执行器。
6. `deepseek-harness.js`：纯 Node.js 18+ 沙箱化多步工具调用 DeepSeek Agentic Harness（支持 OpenAI 兼容端点、渐进披露目录发现、原生双轮会话续聊与 `.env` 敏感探针拦截）。
7. `astra-behavior-eval.js`：46 个虚构工作流场景（100% 覆盖 Tier 1 断言与原子 Rubric），支持 `codex`/`deepseek`/`claude`/`opencode`、双轮证据哈希完整性校验与 `--continue-on-error`。
8. `trace-analyzer.js`：归一化解析四宿主 `trace.jsonl`（触发 Skill、加载条件资源与分片精准率/召回率、工具调用统计、Token 分解、敏感探针）。
9. `eval-judge.js` 与 `judge-runner.js`：Tier 2 原子布尔 Rubric 异构 Judge 执行与裁决、Blind A/B 盲评有效增益比较器、Tier 3 严格 `AND` + 零漏杀人工校准门禁（`--calibrate` / `--calibrate-live`）以及多臂对照报告。
10. `eval-aggregate.js`：桥接 `astra-behavior-eval` 与 Promptfoo 输出，生成 `scope`/`tdd` 相对无 Skill 有效增益表、GEPA 多场景帕累托矩阵与轨迹因果诊断报告。
11. `skill-guard.js`：覆盖六个 Skill、共享资源与八个专业 Agent 的 Gate 0 安全红线（含语义级自动合并/发布禁令与基线漂移检查）与反膨胀守卫。
12. `build-trigger-bench.js`、`ablation-builder.js`、`run-track-eval.js` 与 `env-loader.js`：分别构建 Track 1 触发基准（101 例 60/40 切分）、Track 2 隔离减负消融候选（`OP-3 PRUNE_COMPRESS`）、零原生依赖三轨执行入口，以及调用方环境变量解析。隔离命令使用独立的最小环境。

## 全资产候选守卫约定（Gate 0）

任何隔离候选目录（位于 `skill-opt/outputs/<exp-id>/<candidate-id>/`）必须先运行通用守卫：

```bash
node skill-opt/scripts/skill-guard.js --candidate-dir skill-opt/outputs/<exp-id>/<candidate-id>
```

守卫覆盖全 6 Skill 必保契约、自动合并/自动发布语义禁令、禁止审批词、禁用路径依赖与净字节预算，严禁自动覆盖运行资产。原有仅面向微软 SkillOpt `best_skill.md` 的 `review-candidate.js` 与 `summarize-review-candidate.js` 已清除。

### 构建与选择消融候选

从仓库根目录运行 `node skill-opt/scripts/ablation-builder.js`。每次构建独占一个新的 `skill-opt/outputs/ablation-*` 目录。显式指定 `--out` 时，父目录必须已存在于 `skill-opt/outputs/` 内，指定目录必须尚不存在。

构建结果的 `out_root` 与 `guard_passing_candidates` 给出可选候选。将选定候选的绝对路径设置为 `HICODE_ABLATION_DIR`，通过 `npm --prefix skill-opt run eval:ablation` 执行 Promptfoo 对照。原生入口可使用同一变量，或运行 `node skill-opt/scripts/run-track-eval.js --track ablation --ablation-dir <候选绝对路径>`。添加 `--dry-run` 会完成门禁核验并显示任务数量。

`skill-opt/data/ablation-sections.json` 登记各章节的稳定 ID、标题与规范化正文 SHA-256。标题或正文变更须在复核后同步登记；章节顺序可调整。候选清单绑定基线和完整运行资产快照，评测启动时重新执行 Gate 0，核对当前内容仍与选定消融操作一致。未通过的候选可用于本地诊断。

## 已落地的 ADR 0007 / 0008 闭环能力

1. 管理侧 Promptfoo 底座 + 双验证环境（`codex` + 工具态 `deepseek-harness.js`）与三轨套件（Track 1 触发选路 / Track 2 `scope` & `tdd` 无 Skill 有效增益与减负消融 / Track 3 高严谨跨文件多文件审查）。
2. 三层分级判分与盲评诊断（Tier 1 确定性断言与反证测试 + Tier 2 原子布尔 Rubric 异构 Judge 与 Blind A/B + Tier 3 严格 `AND` 零漏杀校准 + 轨迹因果归因）。
3. 多类型金标与留出集（`review-golden` 84 条全 7 类系统特征 + `trigger-bench` 101 例 + `scope-tdd-gain` 16 例 + `review-multifile` 12 例）。

## 禁止动作

脚本不得：

1. 读取生产配置、生产凭证或连接串；模型配置只允许通过当前 shell 环境变量加载，不得打印或写入 tracked 文件。
2. 连接生产环境、调用生产接口、读取生产日志或执行生产 SQL。
3. 处理未脱敏客户信息、未脱敏生产数据或真实 MR 原文。
4. 自动覆盖任何运行 Skill 文件。
5. 修改 plugin manifest 或安装器，把 `skill-opt/` 暴露为运行资产。
6. 自动提交、推送、合并、发布或回滚。

## 依赖边界

`skill-opt/scripts/` 全部脚本统一使用 Node.js 18+ 内置模块，不再维护 Python/`uv` 运行依赖或旧 `skillopt` 包。按 [ADR 0008](../../docs/adr/0008-adopt-promptfoo-and-pareto-skill-opt.md)，仅在管理侧 `skill-opt/package.json` 中独立声明 `promptfoo` 作为 `devDependencies`（`skill-opt/node_modules/` 被 Git 忽略），所有运行资产、微工具与安装包继续严格保持零第三方依赖。
