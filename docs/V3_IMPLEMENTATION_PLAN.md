# V3 简化重构实施计划

当前维护接续 [Harness 框架优化与验收](HARNESS_IMPROVEMENT_PLAN.md)。2026-09-06 用户确认暂不支持 Hook 拦截；下文已执行工作包中的 Hook 形态及旧展示/确认方式仅保留历史含义，当前执行以最新计划和运行资产为准。系统适用范围已于 2026-09-13 接续为多类型研发与专项增强，当前定位见根目录 `AGENTS.md`；下文范围表述记录 V3 当时的决策。

## 1. 计划定位

本计划用于执行 hicode V3 简化重构，将当前 hicode 从 V1/V2 建设期资产库收敛为更小、更清晰的 Claude Code plugin 和 hicode 设计中心。

V3 的核心目标不是新增业务能力，而是降低当前资产目录、Skill 引用链路和目标项目初始化机制的复杂度，让 Coding Agent 使用 hicode 时优先读取直接可执行的 Skill、必要规则和输出模板。

hicode 的目标项目范围按“高严谨业务系统”定义：金融、保险及类金融系统是重点场景，同时覆盖其他对业务规则严谨性、逻辑边界、交易或数据一致性、可审计性有同等级要求的系统。

本计划是 V3 重构的执行基准。V1/V2 计划和历史资产只保留追溯价值，不再指导本轮重构。

## 2. 已确认决策

1. 根目录 `hooks/` 当前只保留暂未支持的状态说明；根目录 `references/` 已删除，不再作为当前资产目录维护。
2. 根目录 `archive/` 是历史归档区，非运行、非安装、非默认检索。
3. 根目录 `skills/` 保留 6 个入口：`hi`、`init`、`scope`、`tdd`、`review`、`release`；其中 `hi` 是总入口，`hicode:init`、`hicode:scope`、`hicode:tdd`、`hicode:review`、`hicode:release` 是场景路由表达。
4. 6 个 Skill 要直接告诉 Coding Agent 做什么、按什么顺序做、何时停止和如何输出，不能只引用旧细粒度 Skill。
5. 根目录 `agents/` 继续保留 8 个专业子 Agent，但保持短角色入口定位。
6. 旧 Prompt、Gate、Schema、Example、Regression、Guide、manifest/profile 和 `DAILY/LIBRARY` 机制不再作为当前资产类型保留。
7. 旧 guide 内容先提炼进 Skill/Agent，再归档原文。
8. 旧 Prompt 内容拆为执行规则、输出骨架和历史原文：规则进 Skill、Agent 或 `skills/init/coding_rules.md`，输出骨架进对应 Skill 根目录模板，原文归档。
9. 旧 Gate 内容拆为判定规则和报告模板：规则进 Skill、Agent、Hook 或 `skills/init/coding_rules.md`，模板进对应 Skill 根目录，原文归档。
10. 旧 JSON Schema 归档，当前使用 Markdown 结构化输出规则。
11. 目标项目入口补充片段由 `skills/init/hicode-entry-section.md` 承载；完整 `AGENTS.md` 或 `CLAUDE.md` 入口主体优先由 Agent 可执行初始化能力生成。OpenCode TUI `/init` 等用户手工命令不能由 Agent 代替执行。
12. `hicode:init` 只初始化目标项目入口、上下文和项目规则文档，不复制 hicode plugin 资产到目标项目 `.hicode/`。
13. `.claude-plugin/plugin.json`、`.codex-plugin/plugin.json` 和 `install.sh` 不得把本仓库 `docs/`、历史文档或 `archive/` 安装为目标 Coding Agent 运行资产。
14. V3 按工作包推进，工作包只保留目标、输入、输出、依赖和验收标准；当前推进以用户最新指令和本计划为准。
15. hicode 以高严谨业务系统为目标项目边界；金融、保险及类金融系统是重点场景，但其他具备同等级业务规则严谨性、逻辑边界、交易或数据一致性、可审计性要求的系统同样适用。

## 3. 范围边界

### 3.1 本轮范围内

1. 更新本仓库入口规则、术语上下文和 V3 实施计划。
2. 历史上曾重组 `references/` 为 `rules/`、`templates/`、`hooks/`；当前规则和模板已收敛到 `skills/`，Hook 已提升到根目录 `hooks/`。
3. 建立根目录 `archive/` 并归档历史资产。
4. 将旧 Prompt、Gate、Schema、Example、Guide、manifest/profile 中仍有效内容拆解到当前资产。
5. 重写 6 个根目录 Skill，使其成为直接执行型说明。
6. 更新 8 个 Agent 的旧路径引用，保持短角色入口。
7. 检查 `.claude-plugin/plugin.json`、`.codex-plugin/plugin.json` 和 `install.sh` 的安装边界。
8. 做路径、一致性、归档依赖和安全红线验收。

