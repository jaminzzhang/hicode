# hicode Coding Agent Plugin

## 1. 定位

本仓库根目录是 hicode 的设计中心，也是面向 Claude Code 与 Codex 的 plugin root，并提供 OpenCode agents/skills 和 **Moss learned-skills** 安装入口。

hicode 面向多类型软件系统研发，采用通用研发核心与可组合的专项增强，覆盖 Web/客户端、后端服务、数据、AI、SDK/CLI、游戏/实时交互及高严谨业务系统。按模块特征和失败影响选择设计、测试、评审与发布证据；金融、保险和关键权益保障是 hicode 的特色能力，贯穿领域规则、金额精度、一致性、审计与恢复验证。具体选择与扩展见 [系统特征指南](skills/hi/system-profiles.md)。

Claude Code 通过 plugin marketplace 安装；OpenCode 通过 `install.sh --opencode` 把 hicode 的 agents 和 skills 转换复制到 OpenCode 用户级或项目级目录；Codex 通过 `install.sh --codex` 把 hicode 作为 `.codex-plugin` plugin bundle 写入本地 marketplace 并执行 `codex plugin add`；**Moss** 通过 `./install.sh --moss`、`pwsh ./install.ps1 -Moss` 或 `node scripts/install.js --moss` 安装到 Moss 的 learned-skills 目录。

本 plugin 安装动作不执行目标项目初始化，不扫描代码，不生成 `CLAUDE.md`、`AGENTS.md` 或项目本地运行目录。

目标项目初始化由 `hicode:init` 基于项目证据创建或增量更新 `AGENTS.md`；规则、上下文与 `CLAUDE.md` 按用户明确范围处理。同一任务已有授权持续有效。

[通用工程规则](skills/hi/coding-rules.md) 是共享运行基线，Scope、TDD、Review、Release 按任务直接读取，无需先初始化或调用 Hi。项目明确适用规则覆盖对应默认值；Init 只维护项目特有约束及覆盖关系，不复制整份基线。纯文案、格式和用法问答不默认加载工程规则。

---

## 2. 目录结构

