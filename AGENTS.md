# AGENTS.md

本文件是本仓库 Coding Agent 的第一入口，用于指导 Agent 建设 hicode 工程资产。

## 1. 项目定位

本仓库用于建设面向高严谨业务系统的 hicode 工程化体系，交付可复用的 Claude Code plugin、Agent 入口规则、上下文文档、直接执行型 Skill、专业子 Agent、规则、模板、Hook 说明和验收资产。

本体系的默认服务对象是金融、保险、支付、清结算、账务、计费、订单履约等金融或类金融高严谨业务系统，以及其他对业务规则严谨性、逻辑边界、交易或数据一致性、可审计性有同等级要求的系统。后续 hicode 资产设计必须按高严谨业务系统风险标准处理领域业务逻辑严谨性、金额与关键数值精度、交易与数据一致性、状态流转、幂等、并发、权限、审计、隐私、适用监管与合规、生产变更、回滚和发布准入。

本仓库不是金融、类金融或其他目标业务系统，不实现真实业务功能，不操作生产环境。

本仓库维护直接遵守本文件，不调用面向目标业务项目的六个 hicode 场景 Skill。`skills/` 是被维护资产；仅在隔离的虚构目标项目中做行为评测，不在 hicode 仓库自身执行目标项目初始化或阶段文档流程。

## 2. 默认读取顺序

开始任何 Harness 开发任务前，默认按顺序读取：

1. `AGENTS.md`
2. `CONTEXT.md`
3. 当前任务相关的实施计划；当前 V3 简化重构使用 `docs/V3_IMPLEMENTATION_PLAN.md`

不要默认读取 `docs/研发 AI 工程化方案V1.1.md`。该文件是需求草案，后续可能持续调整。

仅在以下场景按需读取需求草案：

1. 当前工作包明确把需求草案作为输入。
2. 需要追溯某个资产设计是否来自原始方案。
3. 当前实施计划或已生成资产存在范围冲突。
4. 用户明确要求分析、校对或更新需求草案。

若需求草案与已确认的计划或用户最新指令冲突，优先以用户最新指令为准，并在输出中说明冲突。

## 3. 工作包执行规则

执行 Harness 工作时：

1. 从当前任务相关实施计划确认目标、输出、依赖和验收标准；V3 简化重构默认读取 `docs/V3_IMPLEMENTATION_PLAN.md`。
2. 只实现用户当前要求和相关实施计划要求的资产，不扩大范围。
3. 若用户要求删除、暂缓或替换某个治理机制，以用户最新指令为准，并同步清理当前入口规则和文档引用。

## 4. 资产目录规则

本仓库根目录是 hicode 设计中心和 Claude Code / Codex plugin root，并提供 OpenCode agents/skills 本地安装入口。可直接被 Coding Agent 调用或安装的入口资产放在根目录一等目录中；Hook 支撑说明放在根目录 `hooks/` 下。

目录边界：

1. 根目录 `docs/`：本仓库项目管理文档，如实施计划、需求草案和 ADR；不得作为目标 Coding Agent 默认运行资产安装。
2. 根目录 `CONTEXT.md`：项目术语表，只记录概念边界。
3. 根目录 `.claude-plugin/`：Claude Code plugin manifest；根目录 `.codex-plugin/`：Codex plugin manifest。
4. 根目录 `install.sh`：Claude Code plugin、Codex plugin 与 OpenCode agents/skills 安装器；不初始化目标项目、不复制本仓库 `docs/`、不创建 `.hicode/`。
5. 根目录 `skills/`：Claude Code 可直接调用的 6 个 hicode 直接执行型 Skill：`hi`、`init`、`scope`、`tdd`、`review`、`release`；其中 `hi` 是总入口，`hicode:init`、`hicode:scope`、`hicode:tdd`、`hicode:review`、`hicode:release` 是场景路由表达。
6. 根目录 `agents/`：hicode 专业子 Agent 源资产。
7. 根目录 `hooks/`：当前 Hook 行为说明、配置示例、触发条件、阻断建议和审计字段；不由安装器自动启用。
8. 根目录 `skill-opt/`：SkillOpt 管理侧离线评估优化目录，用于保存规划文档、脱敏样例规范、评估脚本说明和本地输出约定；非运行、非安装、非目标项目初始化资产，不保存未脱敏真实数据。
9. `skills/<skill>/`：每个 Skill 的 `SKILL.md`、规则种子和具体模板文档均平铺在各自 Skill 根目录；不再在 Skill 内维护 `rules/`、`templates/` 或重复说明类 `README.md`。
10. `skills/init/coding_rules.md`：`hicode:init` 用于创建或更新目标项目 `docs/rules/` 的种子规则；其他场景 Skill 不直接读取本文件。
11. 根目录 `archive/`：历史归档区，非运行、非安装、非默认检索；当前 Skill、Agent、Rule、Template 和 Hook 不得依赖归档资产。

