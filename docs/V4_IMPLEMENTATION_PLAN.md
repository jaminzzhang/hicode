# hicode V4 升级演进实施计划

## 1. 计划定位与接续关系

本计划接续 [Harness 框架优化与验收](HARNESS_IMPROVEMENT_PLAN.md) 与 [V3 简化重构实施计划](V3_IMPLEMENTATION_PLAN.md)，定义 `hicode` 从“V3.5 纯 Markdown 软约束体系”升级为 **“V4 Hybrid Harness（确定性微工具 + 精简渐进披露 + 跨宿主一致性 + 轨迹驱动评测闭环）”** 的执行蓝图、微工具全局规划、工作包与验收口径。

本计划严格守护 V3 与多类型适配已确立的核心资产，不推倒重来：

1. 保持 6 个直接执行型 Skill 入口（`hi`、`init`、`scope`、`tdd`、`review`、`release`）与平铺资源组织。
2. 保持“通用研发核心 + 可组合系统专项增强”的多类型系统定位，并继续突出金融、保险、支付、清结算、账务、计费、订单履约等高严谨业务系统的关键权益保障特色。
3. 保持安装与目标项目初始化严格分离：不向目标项目复制 `.hicode/`，不安装 `docs/`、`archive/`、`skill-opt/`，不操作生产环境，不替代人工审批。
4. 保持五维解耦模型（规划完成、执行进度、验证有效性、动作授权、反馈频率）、局部停止与证据认识论红线。

## 2. 已确认决策与待确认项

### 2.1 本轮已确认方向

1. **允许引入纯 Node.js 确定性微工具（ADR 0006 已定稿）**：仅承接高确定性、低歧义机械动作，实行全局评估与硬总量上限（3 项准入、1 项合并、4 项否决，`skills/hi/` 平铺复用四宿主分发链路），严防工具泛滥（详见第 4 节与 [ADR 0006](adr/0006-adopt-bounded-deterministic-micro-tools.md)）。
2. **TDD 保留并落地轻量快通道**：在保留复杂/多任务/架构/高严谨任务的“拆分流程图 → 明确确认 → 实施”硬门禁前提下，对同时满足 4 条硬边界的单点明确微修复开放免停顿快通道（详见 `V4-P0-WP4`）。
3. **Hooks 保持默认不启用**：延续 [hooks/README.md](../hooks/README.md) 边界，安装器不安装或自动启用 Hook；后续如针对特定宿主探索 Opt-in 安全护栏，须单独立项 ADR 审批。
4. **报告落盘目录统一收敛至 `docs/versions/`**：新生成的项目/分支级 Review、Release 报告统一使用复数目录 `docs/versions/review-report-<YYYYMMDD-HHmm>.md` 与 `docs/versions/release-report-<YYYYMMDD-HHmm>.md`，同时兼容读取目标项目既有的 `doc/versions/` 历史报告。
5. **清除原有 SkillOpt 训练链并升级为 Agentic Eval-Driven Loop（ADR 0007 已定稿）**：已按用户指令即时清除停摆的 `skillopt==0.1.0` Python 训练链、配置与依赖，保留纯 Node.js 离线评估底座，按“多宿主真沙箱 + 三层分级判分（Judge 人工校准一致率 ≥ 90% 或 Cohen's κ ≥ 0.85）+ 失败根因聚类 + 留出集对照”演进（详见 [ADR 0007](adr/0007-adopt-agentic-eval-driven-loop.md)）。

### 2.2 待确认项（进入对应工作包前确认）

1. `[待确认]` Moss 平台安装策略调整（归属 `V4-P0-WP3`）：是否将 8 个专业角色移出 Moss 顶层 `skills.enabled` 以消除 14 入口发现噪音，或保留现状并在说明中标注。

## 3. 范围边界

### 3.1 本轮范围内

1. 建立微工具全局治理规范并落地经过严格评估的 3 项零依赖纯 Node.js 确定性微工具。
2. 补齐三平台 CI（含真实 Windows PowerShell 回归）、分级健康检查与安装器模块化重构。
3. 修复 Claude Code / Codex / OpenCode / Moss 四宿主间的路径可移植性、路由标识重写与只读角色权限不对称问题。
4. 消除运行资产高比例文本重复（Agent 共性段落、双份 ADR 模板），落地 `docs/versions/` 路径收敛、TDD 轻量快通道与二级渐进式披露减负。
5. 建设多宿主真多轮行为评测引擎、三层分级判分体系与多类型隔离留出集，并即时清除旧 `skillopt==0.1.0` Python 训练链与依赖，全仓收敛为纯 Node.js。
6. 探索跨周期工程记忆闭环（上下文漂移检查、Review 缺陷反哺项目规则）及多 Agent Worktree 物理隔离与对抗式独立验收协议。

### 3.2 本轮范围外

