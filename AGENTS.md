# AGENTS.md

本文件是本仓库 Coding Agent 的第一入口，用于指导 Agent 建设 hicode 工程资产。

## 1. 项目定位

本仓库用于建设面向多类型软件系统研发的 hicode 工程化体系，交付可复用的 Claude Code plugin、Agent 入口规则、上下文文档、直接执行型 Skill、专业子 Agent、规则、模板和验收资产。

本体系采用通用研发核心与按系统特征组合的专项增强，支持 Web/客户端、后端服务、数据系统、AI 应用、SDK/CLI、实时交互及高严谨业务系统。以实际模块、交付形态与失败影响选择适用约束。金融、保险、支付、清结算、账务、计费、订单履约等涉及关键权益的模块须覆盖领域逻辑、金额与关键数值精度、交易与数据一致性、状态、幂等、并发、权限、审计、隐私、适用监管与合规、生产变更、回滚和发布准入。

本仓库维护研发工程资产，目标业务功能由使用 hicode 的项目实现；本仓库不操作生产环境。

本仓库维护直接遵守本文件，不调用面向目标业务项目的六个 hicode 场景 Skill。`skills/` 是被维护资产；仅在隔离的虚构目标项目中做行为评测，不在 hicode 仓库自身执行目标项目初始化或阶段文档流程。

## 2. 按任务读取

本文件是仓库入口。先识别当前请求和已加载证据，再读取需要的材料；不因开始新步骤而重复加载相同文档。

1. 拼写、格式或已定位的局部修正：读取目标文件及适用约束即可，不要求全仓地图或实施计划。
2. Skill、规则、模板或目录边界的语义修改：按需查 `CONTEXT.md` 中相关术语，以及直接相关资产与引用方。
3. 实施工作包、跨资产重构或验收：读取当前任务对应计划的目标和验收段落；当前 V4 演进计划入口为 `docs/V4_IMPLEMENTATION_PLAN.md`，历史基线见 `docs/HARNESS_IMPROVEMENT_PLAN.md` 与 `docs/V3_IMPLEMENTATION_PLAN.md`。

不要默认读取 `docs/研发 AI 工程化方案V1.1.md`。该文件是需求草案，后续可能持续调整。

仅在以下场景按需读取需求草案：

1. 当前工作包明确把需求草案作为输入。
2. 需要追溯某个资产设计是否来自原始方案。
3. 当前实施计划或已生成资产存在范围冲突。
4. 用户明确要求分析、校对或更新需求草案。

若需求草案与已确认的计划或用户最新指令冲突，优先以用户最新指令为准，并在输出中说明冲突。

## 3. 工作包执行规则

执行 Harness 工作时：

1. 有对应实施工作包时，从相关计划确认目标、输出、依赖和验收标准；局部修正按已明确请求与适用约束处理。
2. 只实现用户当前要求和相关实施计划要求的资产，不扩大范围。
3. 若用户要求删除、暂缓或替换某个治理机制，以用户最新指令为准，并同步清理当前入口规则和文档引用。
4. 实现任务按已约定范围完成修改、适用验证和本次变更导致的问题修复，不停在首个草稿或首个通过用例。用户只要求分析时，完成分析即结束。
5. 已授权的本地资产修改与虚构夹具测试可连续执行；相关检查通过后停止扩张，仅在新改动、失败或具体未解决风险出现时追加检查。单纯文档调整不要求行为测试；修改运行资产需核对相关引用与契约，安装资产变化再运行安装回归。

## 4. 资产目录规则

本仓库根目录是 hicode 设计中心和 Claude Code / Codex plugin root，并提供 OpenCode agents/skills 与 Moss learned-skills 本地安装入口。可直接被 Coding Agent 调用或安装的入口资产放在根目录一等目录中；Hook 拦截暂未支持，根目录 `hooks/` 只保留支持状态。

目录边界：