不要在本仓库产出隐藏源目录 `.hicode/`。当前 `hicode:init` 只初始化目标项目入口、上下文和项目规则文档，不复制 hicode plugin 内置资产到目标项目 `.hicode/`；`install.sh` 只安装 Claude Code plugin、Codex plugin 或 OpenCode agents/skills，不执行业务项目初始化。

根目录 `references/` 已删除，不再作为当前资产目录新增或维护。历史 `references/docs/`、`references/prompts/`、`references/skills/`、`references/gates/`、`references/schemas/`、`references/examples/`、`references/init/`、`references/target-project/`、`references/rules/`、`references/templates/` 和 `references/hooks/` 内容应按 V3 计划拆解、归档或迁移；当前规则种子和模板文档放在对应 Skill 根目录，当前 Hook 说明放在根目录 `hooks/`。

## 5. Agent 职责

Agent 可以协助：

1. 拆解和执行当前实施计划中的工作包。
2. 创建和维护 hicode 文档、Skill、Agent、Rule、Template、Hook、ADR 和验收资产。
3. 检查资产之间的术语、路径、输入输出和安全规则是否一致。
4. 识别待确认问题、风险、重复规则和不可验收表述。
5. 在发现稳定术语时更新 `CONTEXT.md`。

Agent 不负责：

1. 实现试点项目业务代码。
2. 安排试点人员、发布窗口或组织运营。
3. 操作生产环境、生产配置或生产数据。
4. 替代负责人做架构、合并、发布或安全最终决策。

## 6. 文档与模板规则

创建或修改 Harness 资产时：

1. 使用中文为主，英文仅用于文件名、路径、代码标识、协议名和通用技术术语。
2. 保持文档短、清晰、可维护，避免复制大段需求草案。
3. 未确认内容标注 `待确认`。
4. 每个 Skill、Rule、Template 和 Hook 说明应明确定位、适用场景、输入、处理规则、输出格式、质量标准和安全约束。
5. 高严谨业务系统相关资产必须显式覆盖领域业务逻辑严谨性、金额与关键数值、交易与数据一致性、状态流转、幂等、并发、权限、审计、隐私、适用监管与合规、生产变更和回滚风险；金融、保险及类金融规则作为重点场景，不得被泛化表述弱化。
6. 发现上下文缺口时，优先提出具体更新建议，不把推断写成事实。
7. `CONTEXT.md` 只写术语和概念边界，不写计划、进度或详细设计。
8. 重大且难逆的治理或架构选择，先形成草稿并等待用户确认。

## 7. 安全规则

Agent 禁止：

1. 读取或输出生产账号、密码、Token、Cookie、Session、连接串、生产 IP 或内部密钥。
2. 读取 `.env`、密钥文件、生产配置文件或生产凭证。
3. 处理未脱敏客户敏感信息或未脱敏生产数据。
4. 向外部服务提交客户敏感信息、生产数据或密钥。
5. 直接操作生产环境。
6. 自动合并 MR / PR。
7. 自动发布。
8. 自动修改生产配置。
9. 删除未确认的代码、测试、配置、脚本或文档。
10. 用删除测试、降低断言、跳过 Review 或隐藏风险的方式推动通过。

敏感信息必须先脱敏，再进入 Skill 输入、报告、模板样例或测试数据。

## 8. 输出要求

分析、评审、计划、测试、发布类输出默认包含：

1. 结论。
2. 依据或证据来源。
3. 风险等级。
4. 建议动作。
5. 待确认问题。
6. 建议更新的上下文或 Harness 资产。

输出应直接、可执行、可验收。涉及文件时给出明确路径；涉及验证时说明实际运行的检查和结果。