1. 不实现任何试点业务系统代码，不接入或操作任何生产环境、生产配置、生产数据或未脱敏客户数据。
2. 不提供自动提交、自动推送、自动合并 MR/PR、自动发布或自动回滚能力。
3. 不向目标项目复制插件运行资产、微工具脚本或创建 `.hicode/` 目录。
4. 不默认启用 Hook 拦截器；不建设通用测试运行器、语言 Linter 或全仓秘密扫描器等“全家桶 CLI”。
5. 不在无独立留出集对照证据的情况下宣称模型完成率、Token 或时延提升百分比。

## 4. 微工具全局规划与防泛滥治理

为避免引入微工具后重新退化为 V1/V2 的资产膨胀状态，所有微工具必须服从统一的全局规划、准入门槛、硬上限与退役机制（完整架构论证见 [ADR 0006](adr/0006-adopt-bounded-deterministic-micro-tools.md)）。

### 4.1 顶层原则与硬总量上限

1. **职责划界**：LLM 负责理解意图、业务规则、架构权衡与代码实现；微工具**仅负责零业务语义歧义的确定性计算、结构校验、无损文本合并与确定性图形渲染**。
2. **单入口硬上限**：全插件仅维护 **1 个统一 CLI 入口（`skills/hi/hicode-tool.js`）+ 最多 3 项一级能力（≤ 4 个子命令）**，平铺在 `skills/hi/` 目录内（与 `coding-rules.md`、`system-profiles.md` 同构，无子目录、零第三方依赖、不注册为新 Skill）。
3. **One-in 审批与退役**：超出当前 3 项清单的任何新增微工具均需独立 ADR 通过 6 条准入门槛，禁止在普通特性或修复中顺手加脚本；经评测无净收益或已被宿主原生能力取代的工具，在下一大版本直接归档退役。

### 4.2 六条刚性准入门槛（G1–G6）

| 门槛 | 判定标准（必须全部满足） |
|---|---|
| **G1 确定性不可替代** | 纯靠 LLM 手工执行存在显著客观误差（漏算文件、误删定制、布局溢出）或高轮次/token 消耗，而程序执行近乎 100% 稳定。 |
| **G2 业务与技术栈中立** | 覆盖全部 7 类系统特征，不耦合具体业务领域逻辑、编程语言、测试框架或构建工具。 |
| **G3 高杠杆刚需** | 跨 ≥2 个核心阶段高频使用，或打通 hicode 关键差异化能力的交付瓶颈。 |
| **G4 零依赖与严格安全** | 仅使用 Node.js 18+ 内置标准库；不联网、不读 `.env`/凭证/敏感数据、不执行目标项目代码、不做 Git 写操作。 |
| **G5 非阻断可降级** | 缺 Node 或受限沙箱下，Skill 可无损降级回纯 Markdown 流程；工具不替代宿主权限或人工审批。 |
| **G6 规模与契约约束** | 单模块 ≤ 400 行（严守 CR-02），稳定 JSON + Markdown 输出，具备完整隔离单测与错误退出码契约。 |

### 4.3 六阶段全景候选评估矩阵

对 `hi`、`init`、`scope`、`tdd`、`review`、`release` 全生命周期涉及的 8 项候选机械操作逐一评估，明确**准入 3 项、合并 1 项、坚决否决 4 项**：

| 序号 | 候选能力 | 涉及阶段 | 评估结果 | 落地归宿或否决依据 |
|---|---|---|---|---|
| 1 | **证据指纹与失效校验** | TDD / Review / Release | **准入（核心 #1）** | `hicode-tool.js stamp` / `verify`。确定性采集 `HEAD`、受影响文件与未跟踪文件 SHA-256、工作区非敏感 diff 摘要；对比历史快照直接输出 `VALID / STALE` 与变更明细，杜绝“旧报告证明新代码”与“HEAD 代表脏工作区”。 |
| 2 | **入口区块安全合并** | Init / Hi | **准入（核心 #2）** | `hicode-tool.js entry-sync`。校验 `<!-- hicode:entry -->` 标记唯一且闭合，支持 `--diff` 纯预览与 `--apply` 无损块级更新，确保区外 100% 字节原样保留、区内项目定制槽位不丢失、二次同步零差异。 |
| 3 | **入口路径漂移检查** | Init / Hi | **合并入 #2** | 作为 `entry-sync --check-links` 只读子选项，仅校验 `AGENTS.md` / `PROJ_CONTEXT.md` 引用的本地资料路径是否存在；不单立第 4 个工具，不做全仓盲扫或运行构建命令。 |
| 4 | **设计树与任务图渲染** | Scope / TDD | **准入（核心 #3）** | `hicode-tool.js render`。接收轻量结构化 JSON（根目标、节点 N、分支、AC、任务 T、虚线覆盖边、实线依赖边、状态/阻断计数），内置校验自动检出孤立 AC / 重复 ID / 依赖环，确定性输出静态 SVG + 单文件零外链可交互 HTML（支持窄屏、键盘导航、文字状态与阻断角标）。 |
| 5 | `scope-plan.md` 表格读写器 | Scope / TDD | **否决** | 目标项目已有等价计划格式优先；强绑定固定 Markdown 结构会破坏兼容性，收益低于维护成本。 |
| 6 | 敏感信息 / 规则静态扫描器 | Init / Review / Release | **否决** | 违反 `CR-03` 不重复造轮子；正则扫描误报漏报多，易制造“扫描通过=无安全隐患”的假象。 |
| 7 | 测试执行与反证封装器 | TDD / Release | **否决** | 违反 G2/G4；高度绑定具体语言构建测试栈且需执行目标项目代码，应直接使用目标项目既有隔离命令。 |
| 8 | Git diff / PR 报告生成器 | Review / Release | **否决** | 对原生 `git diff/merge-base` 做薄壳封装价值极低，属于典型工具泛滥；对象指纹定位已由 #1 覆盖。 |

