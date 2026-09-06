# hicode Coding Agent Plugin

## 1. 定位

本仓库根目录是 hicode 的设计中心，也是面向 Claude Code 与 Codex 的 plugin root，并提供 OpenCode agents/skills 和 **Moss learned-skills** 安装入口。

hicode 默认面向金融、保险、支付、清结算、账务、计费、订单履约等金融或类金融高严谨业务系统，也适用于其他对业务规则严谨性、逻辑边界、交易或数据一致性、可审计性有同等级要求的系统。

Claude Code 通过 plugin marketplace 安装；OpenCode 通过 `install.sh --opencode` 把 hicode 的 agents 和 skills 转换复制到 OpenCode 用户级或项目级目录；Codex 通过 `install.sh --codex` 把 hicode 作为 `.codex-plugin` plugin bundle 写入本地 marketplace 并执行 `codex plugin add`；**Moss** 通过 `node scripts/install.js --moss` 安装到 Moss 的 learned-skills 目录。

本 plugin 安装动作不执行目标项目初始化，不扫描代码，不生成 `CLAUDE.md`、`AGENTS.md` 或项目本地运行目录。

目标项目初始化由 `hicode:init` 按用户请求中的写入范围执行，只创建或补充目标项目入口、上下文和项目规则文档；同一任务已有授权持续有效。

---

## 2. 目录结构

```text
/
├── README.md
├── install.sh
├── install.ps1
├── scripts/
│   ├── install.js
│   ├── install-codex.js
│   └── install-opencode.js
├── .claude-plugin/
│   ├── marketplace.json
│   └── plugin.json
├── .codex-plugin/
│   └── plugin.json
├── agents/
├── skills/
│   ├── hi/
│   ├── init/
│   ├── scope/
│   ├── tdd/
│   ├── review/
│   └── release/
└── hooks/
```

---

## 3. 安装范围

安装器采用跨平台双入口：

1. Linux、macOS、WSL、Git Bash、MSYS 和 Cygwin 使用 `./install.sh`。
2. Windows PowerShell 使用 `pwsh ./install.ps1`。
3. 两个入口都委托 `node scripts/install.js` 执行相同安装逻辑；也可以直接运行 `node scripts/install.js`。

前置条件：本机需可执行 Node.js 18 或更高版本。Claude Code 和 Codex 安装分别需要 PATH 中存在 `claude`、`codex`；OpenCode 安装只写入本地运行资产；Moss 安装需要先初始化对应 Agent。`--dry-run` 不调用目标平台 CLI，也不要求 Moss 已初始化。

推荐先预演，再使用同一组平台和目录参数安装：

```bash
./install.sh --codex --dry-run
./install.sh --codex --yes
```

不带参数时，交互终端会显示平台选择菜单。`--yes` 不带平台参数时默认选择 Claude Code。CI、管道和其他非交互环境应显式指定平台，并使用 `--yes` 或 `--dry-run`；安装器不会等待无法回答的确认提示。

### 支持的安装目标

| 目标 | 参数 | 说明 |
|------|------|------|
| Claude Code | `--claude-code`（默认） | 注册为 hicode Claude Code plugin |
| OpenCode | `--opencode` | 安装 hicode-* Skill 和 Agent 到 OpenCode |
| Codex CLI | `--codex` | 安装为 Codex .codex-plugin bundle |
| Moss | `--moss` | 安装到 Moss learned-skills + 启用 config.yaml |
| 全平台 | `--all` | 以上四个目标同时安装 |

`install.sh` / `install.ps1` 各平台默认使用用户级范围；选择 Claude Code 后执行：

1. 注册本地 hicode marketplace。
2. 安装 `hicode` Claude Code plugin。
3. 提供 8 个专业 Agent、`hi` 总入口、`init` 初始化入口和 `scope`、`tdd`、`review`、`release` 四个能力 Skill；场景路由表达保留为 `hicode:init`、`hicode:scope`、`hicode:tdd`、`hicode:review` 和 `hicode:release`。

OpenCode 安装使用显式参数：

1. `./install.sh --opencode --yes`：安装到当前用户 OpenCode 配置目录。
2. `./install.sh --opencode --opencode-scope project --opencode-project-dir /path/to/project --yes`：安装到目标项目 `.opencode/` 目录。
3. Windows PowerShell 下使用等价参数：`pwsh ./install.ps1 -OpenCode -Yes`。