```text
/
├── README.md
├── install.sh
├── install.ps1
├── scripts/
│   ├── install.js
│   ├── install-constants.js
│   ├── install-cli.js
│   ├── install-moss.js
│   ├── install-moss-utils.js
│   ├── install-codex.js
│   ├── install-opencode.js
│   ├── install-skill-links.js
│   ├── export-codex-agents.js
│   ├── health-check.sh
│   ├── check-skill-resources.js
│   └── check-skill-trigger-regression.js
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

目标项目初始化应在业务仓库中显式调用 `hicode:init`。默认只创建或补充经项目分析定制的 `AGENTS.md`；其他文档按需维护，不复制 plugin 内置能力到目标项目运行目录。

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

核对路径后去掉 `--dry-run` 生成 TOML。七个评审/规划角色声明只读，`coding-assistant` 继承父任务权限；全部继承模型。详情见 [Agent 说明](docs/agents/README.md)。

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

## 6. 按用户目标使用

安装完成后，直接说明任务与边界即可，不要求先遍历全部入口：

| 用户请求示例 | 能力与交付 |
|---|---|
| “hicode 怎么用，这个项目缺哪些必要配置？” | hi：短诊断与路由，不自动初始化 |
| “补齐项目规则，保留已有入口。” | init：只更新规则和索引，未知业务保留待确认 |
| “梳理这个目标，给出设计和验收。” | scope：需求评审、设计树与验收契约，只分析时不实现 |
| “按这份设计拆任务，暂不实现。” | tdd：任务到节点/AC 的映射、依赖和集成计划 |
| “初始化这个项目的 AGENTS.md。” | init：分析当前项目、写入实际资料指针与验证入口 |
| “评审项目架构与安全边界。” | review：核对实际依赖与信任路径，无需先提供 diff |
| “完成发布前本地检查并准备变更说明。” | release：运行已有隔离检查、准备材料，外部准入缺口明确列出 |
| “修复这个问题并验证，完成全部要求。” | tdd：实际修复、必要验证与范围内问题闭环 |
| “沿原计划继续，按里程碑汇报。” | tdd：核对检查点、有效证据与授权后接续 |
| “审查当前变更并修复确认的问题。” | review → tdd：发现、核实、修复、回归与必要复审 |
| “评估这个分支的发布证据。” | release：证据、风险、验证与恢复要求，不执行发布 |

六个入口保持 hi、init、scope、tdd、review、release；hicode:* 是场景路由表达，具体选择器名称以宿主实际发现为准。明确任务直接选对应能力，缺初始化只限制依赖缺失证据的判断。

目标项目规则和上下文由 init 按请求维护。插件升级不自动覆盖目标项目文件；要求“预览入口更新”只给差异，要求“同步入口”则保留用户定制并更新明确管理区。片段来源版本与业务规则状态分别记录。

## 7. 任务与验证

当前主 Agent 维护同一目标、授权、计划和整体验收；复杂任务在原 scope-plan 中保留稳定节点/任务/验收 ID、检查点、有效/失效证据和下一步。报告引用计划，不建立第二份设计。

TDD 拆分后先用流程图解释设计节点到任务的映射、执行依赖与验收，用户明确确认具体方案后才实施；笼统实现授权不替代此确认。已确认且未变化的任务接续不重复确认，实质重拆需确认受影响部分。确认后内部逐项实现与验证，默认按里程碑展示当前子树；明确要求逐片展示时保留前后图。执行组织、反馈频率和授权分别判断，仅展示分组变化无需重复确认，新增任务及覆盖、验收、依赖或范围实质变化须更新拆分图并确认。

本地验证、独立审查、未执行项与发布分析分别报告。测试通过不能代表整个目标完成，旧报告不能代表当前工作区已验证，Skill 结论不授予合并或发布权限。

## 8. 宿主能力与证据边界

| 宿主 | 分发形态 | 专业角色 | 实际控制与验证限制 |
|---|---|---|---|
| Claude Code | plugin root 下六个 Skill | root `agents/` 目录 | 源 frontmatter 保持跨平台精简，实际权限由宿主决定；项目可按需本地覆写只读工具限制 |
| Codex | 默认 bundle 只含 Skill | 可选导出八个 TOML 角色（支持 `--relative-to` 可移植路径） | 七个只读角色声明 `sandbox_mode = "read-only"`；`coding-assistant` 受父任务权限约束 |
| OpenCode | 转换为 `hicode-*` Skill | 转换为 `subagent`（project scope 使用可移植相对路径） | 七个只读角色注入 `permission: edit/write deny, bash ask`；安装检查不证明实时宿主执行 |
| Moss | learned-skills | 角色材料也作为 learned-skills | 不宣称具备原生子 Agent 隔离 |

角色列表、输入输出和可选导出见 [Agent 说明](docs/agents/README.md)。tdd-guide 只读测试设计；测试与实现由同一执行者完成。缺角色时主 Agent 在原权限内继续。

Hook 拦截暂未支持，见 [支持状态](hooks/README.md)。文件、网络和工具动作的实际限制由宿主执行；Skill 文本与图示状态不能替代权限隔离。

## 9. 安全与维护

使用虚构或脱敏材料；不读取 .env、真实凭证、生产配置、未脱敏客户/生产材料，不操作生产、不自动合并/发布/回滚、不以删除测试或降低断言推动通过。适用高严谨业务不变量必须有项目依据与验证。

运行 [健康检查](docs/HICODE_HEALTH_CHECK.md) 验证资源、导出、评测基础设施与临时安装；检查成功不代表模型任务完成率已获验证。框架优化范围、清理记录和实际证据见 [本轮计划](docs/HARNESS_IMPROVEMENT_PLAN.md)，真实行为评测入口见 [评测说明](skill-opt/docs/ASTRA_BEHAVIOR_EVAL.md)。