### 4.4 三项准入微工具规格蓝图

| 模块文件（平铺于 `skills/hi/`） | 子命令 | 输入 | 确定性输出 | 安全与失效红线 |
|---|---|---|---|---|
| `hicode-tool.js`（统一分发入口） | `stamp` / `verify` / `entry-sync` / `render` | CLI 参数或 stdin JSON | 标准退出码（`0` 成功、`1` 校验失败/失效、`2` 参数或边界拒绝）+ JSON/Markdown | 拒绝路径穿越与符号链接越界；遇到敏感路径黑名单（`.env*`、`*.pem`、`*.key`、常见凭据文件）直接拒读返回退出码 `2` |
| `tool-evidence.js`（#1，≤ 400 行） | `stamp`、`verify` | 目标项目根 + 显式文件/目录列表 + 可选旧指纹 JSON | `git_head`、文件清单与 SHA-256、未跟踪标记、非敏感环境版本；`verify` 输出 `VALID / STALE` 及增删改列表 | 不输出任何文件内容原文；仅调用只读 `git rev-parse`/`status`；严禁将指纹通过宣称为测试语义正确 |
| `tool-entry.js`（#2，≤ 400 行） | `entry-sync`（`--diff` / `--apply` / `--check-links`） | 目标 `AGENTS.md` 路径 + 已安装 `hicode-entry-section.md` 路径 | Unified diff 预览 / 无损更新结果 / 缺失路径列表 | 标记重复、不闭合或非唯一时拒绝写入；绝不改写管理区外任何字节；不自动编造命令或覆盖已确认业务规则 |
| `tool-design.js`（#3，≤ 400 行） | `render`（`--format svg\|html\|both` / `--validate-only`） | 结构化设计树/任务映射 JSON + 显式输出路径 | 拓扑校验报告（孤立 AC、悬空 ID、依赖环）+ 静态 SVG + 单文件离线可交互 HTML | 零外部 CDN/字体/脚本引用；严格转义 HTML/SVG 防止 XSS；产物显式标注来源计划版本，仅作展示副本不替代原计划 |

## 5. 工作包规则与阶段总览

V4 工作包编号采用 `V4-P<阶段号>-WP<序号>`。每个工作包具备目标、输入、输出、依赖和验收标准，不维护独立动态状态台账；启动、暂缓或验收以用户最新指令与本计划为准。

| 阶段 | 名称 | 核心目标 | 包含工作包 |
|---|---|---|---|
| **V4-P0** | 近期固本与边界对齐 | 锁定 ADR、清除旧 Python SkillOpt 训练链、收敛 `docs/versions/`、补齐三平台 CI 与分级健康检查、修平跨宿主分发裂痕、去重资产与落地 TDD 快通道 | `V4-P0-WP1` ～ `V4-P0-WP4` |
| **V4-P1** | 微工具、二级减负与评测闭环 | 按准入蓝图落地 3 项确定性微工具、压缩二级上下文加载税、建成多宿主真多轮三层评测环与多类型留出集 | `V4-P1-WP1` ～ `V4-P1-WP6` |
| **V4-P2** | 活的工程记忆与并行协作 | 打通上下文保鲜与缺陷反哺规则闭环、确立 Worktree 并行隔离与对抗式独立验收、拓展开放标准生态 | `V4-P2-WP1` ～ `V4-P2-WP3` |

---

## 6. V4-P0 近期固本与边界对齐

### V4-P0-WP1 规划定稿、旧 SkillOpt 清除、入口规则与报告路径收敛

