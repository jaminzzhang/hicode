# hicode Archive

## 定位

`archive/` 是 hicode 历史归档区，用于保存从当前资产面移出的历史资料、旧目录结构、旧 Prompt、旧 Gate、旧 Schema、旧示例、旧 manifest/profile 和过去工作包材料。

归档资产只保留追溯价值，不是当前运行资产、安装资产、默认上下文或规则源。

## 使用边界

1. 当前 Skill、Agent、Rule、Template 和 Hook 不得依赖 `archive/` 作为执行依据。
2. `install.sh` 和 `.claude-plugin/plugin.json` 不得安装或暴露 `archive/` 为目标 Coding Agent 运行资产。
3. 不默认搜索或读取 `archive/`。
4. 只有在追溯历史决策、迁移旧内容、核对 V1/V2 来源或用户明确要求时，才按需读取归档资产。
5. 归档内容不得被写成当前审批、发布、合并或生产操作依据。

## 归档规则

1. 迁移历史资产时，尽量保留原始相对路径，便于追溯。
2. 若历史内容仍有当前价值，应先提炼到 `skills/`、`agents/` 或对应 `docs/` 文档（Hook 当前仅保留根目录 `hooks/README.md` 支持状态说明），再归档原文。
3. 归档材料不得包含未脱敏客户敏感信息、生产数据、密钥、Token、生产地址或生产配置。
4. 归档不是删除；不通过归档隐藏风险、绕过 Review 或弱化安全红线。

## 已归档目录

当前归档区保存以下历史目录与记录（仅作历史追溯，不作为当前运行、安装或默认检索入口）：

1. `archive/references/`：V1/V2 及 V3 早期拆解迁移出的历史参考目录（`docs/`、`prompts/`、`skills/`、`gates/`、`schemas/`、`examples/`、`init/`、`target-project/`、`rules/`）。
2. `archive/audits-before-harness-20260906/`：2026-09-06 框架优化前的历史架构与 Skill 审查建议。
3. `archive/docs/`：已完结的早期阶段计划（`V1_IMPLEMENTATION_PLAN.md`、`V2_IMPLEMENTATION_PLAN.md`）。
4. `archive/skill-opt/docs/`：早期 SkillOpt P2/P3 执行计划（`P2_P3_EXECUTION_PLAN.md`）。
5. `archive/skill-opt/runs/`：评估器 v2 之前的历史 DeepSeek / dataset2 运行记录与候选摘要。