### 3.2 本轮范围外

1. 不实现金融、类金融、其他高严谨业务系统或试点业务系统代码。
2. 不操作生产环境、生产配置、生产数据或生产日志。
3. 不自动合并、发布、回滚或修改生产配置。
4. 不恢复 `.hicode/` 资产固化、manifest/profile 或 `DAILY/LIBRARY` 选择性初始化机制。
5. 不新增自动化 CI/CD、发布平台、指标看板或真实 Hook 执行器。
6. 不把根目录 `docs/` 安装到目标 Coding Agent 作为运行上下文。

## 4. 工作包规则

V3 工作包编号使用 `V3-P<阶段号>-WP<序号>`。

每个工作包必须具备：

1. 目标。
2. 输入。
3. 输出。
4. 依赖。
5. 验收标准。

工作包不再维护独立动态状态文档。是否启动、暂缓或验收某个工作包，以用户最新指令和本计划中的目标、输出、依赖、验收标准为准。

## 5. 阶段总览

| 阶段 | 名称 | 目标 | 主要交付物 |
|---|---|---|---|
| V3-P1 | 规划与入口规则 | 固化 V3 决策、计划和本仓库入口规则 | `docs/V3_IMPLEMENTATION_PLAN.md`、`AGENTS.md`、`CONTEXT.md`、ADR 0003 |
| V3-P2 | 目录结构与归档迁移 | 建立新目录骨架并归档历史资产 | `archive/`、`references/rules/`、`references/templates/`、`references/hooks/`、`references/README.md` |
| V3-P3 | 规则与模板重组 | 从旧资产中提炼当前规则和模板 | 场景 rules、项目模板、输出模板、Markdown 结构化输出规则 |
| V3-P4 | Skill 直接执行化 | 重写 6 个根目录 Skill，移除旧引用链路 | `skills/hi`、`init`、`scope`、`tdd`、`review`、`release` |
| V3-P5 | Agent 与 Hook 边界修正 | 修正 Agent 旧路径引用并收敛 Hook 说明 | 8 个 Agent、`hooks/` |
| V3-P6 | 安装边界与一致性验收 | 验证当前资产不依赖归档和旧目录 | 检查报告、路径检查、安装边界检查 |

## 6. V3-P1 规划与入口规则

### V3-P1-WP1 V3 实施计划与入口规则

目标：建立 V3 简化重构执行基准，并同步本仓库入口规则。

输入：

1. `AGENTS.md`
2. `CONTEXT.md`
3. `docs/adr/0003-simplify-hicode-reference-assets-and-direct-skills.md`
4. 本轮 grill-with-docs 已确认决策

输出：

1. `docs/V3_IMPLEMENTATION_PLAN.md`
2. 更新后的 `AGENTS.md`
3. 已整理 V3 术语边界的 `CONTEXT.md`
4. `docs/adr/0003-simplify-hicode-reference-assets-and-direct-skills.md`

依赖：项目负责人确认启动 V3。

验收标准：

1. V3 计划明确当前资产边界、范围内外、阶段、工作包和验收口径。
2. `AGENTS.md` 的默认读取顺序和目录边界不再把 V1 计划或旧 `references/` 子目录作为当前执行基准。
3. `CONTEXT.md` 已记录 V3 已确认术语边界。
4. 本工作包不移动 `references/` 文件，不创建归档迁移内容，不重写 6 个 Skill。

## 7. V3-P2 目录结构与归档迁移

### V3-P2-WP1 当前目录骨架与归档目录

目标：建立 V3 当前目录骨架和归档目录说明。

输入：

1. `docs/V3_IMPLEMENTATION_PLAN.md`
2. `CONTEXT.md`
3. `docs/adr/0003-simplify-hicode-reference-assets-and-direct-skills.md`

输出：

1. `archive/README.md`
2. `references/README.md`
3. `references/rules/README.md`
4. `references/templates/README.md`
5. `references/hooks/README.md` 的当前边界修正

依赖：V3-P1-WP1 已完成。

验收标准：

1. `references/README.md` 只说明 `rules/`、`templates/`、`hooks/` 三类当前目录。
2. `archive/README.md` 明确归档资产非运行、非安装、非默认检索。
3. 不新增 `prompts/`、`skills/`、`gates/`、`schemas/`、`examples/`、`init/` 或 `target-project/` 作为当前一级目录。