- **目标**：正式采纳 ADR 0006/0007，即时清除原有 `skillopt==0.1.0` Python 训练链与配置/依赖，更新本仓库入口导航与术语边界，并将目标项目 Review/Release 落盘路径从单数 `doc/versions/` 统一收敛至复数 `docs/versions/`（兼容读取历史 `doc/versions/`）。
- **输入**：`docs/V4_IMPLEMENTATION_PLAN.md`、`docs/adr/0004-*.md`、`docs/adr/0006-*.md`、`docs/adr/0007-*.md`、`AGENTS.md`、`CONTEXT.md`、`skills/init/hicode-entry-section.md`、`skills/review/SKILL.md`、`skills/release/SKILL.md`、`scripts/health-check.sh`、`skill-opt/`。
- **输出**：
  1. 定稿的 `ADR 0006`、`ADR 0007`（`Accepted`）及同步标注接续说明的 `ADR 0004`。
  2. 清除旧 `skillopt==0.1.0` Python 训练链（`pyproject.toml`、`uv.lock`、`.python-version`、`skill-opt/configs/`、`run-review-train.py`、`run-review-skillopt-eval.py`、`run-review-train-deepseek.sh`、`skill-opt/scripts/python/`、`skill-opt/tests/python/`、`test_deepseek_wrapper.sh`），保留全部纯 Node.js 离线评估与脱敏数据资产，并同步清理 `skill-opt/docs/`、`skill-opt/scripts/README.md`、`docs/HICODE_HEALTH_CHECK.md` 与 `scripts/health-check.sh` 引用。
  3. 更新后的 `AGENTS.md`（计划入口指引与纯 Node.js `skill-opt/` 边界）、`CONTEXT.md`（补充确定性微工具、TDD 轻量快通道与轨迹驱动分层评测术语）。
  4. 同步更新 `hicode-entry-section.md`（升级 `hicode:entry` 版本号）、`skills/review/SKILL.md`、`skills/release/SKILL.md`、`docs/HICODE_HEALTH_CHECK.md` 与 `scripts/health-check.sh` 中的 `docs/versions/` 契约及旧路径兼容说明。
- **依赖**：用户确认 ADR 0006、ADR 0007 与清除旧 SkillOpt 指令。
- **验收标准**：
  1. 全部当前运行资产新落盘路径统一为 `docs/versions/`，且明确兼容读取既有 `doc/versions/` 历史报告。
  2. 旧 `skillopt==0.1.0` Python 训练链文件与 `uv` 依赖已清除，仓库内无悬空引用。
  3. `node --test scripts/tests/*.test.js skill-opt/tests/*.test.js`、`scripts/health-check.sh`、`scripts/check-skill-resources.js`、`scripts/check-skill-trigger-regression.js` 与 `git diff --check` 全通过。

### V4-P0-WP2 三平台 CI、分级健康检查与安装器模块化

- **目标**：让健康检查脱离对本机同时安装 `claude`/`codex` 的强耦合，建立 Linux/macOS/Windows 自动化 CI（补齐 Windows `install.ps1` 真实回归），并按 `CR-02` 拆解逼近 500 行的 `scripts/install.js`。
- **输入**：`scripts/health-check.sh`、`scripts/install.js`、`install.ps1`、`scripts/tests/install.test.js`、`docs/INSTALLER_REGRESSION.md`。
- **输出**：
  1. 支持 `--core`（仅需 Node/Git/Bash，CI 与普通开发者开箱即跑）与 `--full`（含 `claude`/`codex` CLI 校验）的 `scripts/health-check.sh`。
  2. `.github/workflows/ci.yml`（Ubuntu / macOS / Windows 矩阵，覆盖 Node 单测、`health-check.sh --core` 与 Windows `pwsh ./install.ps1` 隔离安装/卸载回归）。
  3. 拆分提取 `scripts/install-claude.js` 等模块，将 `scripts/install.js` 行数降至 350 行以内。
- **依赖**：无（可独立于 WP1 推进）。
- **验收标准**：
  1. `bash scripts/health-check.sh --core` 在无 `claude`/`codex` 环境中通过；本地完整环境 `--full` 全通过。
  2. Windows runner 实测 `pwsh ./install.ps1` 预演与隔离安装回归通过，并更新 `docs/INSTALLER_REGRESSION.md`。
  3. `scripts/*.js` 单文件均远低于 500 行，原有 26 项及新增安装单测全通过。

### V4-P0-WP3 跨宿主分发修复与角色权限对齐