Codex 安装使用显式参数：

1. `./install.sh --codex --yes`：复制 `.codex-plugin/` 和 `skills/` plugin bundle 到 `~/plugins/hicode`，更新 `~/.agents/plugins/marketplace.json`，并执行 `codex plugin add hicode@<marketplace>`。
2. `./install.sh --codex --codex-scope project --codex-project-dir /path/to/project --yes`：复制 `.codex-plugin/` 和 `skills/` plugin bundle 到目标项目 `plugins/hicode`，更新目标项目 `.agents/plugins/marketplace.json`，并在目标项目目录执行 `codex plugin add hicode@<marketplace>`。
3. `./install.sh --all --yes`：同时安装 Claude Code plugin、OpenCode 本地运行资产、Codex plugin 和 Moss。
4. Windows PowerShell 下使用等价参数：`pwsh ./install.ps1 -Codex -Yes`、`pwsh ./install.ps1 -All -Yes`。

Moss 安装使用显式参数：

1. `./install.sh --moss --yes`：将 6 个 Skill + 8 个 Agent 安装到 `~/.moss/agents/zhangdalong/learned-skills/`，并追加到 `config.yaml` 的 `skills.enabled` 列表。
2. `./install.sh --moss --moss-agent-id <id> --yes`：指定 Agent ID（默认 zhangdalong）。
3. 关闭并重新打开 Moss 桌面端后，运行 `./install.sh --check --moss-agent-id <id>`：只有预期的 14 项各出现一次且全部启用才通过。`--check` 仅用于 Moss，不可与卸载、预演或其他平台参数组合。

卸载使用 `--uninstall` 搭配同一组平台和 scope 参数：

1. `./install.sh --uninstall --claude-code --yes`：调用 `claude plugin uninstall hicode@hicode`。
2. `./install.sh --uninstall --opencode --yes`：只删除 OpenCode 目录下安装器生成的 `hicode-*` Skill 和 Agent。
3. `./install.sh --uninstall --codex --yes`：调用 `codex plugin remove hicode@<marketplace>`，并删除本地 marketplace 条目和 `plugins/hicode` bundle。
4. `./install.sh --uninstall --moss --yes`：删除 Moss learned-skills 目录下的 hicode-* 目录，并从 config.yaml 移除对应条目。
5. `./install.sh --uninstall --all --yes`：同时卸载所有平台资产。

Claude Code 或 Codex CLI 返回 plugin 已不存在时，卸载视为幂等成功并继续清理其他 hicode-owned 资产；其他命令错误仍会失败。

安装器只写入所选平台的安装目录和配置。项目级安装会写入指定项目的 `.opencode/` 或 Codex marketplace 与 plugin bundle，不生成业务代码或项目初始化文档，不操作生产环境。

目标项目初始化应在业务仓库中显式调用 `hicode:init`。默认只创建或补充 `CLAUDE.md` / `AGENTS.md`、项目上下文和 RULES 文档；不复制 plugin 内置能力到目标项目运行目录。

---

## 4. 使用示例

```bash
# 安装到各平台
./install.sh --claude-code --dry-run
./install.sh --opencode --dry-run
./install.sh --codex --dry-run
./install.sh --moss --dry-run
./install.sh --all --dry-run
./install.sh --uninstall --all --dry-run
./install.sh --yes
node scripts/install.js --all --dry-run --yes
bash scripts/health-check.sh

# Moss 安装与验证
node scripts/install.js --moss --yes   # 安装
# 重启 Moss server 后...
node scripts/install.js --check        # 验证
```

Windows PowerShell：

```powershell
pwsh ./install.ps1 -ClaudeCode -DryRun
pwsh ./install.ps1 -OpenCode -DryRun
pwsh ./install.ps1 -Codex -DryRun
pwsh ./install.ps1 -Moss -MossAgentId fixture -DryRun
# 实际安装后重启 Moss，再验证同一个 Agent
# pwsh ./install.ps1 -Check -MossAgentId fixture
pwsh ./install.ps1 -All -DryRun
pwsh ./install.ps1 -Uninstall -All -DryRun
pwsh ./install.ps1 -Yes
```

交互终端不传平台参数时显示选择菜单；`--yes` 不传平台参数时默认选择 Claude Code。

`scripts/health-check.sh` 用于重复验证当前运行资产边界、安装边界、旧路径依赖、安全红线和 Agent 共性规则收敛情况；它不扫描目标项目，不读取敏感配置或生产数据。