### V3-P2-WP2 历史资产归档迁移

目标：将不再作为当前目录的旧资产迁入 `archive/`，并保留可追溯路径说明。

输入：

1. V3-P2-WP1 目录骨架
2. 旧 `references/` 目录清单

输出：

1. `archive/references/` 下的历史资产归档

依赖：V3-P2-WP1 已完成。

验收标准：

1. 旧 `references/docs/`、`references/prompts/`、`references/skills/`、`references/gates/`、`references/schemas/`、`references/examples/`、`references/init/` 和 `references/target-project/` 不再作为当前一级目录存在。
2. 归档资产保留历史追溯价值，但当前入口、Skill、Agent、Rule、Template 和 Hook 不应新增对 `archive/` 的运行依赖。
3. 不在本工作包重写 6 个 Skill。

## 8. V3-P3 规则与模板重组

### V3-P3-WP1 共享规则与结构化输出规则

目标：提炼全场景共用的安全红线、风险分级、建议结论、权限边界和 Markdown 结构化输出规则。

输出：

1. `references/rules/shared/`
2. 必要的共享输出规则文档

验收标准：

1. 不保留当前 JSON Schema。
2. 共享规则短小，不成为长篇指南集合。
3. 覆盖高严谨业务系统风险基线，并保留金融、保险及类金融重点场景。

### V3-P3-WP2 场景规则与模板

目标：按场景建立 `init`、`scope`、`tdd`、`review`、`release` 规则和输出模板。

输出：

1. `references/rules/init/`
2. `references/rules/scope/`
3. `references/rules/tdd/`
4. `references/rules/review/`
5. `references/rules/release/`
6. `references/`
7. `references/templates/scope/`
8. `references/templates/tdd/`
9. `references/templates/review/`
10. `references/templates/release/`

验收标准：

1. Prompt、Gate、Guide 和项目规则文档中仍有效的内容已拆解进入规则或模板。
2. 模板只保存可填写骨架，不承载执行规则全文。
3. 目标项目入口补充片段使用平台无关模板，供 `hicode:init` 补充到目标项目 `AGENTS.md` 或 `CLAUDE.md`。

### 当前收敛形态说明

2026-09-25 接续：旧工作包中的 Init 专用规则种子约定已由用户确认的共享运行基线取代。本节描述当前边界；后文保留的旧工作包不作为旧路径的执行要求。依据见 `AGENTS.md` 与 `docs/HARNESS_IMPROVEMENT_PLAN.md` 对应记录。

V3 后续维护已将上述 P3 中间目录进一步收敛：

1. 通用工程规则唯一维护于 `skills/hi/coding-rules.md`，相关 Skill 按任务直接读取，无需先初始化；不再维护 Init 专用种子或 `references/rules/` 规则目录。
2. 当前模板文档平铺在对应 `skills/<skill>/` 根目录；不再维护 `references/templates/` 作为当前模板目录。
3. `skills/init/hicode-entry-section.md` 维护单需求文档生命周期、写入边界和审批边界，并由 `hicode:init` 写入目标项目入口；`scope`、`tdd`、`review` 和 `release` Skill 不再携带 `README.md` 副本。
4. Hook 行为说明已提升到根目录 `hooks/`；根目录 `references/` 已删除，不再作为当前资产目录。
5. `hicode:init` 在规则建设时引用通用基线，维护目标项目特有约束及明确覆盖项；其他场景 Skill 读取适用基线、目标项目入口及规则与必要条件资源。专业 Agent 经关联 Skill 获取基线；Agent 共性安全、权限、输出和停止条件仍在角色与阶段入口维护，工程基线不提供额外权限。
6. 本节保留 P3 原工作包描述作为历史执行计划；当前新资产必须以 `AGENTS.md`、`CONTEXT.md`、`skills/init/hicode-entry-section.md`、`hooks/` 和实际文件结构为准。

## 9. V3-P4 Skill 直接执行化

### V3-P4-WP1 `hi` 与 `init` Skill 重写

目标：重写总入口和初始化入口，移除 `.hicode` 固化、manifest/profile 和默认加载项目模板的旧口径。

输出：

1. `skills/hi/SKILL.md`
2. `skills/init/SKILL.md`

验收标准：