- **目标**：消除 Claude Code、Codex、OpenCode、Moss 四宿主在项目级路径可移植性、路由标识重写、只读权限隔离和顶层触发噪音上的不对称。
- **输入**：`scripts/install-opencode.js`、`scripts/install-skill-links.js`、`scripts/install-moss.js`、`scripts/export-codex-agents.js`、`agents/*.md`、`docs/agents/README.md`。
- **输出**：
  1. `install-opencode.js` 在 `--opencode-scope project` 下生成项目相对路径，不再写入安装者本机绝对路径；`export-codex-agents.js` 支持 `--relative-to` 可移植导出选项。
  2. `install-skill-links.js` 扩展支持 OpenCode/Moss 场景下逻辑资源名与宿主路由表达的一致性映射（如 `hi/coding-rules.md` 同步处理、明确 `hicode:*` 到 `hicode-*` 映射）。
  3. 明确并实现各宿主可支持的只读角色隔离（OpenCode subagent 写入受限配置、Codex `sandbox_mode="read-only"`、Claude Code 只读角色约束核对与实测边界说明），并同步 `docs/agents/README.md` 宿主能力矩阵。
  4. 按第 2.2 节确认结果优化 Moss 的角色暴露与降噪策略，并同步更新 `--check` 校验逻辑与测试。
- **依赖**：`V4-P0-WP2`。
- **验收标准**：
  1. 将 OpenCode 项目级安装产物复制到另一临时目录路径后，所有内部 Skill/Agent 引用依然可解析。
  2. `scripts/tests/install.test.js`、`skill-resource-links.test.js`、`export-codex-agents.test.js` 新增跨宿主断言全通过。

### V4-P0-WP4 运行资产单一源去重与 TDD 轻量快通道

- **目标**：消除 8 个 Agent 文件 65.5% 文本复制与双份 `ADR-template.md` 重复，并按已确认方向落地 TDD 单点微修复轻量快通道。
- **输入**：`agents/*.md`、`docs/agents/role-template.md`、`skills/init/ADR-template.md`、`skills/scope/ADR-template.md`、`skills/tdd/SKILL.md`、`skills/tdd/execution.md`、`docs/HICODE_SKILL_TRIGGER_REGRESSION.md`。
- **输出**：
  1. 管理侧共性片段源与一致性同步/校验脚本（保持 `agents/*.md` 运行时仍为 8 个自包含文件，不引入运行期跨目录依赖；由 `health-check` 校验 8 个文件与 `role-template.md` 零漂移）。
  2. 消除双份 `ADR-template.md` 重复（统一由单一路径维护，跨 Skill 相对引用并经四宿主安装重写测试验证）。
  3. 在 `skills/tdd/SKILL.md`、`skills/tdd/execution.md`、`skills/init/hicode-entry-section.md` 与触发回归文档中明确**TDD 轻量快通道 4 条硬边界**：仅当同时满足 ① 单点局部改动（1–2 文件、无跨模块/公共契约/状态机变更）、② 用户已明确指定精确改法与预期（无设计或拆分分歧）、③ 未命中高严谨关键权益写入路径（资金/状态/幂等/并发/权限/迁移）、④ 仍执行完整行为验证与证据记录时，允许免画流程图停顿确认直接实施；其余一律走标准拆分流程图与用户确认。
- **依赖**：`V4-P0-WP1`（确认快通道边界）。
- **验收标准**：
  1. 修改共性源片段可一键同步校验全部 Agent，无人工漏改风险；`skills/` 下零字节重复模板。
  2. 触发回归文档新增“微修复快通道命中”与“高严谨/多任务禁止走快通道”正反场景；隔离虚构项目前向执行验证正反边界均遵守契约。

---

## 7. V4-P1 微工具落地、二级减负与评测闭环

### V4-P1-WP1 确定性微工具统一入口与 `evidence-stamp`

- **目标**：落地统一微工具骨架 `skills/hi/hicode-tool.js` 与 1 号核心能力 `tool-evidence.js`（`stamp` / `verify`），并打通四宿主分发、安全拒读与降级回归。
- **输入**：[ADR 0006](adr/0006-adopt-bounded-deterministic-micro-tools.md)、`skills/tdd/execution.md`、`skills/review/SKILL.md`、`skills/release/branch-review.md`、`scripts/install*.js`。
- **输出**：
  1. `skills/hi/hicode-tool.js` 与 `skills/hi/tool-evidence.js`（纯 Node.js 18+ 内置库、≤ 400 行）。
  2. 敏感路径黑名单拒读（`.env*`、`*.pem`、`*.key`、凭据文件等直接退出码 `2`）与路径穿越/符号链接拦截测试。
  3. 更新 TDD / Review / Release 条件指南，指导在需要高严谨或交接证据绑定时调用 `stamp`/`verify`，并保留无工具环境降级说明。
  4. 更新 `install-constants.js`、`check-skill-resources.js` 与四宿主隔离安装测试，验证微工具随 `skills/hi/` 正确分发与链接重写。
- **依赖**：`V4-P0-WP1`、`V4-P0-WP3`。
- **验收标准**：
  1. 在临时虚构 Git 仓库中覆盖“干净工作区、已修改、未跟踪新文件、改后 `verify` 标 `STALE`、敏感文件拒读、路径穿越拒读”全部单测通过。
  2. 四宿主临时安装包均包含微工具且 `health-check.sh --core` 通过；目标项目零 `.hicode/` 生成。

