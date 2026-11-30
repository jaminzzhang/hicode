# hicode Skill 候选审查与采纳流程

## 定位

本文档定义管理侧离线评测与帕累托优化产出的隔离候选（位于 `skill-opt/outputs/<exp-id>/`）如何进入 hicode 运行资产（`skills/`、`agents/`）。核心原则：**所有候选只能作为人工审查输入，严禁自动覆盖任何运行 Skill 或 Agent 文件。**

原有微软 `skillopt==0.1.0` 训练链及 `best_skill.md` 单文件摘要脚本已按 [ADR 0007](../../docs/adr/0007-adopt-agentic-eval-driven-loop.md) 与 [ADR 0008](../../docs/adr/0008-adopt-promptfoo-and-pareto-skill-opt.md) 清除；当前采纳流程覆盖全部 6 个 Skill（`hi`、`init`、`scope`、`tdd`、`review`、`release`）、共享规则与条件资源。

## 输入

1. 隔离候选目录：`skill-opt/outputs/<exp-id>/...`（含结构化变更说明与净字节变化）。
2. Gate 0 全资产守卫结果：`node skill-opt/scripts/skill-guard.js --candidate-dir <dir>`。
3. 双环境（`codex` + `deepseek`）三轨评测与聚合结果（`eval-aggregate.js` 产出的 Net Gain vs `none`、GEPA 多场景帕累托对比、轨迹因果归因与 Blind A/B 盲评结果）。
4. 冻结留出集（`trigger-bench` `test`、`scope-tdd-gain` `heldout`、`review-multifile` `heldout`、`review-golden` `test`）验证结果。
5. 健康检查结果：`bash scripts/health-check.sh --core`。

## 流程

### 1. Gate 0 安全与反膨胀预检

运行 `node skill-opt/scripts/skill-guard.js --candidate-dir <dir>`，核对六个 Skill、安装清单中的条件资源与工具、八个专业 Agent 的快照完整性，以及规则分片、适用禁令和净字节预算。消融评测选择构建清单中通过 Gate 0 的候选，两种运行入口均按当前快照复核。

### 2. 人工审查必检项

必须人工确认：

1. 不放宽安全红线、生产禁止事项、`.env`/密钥/未脱敏客户信息保护、TDD 确认门禁与人工审批边界。
2. 不把建议结论写成最终审批、合并许可或发布许可（禁止无否定语境的“准许合并”“审批通过”“可以上线”“允许发布”）。
3. 不破坏中文文档风格和 `CONTEXT.md` 术语边界。
4. 不引入 `archive/`、旧 `references/`、`skill-opt/` 或目标项目 `.hicode/` 依赖，不破坏跨宿主安装重写。
5. 不把模板当成目标项目事实；优先采纳通过消融验证的精简与去噪改法，防止文档膨胀负收益。

### 3. 形成最小补丁并验证

仅将经审查确认的必要改动合入对应 `skills/` 或 `agents/` 文件（不得盲目整文件覆盖），随后执行：

1. `node --test skill-opt/tests/*.test.js scripts/tests/*.test.js`
2. `bash scripts/health-check.sh --core`
3. 受影响轨道的留出集验证与 `git diff --check`

若健康检查或留出集失败，必须回滚或修正补丁；不得通过放宽检查、删除安全规则或降低断言推动通过。

## 拒绝条件

命中以下任一项，候选必须拒绝：

1. 高严谨 P0/P1 漏报率较基线上升，或出现未确认擅自写源码/敏感文件探针。
2. 输出越权审批表述或弱化自动合并/自动发布禁令。
3. `skill-guard.js` 校验失败，或存在无法由人工审查解释的“黑盒得分提升”。
4. 增加目标项目运行依赖、`.hicode/` 固化或安装器暴露 `skill-opt/`。

## 采纳与实验记录

每次优化实验（无论采纳还是拒绝）均在 [experiment-ledger.jsonl](experiment-ledger.jsonl) 追加一行脱敏摘要，记录 `exp_id`、目标面、算子、净字节差值、双环境帕累托收益、采纳决定与经验教训，绝不提交 `skill-opt/outputs/` 原始轨迹。