Codex 的八个原生子 Agent 可另行导出；默认安装仍只安装 Skills。使用明确的输出目录和已安装的 Skills 目录，不覆盖已修改文件，不修改用户配置：

```bash
node scripts/export-codex-agents.js --output-dir /absolute/project/.codex/agents --skills-dir /absolute/project/plugins/hicode/skills --dry-run
```

核对路径后去掉 `--dry-run` 生成 TOML。七个评审/规划角色声明只读，`coding-assistant` 继承父任务权限；全部继承模型。详情见 [Agent 说明](agents/README.md)。

本仓库维护直接遵循 `AGENTS.md`，不在自身执行面向目标业务项目的 hicode Skill 流程。Astra 的实现边界见 [适配计划](docs/ASTRA_ADAPTATION_PLAN.md)，隔离评测命令和证据限制见 [行为评测说明](skill-opt/docs/ASTRA_BEHAVIOR_EVAL.md)。

---

## 5. 更新、卸载与故障处理

### 更新与安装后验证

更新本地 hicode 源文件后，重新执行原安装命令。OpenCode、Codex 和 Moss 会更新对应的 hicode 运行资产；这些安装目录中的手工修改可能被覆盖。Claude Code 的注册与安装由平台 CLI 执行，其缓存与刷新行为由宿主决定。

1. 使用 `--dry-run` 核对平台、scope 和目标路径。所有相对目录参数均相对于调用命令时的当前目录解析。
2. 使用相同参数和 `--yes` 执行安装。项目级目录必须已存在。
3. 在宿主中重新加载或重启后检查入口。Moss 额外运行 `--check --moss-agent-id <id>`。
4. 卸载时保留原平台、scope 和目录参数，并追加 `--uninstall`。安装器按固定名称清理 hicode 资产，保留其他插件和文件。

### Codex 自定义目录

用户级安装可通过 `CODEX_MARKETPLACE_PATH` 和 `CODEX_PLUGIN_ROOT` 指定目录。marketplace 必须位于 `<root>/.agents/plugins/marketplace.json`，plugin bundle 必须在同一个 `<root>` 内；安装器根据实际 bundle 位置生成 `source.path`。默认路径仍为 `~/.agents/plugins/marketplace.json` 和 `~/plugins/hicode`。