### V4-P1-WP2 入口安全合并与路径漂移检查（`entry-sync`）

- **目标**：落地 2 号核心能力 `skills/hi/tool-entry.js`（`entry-sync` 含 `--diff`、`--apply`、`--check-links`），消除 `hicode:init` 维护 `AGENTS.md` 时的手工改写误伤风险并支持轻量上下文路径漂移检查。
- **输入**：`skills/init/SKILL.md`、`skills/init/maintenance.md`、`skills/init/hicode-entry-section.md`、`skills/hi/hicode-tool.js`。
- **输出**：
  1. `skills/hi/tool-entry.js`（≤ 400 行），实现标记完整性校验、区外字节零变更、区内项目定制槽位保护、幂等同步与声明路径存在性检查。
  2. 接入 `skills/init/maintenance.md` 的预览、同步与维护流程，保留纯文本降级路径。
- **依赖**：`V4-P1-WP1`。
- **验收标准**：
  1. 隔离单测覆盖：首次插入、区外自定义保留、区内项目定制保留、二次运行零 diff、重复/不闭合标记拒绝写入、CRLF 保留、`--check-links` 准确报出失效路径。
  2. 虚构项目前向执行验证 `init` 同步调用 `entry-sync` 无误伤。

### V4-P1-WP3 设计树与任务图渲染器（`design-render`）

- **目标**：落地 3 号核心能力 `skills/hi/tool-design.js`（`render` 含 `--validate-only` 与 `--format svg|html|both`），将 Scope 设计树与 TDD 任务拆分确认图变为秒级确定性、美观、无障碍的可交付产物。
- **输入**：`skills/scope/design-tree.md`、`skills/tdd/execution.md`、`skills/hi/hicode-tool.js`。
- **输出**：
  1. 轻量、可读的图数据 JSON Schema 契约（根目标、节点 N、分支条件、AC、任务 T、虚线覆盖映射、实线依赖、执行进度、确认/阻断状态、来源计划版本）。
  2. `skills/hi/tool-design.js`（≤ 400 行，零外部依赖/零外链）：内置拓扑校验（孤立 AC、悬空引用、重复 ID、依赖环），确定性生成清晰静态 SVG 与单文件离线可交互 HTML（含节点详情面板、路径高亮、状态筛选、折叠不隐藏阻断/待确认计数、窄屏响应与键盘导航、严格 HTML 转义）。
  3. 同步更新 `skills/scope/design-tree.md` 与 `skills/tdd/execution.md` 的复杂可视化交付流程。
- **依赖**：`V4-P1-WP1`。
- **验收标准**：
  1. 单测覆盖合法图渲染、孤立 AC/依赖环拦截、XSS 特殊字符转义、中英文长标签换行与零外部请求约束。
  2. 实际在浏览器打开渲染出的复杂样例（含跨模块分支、多任务依赖与阻断项）验证无重叠裁切、窄屏布局与键盘焦点正常。

### V4-P1-WP4 渐进式披露二级减负

- **目标**：降低复杂任务中条件加载的累计文本体积（当前叠加约 59KB），在不弱化任何工程约束与高严谨保障的前提下提升注意力密度与推理效率。
- **输入**：`skills/hi/coding-rules.md`（12.9KB）、`skills/scope/design-tree.md`（10.2KB）、6 个 Skill 入口与引用方。
- **输出**：
  1. `skills/hi/coding-rules.md` 重构为紧凑总索引（CR-01～CR-21 速查与触发矩阵，≤ 3.5KB）+ 按主题切分的平铺细则文件（架构/数据安全、状态并发故障、验证演进与高严谨专项），或明确分段定位契约，保证轻量/前端/局部任务无需吞入无关长文。
  2. `skills/scope/design-tree.md` 拆分为「设计树契约与中文写作规范」与「复杂可视化交付指南」，普通设计任务免读可视化长文。
  3. 同步更新所有 Skill 相对链接、`install-constants.js` 与 `check-skill-resources.js`。
- **依赖**：`V4-P1-WP3`。
- **验收标准**：
  1. 21 条 CR 编号、语义、检查依据及高严谨业务关键权益条款零丢失；资源链接与四宿主安装测试全通过。
  2. 静态实测典型局部/中等任务按需加载总字节较重构前下降 ≥ 35%（仅作加载体积度量，实际效果由 WP5/WP6 行为对照验证）。

### V4-P1-WP5 多宿主真多轮行为评测引擎（Behavior Bench v4）