1. `hi` 只做诊断、路由和安全边界说明，不默认读取全部规则。
2. `init` 只在用户确认写入范围后读取项目模板并生成目标项目入口、上下文和项目规则文档。
3. 两个 Skill 不引用归档资产。
4. `init` 先分析项目结构、已有约定、业务与验证证据，再引导架构、代码、业务、测试验证四类规则；输出来源、适用范围、缺口、建议约束及验证方式。
5. 规则补齐沿用已有文件与索引；无既有分类时可按四类组织。代码现状不自动成为正式规则，未知业务语义与重大难逆选择保留为 `待确认`；已有授权不重复确认。
6. `skills/init/coding_rules.md` 保持唯一内置规则种子；同步入口补充片段、术语与使用说明，不新增安装资产类型或目标项目隐藏目录。

### V3-P4-WP2 `scope` 与 `tdd` Skill 重写

目标：重写需求范围和 TDD/辅助编码入口，使其直接包含执行流程、准入、停止条件和输出要求。

输出：

1. `skills/scope/SKILL.md`
2. `skills/tdd/SKILL.md`

验收标准：

1. Skill 不再引用旧 `references/skills` 或旧 Prompt。
2. 能按需读取对应场景规则和模板。
3. 保留高严谨业务系统风险标准、金融及类金融重点场景、测试先行和受限命令边界。

### V3-P4-WP3 `review` 与 `release` Skill 重写

目标：重写 Review 和发布入口，整合代码审查、提交检查、专项审查、核心场景测试、发布检查和回滚风险。

输出：

1. `skills/review/SKILL.md`
2. `skills/release/SKILL.md`

验收标准：

1. Skill 不再引用旧 Gate、Prompt、Schema 或 Example。
2. 输出保持建议性质，不给最终合并或发布审批。
3. 生产操作、生产配置、生产数据和未脱敏客户信息仍为硬性禁止。

## 10. V3-P5 Agent 与 Hook 边界修正

### V3-P5-WP1 Agent 旧路径引用修正

目标：更新 8 个 Agent 的旧路径引用，保持短角色入口。

输出：

1. `agents/*.md`
2. `agents/README.md`
3. `agents/_template.md`

验收标准：

1. Agent 不引用归档 Prompt、Gate、Schema、Guide 或旧 Skill。
2. Agent 只按需引用相关场景规则。
3. Agent 不膨胀为长规则文档。

### V3-P5-WP2 Hook 当前说明收敛

目标：将 Hook 目录收敛为当前有效 Hook 行为说明，不依赖旧 manifest。

输出：

1. `hooks/`

验收标准：

1. Hook 不由安装器自动启用。
2. Hook 不连接生产环境、不自动发布、不自动回滚、不修改生产配置。
3. 编码准入、合并门禁和上下文捕获边界清晰。

## 11. V3-P6 安装边界与一致性验收

### V3-P6-WP1 安装边界检查

目标：确认 Claude Code 与 Codex plugin 只暴露必要可调用入口，不安装本仓库管理文档或归档资产。

输出：

1. `.claude-plugin/plugin.json` 检查或修正
2. `.codex-plugin/plugin.json` 检查或修正
3. `install.sh` 检查或修正
4. 安装边界检查记录

验收标准：

1. `plugin.json` 不把根目录 `docs/`、`archive/` 或历史 `references` 目录声明为默认运行资产。
2. `install.sh` 不复制 `.hicode/`、不初始化目标项目、不扫描代码、不安装本仓库 `docs/`。

### V3-P6-WP2 路径与一致性验收

目标：检查当前资产路径、旧目录引用、归档依赖和安全红线一致性。

输出：

1. 路径检查记录
2. 归档依赖检查记录

验收标准：

1. 当前 `skills/`、`agents/`、`hooks/` 不引用 `archive/` 作为执行依据。
2. 当前资产不引用旧 `references/prompts/`、`references/skills/`、`references/gates/`、`references/schemas/`、`references/examples/`、`references/init/` 或 `references/target-project/`。
3. 高严谨业务系统风险标准、安全红线、人工审批边界和生产禁止事项仍然保留。

## Astra 适配维护

2026-09-05 用户确认按适配建议落地，执行范围见 `docs/ASTRA_ADAPTATION_PLAN.md`。当前维护包含评估器 v2、授权与局部停止、业务不变量、输出/验证分级、可选 Codex TOML 角色导出及隔离行为评测。默认 plugin 安装边界不变；历史术语移至 `docs/history/CONTEXT-pre-astra.md` 按需追溯。此前中间工作包的绝对流程或确认表述与本轮已确认规则冲突时，以当前入口及 Skill 为准。

2026-09-06 基于指定文章进行 Skill 二次审计，发现、范围和验证记录见 `docs/SKILL_REAUDIT_2026-09-06.md`。入口按任务路由，复杂流程以同级 Markdown 条件加载；沿用本轮前已有的项目分析与四类规则建设改进。