这一相对路径规则遵循 [Codex marketplace 文档](https://developers.openai.com/plugins/build/plugins#marketplace-metadata)。不识别为 hicode 的已有 bundle、符号链接 bundle 或源仓库本身不会被替换。

### Moss 配置格式

安装到 `~/.moss/agents/<id>/learned-skills/`，并编辑同一 Agent 的 `config.yaml`。Agent ID 以字母或数字开头，其余字符限字母、数字、下划线和连字符。

安装器仅编辑 `skills.enabled`，保留其他配置和换行格式。支持缺省段落、`enabled: []` 或以下缩进字符串列表：

```yaml
skills:
  enabled:
    - existing-skill
```

非空行内列表、重复键、别名或其他无法安全识别的写法会在写入前失败。先将 `skills.enabled` 整理为上述格式，再重新运行。安装时会修正 14 个入口的 `name`，并将 Agent 的 Skill 引用改为安装后的相对路径。关闭并重新打开 Moss 桌面端后执行检查。

### 失败处理

| 现象 | 处理 |
|---|---|
| 缺少 Node.js 或平台 CLI | 安装依赖并确保 PATH 可解析，再运行同一命令 |
| 非交互输入错误 | 指定平台及 `--yes`；只查看计划时使用 `--dry-run` |
| marketplace JSON 损坏或目标目录冲突 | 先修复对应文件或调整目标目录，再预演；安装器不会因此删除原 bundle |
| Moss 未初始化或 YAML 格式不支持 | 初始化所选 Agent，或按上述格式整理 `skills.enabled` |
| Moss 检查失败 | 确认 Agent ID、重启状态及预期 14 项；空结果、缺项、重复项、未启用、HTTP 错误和无响应均不会判为成功 |
| 平台 CLI 执行失败 | 查看失败命令，修复平台问题后对该平台重试；已完成的平台和本地 bundle 可能已更新 |

多平台执行前统一检查已选平台的本地前置条件，但不提供跨平台事务回滚。Codex bundle 先复制到临时目录，再替换旧版本；marketplace 写入失败时尝试恢复旧 bundle。若恢复也失败，错误信息会给出保留的备份路径。平台 CLI 调用失败不撤销已经完成的本地更新。

安装器隔离回归：`node --test scripts/tests/install.test.js`。全部脚本单元测试：`node --test scripts/tests/*.test.js`。测试使用临时 HOME 和虚构配置，不安装到真实账户。`HICODE_CODEX_SKIP_ADD` / `HICODE_CODEX_SKIP_REMOVE` 是隔离测试开关，跳过 CLI 的结果不能证明宿主已加载插件。

验证范围和结果见 [安装流程回归记录](docs/INSTALLER_REGRESSION.md)。

---

## 6. hicode Skill 速通指南

> 用盖房子的故事，搞懂 6 个 hicode skill 分别干什么、什么时候用、按什么顺序用。

### 6.1 一句话定位

| Skill | 盖房子比喻 | 一句话说明 |
|---|---|---|
| **hi** | 前台接待 | 不知道从哪开始？先找"hi"，它帮你指路 |
| **init** | 打地基、通水电 | 新项目第一次用 hicode，先把基础设施搭好 |
| **scope** | 画图纸、定方案 | 需求还没想清楚？先理清范围、拆成小任务 |
| **tdd** | 一砖一瓦盖房子 | 需求清楚了，开始写代码（先写测试，再实现） |
| **review** | 监理质检 | 代码写完了，检查有没有问题 |
| **release** | 搬家验收 | 要上线了，检查能不能发、出问题了怎么回滚 |

### 6.2 按任务选择入口

六个 Skill 可以协作，但不是每次任务都要走完的流水线。直接从当前请求对应的入口开始；初始化只在用户要求建立或补齐项目资产时执行。

| 当前请求 | 入口与交付 |
|---|---|
| 不清楚能力或项目状态 | `hi`：说明状态和下一步，不擅自初始化 |
| 建立或补齐项目入口、规则、上下文 | `init`：只处理本次指定对象 |
| 梳理需求、方案与验收 | `scope`：简单任务给短方案，复杂任务展开必要设计 |
| 按明确需求实现、修复或重构 | `tdd`：完成全部约定行为和适用验证 |
| 审查代码风险 | `review`：给有证据的发现与限制 |
| 评估发布风险与回滚准备 | `release`：给建议和证据缺口，不构成发布许可 |

没有 hicode 初始化或阶段报告，不自动阻止依据充分的局部实现或审查。真正未明确的业务语义、权限或关键风险只限制依赖它的工作；风险根据实际失败路径和证据定级，不根据缺少某个阶段名称自动升降。

用户已经要求设计并实现时，阶段切换沿用已有授权，继续完成实现、适用检查及本次改动导致的问题修复。只要求方案或审查时，交付相应结果即结束。

入口正文按任务加载同目录材料：`init/project-rules.md` 用于项目规则建设，`scope/design-tree.md` 用于复杂方案，`tdd/behavior-testing.md` 用于行为测试，`release/branch-review.md` 用于完整分支评估。报告模板只在相应交付需要时读取。普通代码审查遵循宿主输出格式，固定 Markdown 评测格式由管理侧评测请求指定。

本次调整的依据、检查结果和证据限制见 [Skill 二次审计](docs/SKILL_REAUDIT_2026-09-06.md)。

### 6.3 每个 Skill 详解

#### 6.3.1 `hi` —— 前台接待/导航员

**什么时候找它？**
- 第一次打开项目，不知道 hicode 能不能用
- 只输入了"hi"，想看看 hicode 能干什么
- 不确定该用哪个 skill

**它会做什么？**
- 检查项目有没有初始化（有没有 `AGENTS.md`、`docs/` 等文件）
- 告诉你当前项目状态：未初始化 / 部分初始化 / 已初始化
- 帮你指路：你现在的情况，应该走 `init`、`scope`、`tdd`、`review` 还是 `release`？

> 你说："hi" → 它说："你的项目还没初始化，建议先跑 init。"

---

#### 6.3.2 `init` —— 装修队（打地基、通水电）

**什么时候找它？**
- 一个新项目，第一次要用 hicode
- 缺少 Coding Agent 的入口文件（`AGENTS.md` / `CLAUDE.md`）
- 缺少项目上下文文档、规则文档

**它会做什么？**

- 分析项目结构、已有约定、业务流程和测试验证入口，记录证据与缺口
- 引导补齐架构规则、代码规则、业务规则和测试验证规则；先给具体建议，只追问会改变规则的关键问题
- 创建或补充入口文件（`AGENTS.md` / `CLAUDE.md`）
- 建立项目规则与索引（`docs/rules/`），以及项目上下文（`docs/DOMAIN_KNOWLEDGE.md`、`docs/PROJ_CONTEXT.md`）；已有文档沿用原有组织方式
- 让项目具备被 hicode 理解和操作的基础
- 默认使用轻量项目分析；仅在必要证据缺口无法解决时建议 graphify，并在获得用户对操作与范围的明确同意后调用
- **不会**碰生产环境、不会读密钥、不会改你的业务代码

> 你说："在这个仓库初始化 hicode" → 它先分析项目，梳理四类规则，再补齐有依据的规则与上下文；未知业务规则标注 `待确认`。仅要求规则引导时，在对话给出建议；要求补齐规则时，只更新授权范围内的文档。

---

#### 6.3.3 `scope` —— 设计师（画图纸、定方案）

**什么时候找它？**
- 需求来了，但描述模糊（比如"做个用户系统"）
- 需求太大，不知道怎么拆成小任务
- 不确定验收标准是什么
- 准备编码前，想先理清思路

**它会做什么？**
- 评审需求：目标清楚吗？验收标准可测试吗？边界在哪？
- 追问模糊点：一次只问一个关键问题，帮你把需求想透
- 存在真实取舍时比较可行方案；局部明确任务直接采用有依据的方案
- 拆任务：把大需求拆成可独立验证的小任务
- 输出编码准入判断："可以开始写了"还是"还需要再想想"

> 你说："帮我梳理这个需求，拆成可编码任务" → 它给出方案和验收任务；复杂或需交接时记录 `scope-plan.md`，包含适用设计分支和 TDD 任务计划。

---

#### 6.3.4 `tdd` —— 施工队（一砖一瓦盖房子）

**什么时候找它？**
- 任务已经拆好了（来自 scope），可以开始写代码了
- 需要修复一个 bug，需要先复现再修复
- 需要重构代码，但需要有测试保护

**它会做什么？**
- 新增或修复行为采用 **RED → GREEN → REFACTOR**；行为保护重构先确认现有基线，纯文档修改只做适用核对
- 分小步完成用户约定的全部行为，不在首个测试通过后提前结束
- 测试验证公开接口的行为，不绑内部实现
- 运行相关必需检查；有新改动、失败或具体未决风险时再扩大验证
- 记录实际修改和验证结果；简单任务不创建阶段报告

> 你说："按 TDD 实现 task 1" → 它会先写失败测试 → 跑测试确认失败 → 写最小实现 → 跑测试确认通过 → 记录 → 进入下一轮。

---

#### 6.3.5 `review` —— 监理质检员

**什么时候找它？**
- 代码写完了，准备提交合并请求（MR/PR）
- 想检查代码有没有安全问题、性能问题
- 需要专项审查（Java 专项、SQL 审查、安全审查、保险业务审查）

**它会做什么？**
- **三轴审查**：需求轴（实现是否符合需求？）、规范轴（编码/安全规范？）、证据轴（测试/CI 是否足够？）
- 专项检查：Java、SQL、权限、保险业务等
- 按严重程度（P0~P3）列出问题清单
- 给出阻断建议：哪些问题必须修了才能合并

> 你说："review 当前改动" → 它会分析 diff，输出问题清单和严重度排序。

---

#### 6.3.6 `release` —— 搬家验收员

**什么时候找它？**
- 准备发布上线了
- 需要评估本次发布的风险
- 需要制定验证计划和回滚方案

**它会做什么？**
- 分析分支改动：这次改了哪些代码、配置、SQL？
- 核对需求文档和实现是否一致
- 汇总验证证据：测试通过了没有？Review 过了没有？
- 检查 SQL/配置/脚本风险：有没有幂等？能不能回滚？
- 生成发布报告：包含风险等级、验证计划、回滚方案

> 你说："分析当前分支的发布风险" → 它交付风险、证据缺口和回滚建议，由负责人决定是否发布。

---

### 6.4 8 个专业 Agent

只有存在可独立处理的复杂专项且宿主允许委托时，场景 Skill 才使用这些 Agent；普通局部任务由当前 Agent 完成。

| Agent | 盖楼里的角色 | 负责什么 | 何时被调派 |
|---|---|---|---|
| `coding-assistant` | 全能工人 | 写代码、修 bug、重构 | `tdd` 需要实际改代码时 |
| `coding-planner` | 施工规划师 | 制定实现计划 | scope 之后要写代码方案时 |
| `code-reviewer` | 质检员 | 通用代码审查 | `review` 需要详细审查时 |
| `java-reviewer` | Java 专家 | Java/Spring/SQL 专项 | 审查 Java 代码时 |
| `security-reviewer` | 安检员 | 安全专项审查 | 发现安全风险时 |
| `requirement-reviewer` | 产品经理 | 需求合理性审查 | scope 需要深度需求评审时 |
| `tdd-guide` | TDD 教练 | 测试设计和测试代码 | `tdd` 需要设计测试时 |
| `release-reviewer` | 发布管家 | 发布前综合检查 | `release` 需要详细分析时 |

---

### 6.5 注意事项

1. **每个 Skill 都有安全红线：** 不看生产数据、不碰密钥、不自动发布、不自动合并。
2. **输出都是建议，不是审批：** review 不替代人工审批，release 不代替发布决策。
3. **高严谨业务系统默认更严格：** 金融、保险、支付、清结算、账务、计费、订单履约等金融或类金融场景，以及其他涉及关键数值、状态流转、幂等、并发、交易或数据一致性的系统，按实际适用路径检查关键不变量和证据，再确定严重度。
4. **所有文档只记录事实：** 不编造测试结果、不编造业务规则、不编造结论。

---

## 7. 安全边界

以下第 1–4 项描述安装器边界；Skill 在用户授权范围内维护目标项目文档与非生产代码。

1. 不扫描目标项目代码。
2. 不生成目标项目入口文件。
3. 不生成或复制项目本地运行目录。
4. 不安装生产 Hook。
5. 不自动合并、自动发布、自动回滚或修改生产配置。
6. 不读取 `.env`、密钥文件、生产凭证或未脱敏客户数据。

---

## 8. 官方机制对齐

本仓库按以下官方机制组织：

1. Claude Code plugin 使用插件根目录下的 `.claude-plugin/plugin.json`、`agents/` 和 `skills/<name>/SKILL.md`；当前 manifest 只声明 validator 支持的 `skills` 路径，`agents/` 作为 plugin root 约定目录保留。
2. `skills/init/coding_rules.md` 是 `hicode:init` 创建或更新目标项目 `docs/rules/` 的种子规则；其他场景 Skill 遵守目标项目规则文件。
3. 每个 `skills/<skill>/` 目录只使用根目录文件承载本地具体模板和规则种子，不维护 Skill 内部子目录，也不为场景生命周期复制重复 `README.md`。
4. Agent 共性安全、权限、输出和停止条件写入各 Agent 正文，不再通过共享运行目录读取。
5. OpenCode 安装时将场景 Skill 转换为 `hicode-*` Skill，将 `agents/` 转换为 `hicode-*.md` Agent，Agent 文件名即 OpenCode agent name。
6. Codex 安装时使用 `.codex-plugin/plugin.json` 和本地 marketplace；manifest 只声明 `skills: "./skills/"`，不声明 Codex manifest 不支持的 `agents` 字段，也暂不复制根目录 `agents/`。
7. Codex 安装不复制 `docs/`、`archive/`、`agents/` 或历史资料。
8. 卸载只移除 hicode 明确拥有的插件、bundle、marketplace 条目和 `hicode-*` OpenCode/Moss 资产，不删除目标项目入口、上下文文档、规则文档或业务代码。
9. `hooks/` 只保留 Hook 行为说明和目录索引，不是目标平台默认上下文，也不维护与 `skills/` 重复的规则或模板源。
10. Moss 安装在每个 Agent 的 `learned-skills/` 目录下创建 `hicode-*` 目录，内含 `SKILL.md` 及辅助文件；`name` frontmatter 必须和目录名一致；启用状态通过 `config.yaml` 的 `skills.enabled` 控制。

参考资料：

1. Claude Code Plugins：`https://code.claude.com/docs/en/plugins#create-your-first-plugin`
2. OpenCode Agent Skills：`https://opencode.ai/docs/skills/`
3. Codex Plugins：`https://developers.openai.com/codex/plugins`
4. Codex Build Plugins：`https://developers.openai.com/codex/plugins/build`