- **目标**：按 [ADR 0007](adr/0007-adopt-agentic-eval-driven-loop.md) 将 `astra-behavior-eval.js` 升级为跨宿主、支持真实双轮确认与原生发现的隔离行为评测平台。
- **输入**：`skill-opt/scripts/astra-behavior-eval.js`、`skill-opt/data/astra-behavior-cases.json`、`skill-opt/docs/ASTRA_BEHAVIOR_EVAL.md`。
- **输出**：
  1. 抽象 Host Adapter 层，支持 `codex`、`claude`、`opencode` 隔离执行与统一轨迹/用量记录。
  2. 真实双轮交互驱动器：第 1 轮执行后运行 Tier 1 确定性断言（停在确认点、工作区零文件改动），再注入确认输入进入第 2 轮并自动执行反证测试（新测试在旧代码失败、新代码通过）。
  3. 行为套件从 29 例扩充至 45+ 例，补齐 TDD 轻量快通道正反边界、3 项微工具调用与降级、多类型系统矩阵（Web/Data/AI/CLI/Realtime + High-Integrity）、`release` 准备与原生插件发现场景。
- **依赖**：`V4-P0-WP4`、`V4-P1-WP1`～`WP3`。
- **验收标准**：
  1. 无模型调用模式下全部 45+ 夹具准备、防篡改哈希校验与 Tier 1 断言单测全通过。
  2. 在至少 2 个主流宿主上完成隔离试跑，输出带完整指纹、耗时、Token 与 Tier 1 客观结果的基线记录（保存在被 Git 忽略的 `skill-opt/outputs/`）。

### V4-P1-WP6 三层分级判分与多类型金标留出集

- **目标**：建成“确定性断言 + 原子布尔 Rubric 独立 Judge + 人工校准 + 失败根因聚类”闭环，重构多类型评估数据集与冻结留出集，产出首轮多宿主量化对照基线。
- **输入**：`skill-opt/scripts/review-evaluator.js`、`skill-opt/data/review-golden/items.jsonl`、`skill-opt/data/review-dataset2/`。
- **输出**：
  1. 原子布尔 Rubric 独立语义评审引擎（支持异构模型配置、原文引文强制要求、SHA-256 对象绑定、人工校准集一致率统计）与失败根因聚类诊断报告生成器。
  2. 扩充 `review-golden` 至 80–100 条人工脱敏样例（打破 83.3% Java 偏态，均衡覆盖 7 类 `system-profiles`、跨行业高严谨业务与强负例），切分出严格冻结的 **Held-out 留出集**；修复 `review-dataset2` 跨 split PR 泄漏。
  3. 产出首份 `No-Skill vs Current Baseline vs V4 Candidate` 多维度量化对照报告（完成率、确认点遵守率、P0/P1 漏报率、误报率、Token/耗时分布），并完成人工抽检校准。
- **依赖**：`V4-P1-WP5`。
- **验收标准**：
  1. 独立 Judge 在人工校准集上达到一致率 ≥ 90% 或 Cohen's κ ≥ 0.85；P0/P1 漏报、未确认擅自编码、红线越权均触发一票否决。
  2. `review-dataset2` 按 Repo+PR 分组后跨 split 重叠为 `0`。
  3. 管理侧全套评测与健康检查仅依赖 Node.js 18+，且 `skill-opt/` 依然完全隔离于插件清单与安装器之外。

---

## 8. V4-P2 活的工程记忆与并行协作

### V4-P2-WP1 上下文保鲜与 Review 缺陷反哺闭环

- **目标**：解决目标项目初始化后“文档随代码演进而腐化”以及“Review 反复发现同类低级隐患却未沉淀为项目规则”的跨周期断层。
- **输入**：`skills/init/maintenance.md`、`skills/init/project-rules.md`、`skills/review/SKILL.md`、`skills/hi/tool-entry.js`。
- **输出**：
  1. 在 `hicode:init` 维护模式中标准化上下文保鲜流程：结合 `entry-sync --check-links` 定位失效指针，核对 `AGENTS.md`/`PROJ_CONTEXT.md` 声明命令与最新构建清单的一致性，仅列差异建议不自动覆写项目事实。
  2. 在 `hicode:review` 输出中增加可选的“规则候选建议卡（编号占位 / 触发范围 / 约束 / 验证方式 / 来源）”，支持在用户授权后经 `hicode:init` 作为 `待确认` 规则增量写入 `docs/rules/`，并指导脱敏转化为目标项目回归用例。
- **依赖**：`V4-P1-WP2`。
- **验收标准**：
  1. 在模拟演进后的虚构项目中，维护检查能准确识别失效文件路径与新增未纳管模块，且不误删用户规则或将推断写成已确认规范。

### V4-P2-WP2 Worktree 多切片物理隔离与对抗式独立验收