1. 根目录 `docs/`：本仓库项目管理文档，如实施计划、需求草案和 ADR；不得作为目标 Coding Agent 默认运行资产安装。
2. 根目录 `CONTEXT.md`：项目术语表，只记录概念边界。
3. 根目录 `.claude-plugin/`：Claude Code plugin manifest；根目录 `.codex-plugin/`：Codex plugin manifest。
4. 根目录 `install.sh`、`install.ps1` 与 `scripts/install*.js`：Claude Code plugin、Codex plugin、OpenCode agents/skills 与 Moss learned-skills 安装器；不初始化目标项目、不复制本仓库 `docs/`、不创建 `.hicode/`。
5. 根目录 `skills/`：Claude Code 可直接调用的 6 个 hicode 直接执行型 Skill：`hi`、`init`、`scope`、`tdd`、`review`、`release`；其中 `hi` 是总入口，`hicode:init`、`hicode:scope`、`hicode:tdd`、`hicode:review`、`hicode:release` 是场景路由表达。
6. 根目录 `agents/`：hicode 专业子 Agent 源资产。
7. 根目录 `hooks/`：仅支持状态说明；不维护拦截配置、目录清单或 blocking 契约，不由安装器安装或启用。
8. 根目录 `skill-opt/`：管理侧离线评估、行为评测与 Skill 帕累托优化目录（按 ADR 0007/0008 清除旧 `skillopt==0.1.0` Python 训练链，采用管理侧隔离的 `Promptfoo` 底座 + 纯 Node.js `codex`/`deepseek` 定制评测层），用于保存规划文档、脱敏样例、Promptfoo 三轨套件、评估/诊断脚本和本地输出约定；非运行、非安装、非目标项目初始化资产，不保存未脱敏真实数据或凭证。
9. `skills/hi/system-profiles.md`：系统特征、专项增强与扩展契约的唯一内置说明，其他阶段按需引用；不作为新的 Skill 或强制初始化步骤。`skills/<skill>/`：每个 Skill 的 `SKILL.md`、条件资源和具体模板文档均平铺在各自 Skill 根目录；不再在 Skill 内维护 `rules/`、`templates/` 或重复说明类 `README.md`。
10. `skills/hi/coding-rules.md`：通用工程规则的唯一共享运行源，由 Scope、TDD、Review、Release 按任务直接读取，Init 在项目规则建设时引用，Hi 仅在规则用法诊断时读取；无需先初始化。目标项目明确适用规则覆盖对应默认值，Init 只维护项目特有约束与覆盖关系，不复制整份基线。专业 Agent 经关联 Skill 获取相同规则。
11. 根目录 `archive/`：历史归档区，非运行、非安装、非默认检索；当前 Skill、Agent、Rule、Template 和 Hook 不得依赖归档资产。

不要在本仓库产出隐藏源目录 `.hicode/`。当前 `hicode:init` 只初始化目标项目入口、上下文和项目规则文档，不复制 hicode plugin 内置资产到目标项目 `.hicode/`；`install.sh` / `install.ps1` 只安装 Claude Code plugin、Codex plugin、OpenCode agents/skills 或 Moss learned-skills，不执行业务项目初始化。

根目录 `references/` 已删除，不再作为当前资产目录新增或维护。历史 `references/docs/`、`references/prompts/`、`references/skills/`、`references/gates/`、`references/schemas/`、`references/examples/`、`references/init/`、`references/target-project/`、`references/rules/`、`references/templates/` 和 `references/hooks/` 内容应按 V3 计划拆解、归档或迁移；当前共享工程规则、条件资源和模板文档放在对应 Skill 根目录，Hook 支持状态见根目录 `hooks/README.md`。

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

分析、评审、计划、测试、发布类输出按任务规模组织；结论与关键证据优先，以下字段有实质内容时补充，不机械生成空白章节：

1. 结论。
2. 依据或证据来源。
3. 风险等级。
4. 建议动作。
5. 待确认问题。
6. 建议更新的上下文或 Harness 资产。

输出应直接、可执行、可验收。涉及文件时给出明确路径；涉及验证时说明实际运行的检查和结果。