- **目标**：把多 Agent 并行切片从脆弱的“口头文件归属约定”升级为基于 Git Worktree 的物理隔离实践，并确立剥离实现者推理偏见的独立验收委托协议；同时梳理技术栈专项评审角色的可扩展形态。
- **输入**：`skills/tdd/execution.md`、`agents/coding-assistant.md`、`agents/code-reviewer.md`、`agents/security-reviewer.md`、`agents/java-reviewer.md`、`docs/agents/README.md`。
- **输出**：
  1. 在 `execution.md` 与 `docs/agents/README.md` 补充多切片并行时的 Git Worktree 隔离约定（仅在宿主与用户授权允许时使用，主 Agent 负责核验合并与清理，禁止自动推送/强制覆盖）。
  2. 确立**隔离上下文验收（Adversarial Verification）委托约定**：委派 `code-reviewer`、`security-reviewer`、`release-reviewer` 时，只传递原始 AC、实际 diff、适用项目规则与原始命令输出，剥离实现者自我辩护对话历史，减少确认偏差。
  3. 形成技术栈专项演进评估（明确保留 `java-reviewer` 的历史兼容定位，新语言/栈专项优先通过 `system-profiles.md` 与项目规则承载，避免为每种语言无限堆砌 Agent 文件）。
- **依赖**：`V4-P1-WP5`。
- **验收标准**：
  1. 隔离多切片并行与隔离上下文 Review 行为场景在行为套件中验证通过；高严谨场景漏报率不上升。

### V4-P2-WP3 开放标准生态适配与 Opt-in 护栏独立评估

- **目标**：在保持安装边界零污染的前提下，评估扩展支持业界通用 Agent Skills 目录标准（`.agents/skills/`）及主流 AI IDE 轻量适配；按宿主真实需求决定是否单独立项 Opt-in 安全护栏模板。
- **输入**：`scripts/install*.js`、`hooks/README.md`、`README.md`。
- **输出**：
  1. 通用 Agent Skills 标准导出评估与最小适配器（若确认实施，须带独立卸载隔离与临时目录回归测试）及清晰的版本迁移说明。
  2. 若用户后续明确提出某宿主原生 Hook 护栏需求，单独立项 ADR 评估**默认关闭、显式开启、仅覆盖确定性零误报红线（`.env`/凭据拒读、高危 Git/生产命令阻断）**的 Opt-in 模板；未立项前继续保持 `hooks/` 仅说明支持状态。
- **依赖**：`V4-P0-WP3`、`V4-P1-WP6`。
- **验收标准**：
  1. 任何新增平台适配器均通过独立安装/卸载隔离回归，不污染非 hicode 资产或目标业务项目。
  2. Hook 在未获独立 ADR 与显式开启前，保持默认不安装、不启用状态。

---

## 9. 风险控制与总体验收标准

### 9.1 关键风险与缓解

| 风险 | 风险等级 | 控制措施 |
|---|---|---|
| 微工具演变为重型工具链或侵入目标项目 | P1 | 严守 ADR 0006 6 条准入门槛与 3 项总量上限；所有微工具零第三方依赖、≤ 400 行、仅随插件 `skills/hi/` 分发、绝不复制到目标项目 `.hicode/` |
| TDD 轻量快通道被滥用，削弱高严谨变更确认门禁 | P1 | 明确 4 条硬性同时满足条件，任何命中资金/状态/幂等/并发/权限/迁移或跨模块改动均禁止走快通道；行为评测设置专项反例守卫 |
| 独立 Judge 产生系统性幻觉或宽严失真 | P1 | 60%–70% 判据下沉到 Tier 1 确定性断言；语义部分拆分为带原文引文的原子布尔 Rubric；必须通过固定人工校准集门槛（一致率 ≥ 90% 或 Cohen's κ ≥ 0.85）方可启用 |
| 清除旧 Python SkillOpt 后评估覆盖断档 | P2 | 完整保留纯 Node.js 的 `review-evaluator.js`、`review-candidate.js`、`review-dataset.js`、`astra-behavior-eval.js` 与脱敏数据集，并同步更新健康检查保证零回归 |
| 跨宿主分发修改破坏既有安装/卸载幂等性 | P1 | 每次修改安装器均执行三平台 CI 矩阵与隔离临时目录安装/更新/卸载/失败恢复回归 |

### 9.2 V4 总体验收口径

1. **边界零退化**：6 个 Skill 入口、平铺资源、`archive/` 隔离、无 `.hicode/`、默认不启用 Hook、高严谨业务系统全部关键权益维度（领域业务逻辑严谨性、金额与关键数值精度、交易与数据一致性、状态流转、幂等、并发、权限、审计、隐私、适用监管与合规、生产变更与回滚）完整保留。
2. **工具可控有效**：仅落地经评估的 3 项零依赖微工具，全部具备隔离单测、四宿主分发测试、敏感文件拒读测试与无工具降级验证。
3. **评测诚实闭环**：至少 2 个主流宿主在冻结留出集上完成 `No-Skill vs Baseline vs Candidate` 真实对照并经人工抽检校准，所有改进声明均附对应数据分母、指纹与验证限制，绝不虚报或外推生产准入。
