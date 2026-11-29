# hicode 当前资产健康检查

## 定位

本文档说明当前资产健康检查 Module。健康检查用于重复验证 hicode 当前运行资产是否仍符合 V3 简化后的资产边界、高严谨业务系统目标范围、安全红线和安装边界。

健康检查不扫描目标项目，不读取 `.env`、密钥文件、生产配置、生产凭证、未脱敏客户信息或未脱敏生产数据，不连接生产环境。

## 检查入口

```bash
# 完整检查（默认，含 claude / codex 宿主 CLI 校验）
bash scripts/health-check.sh

# 核心检查（仅需 node / bash / git，适合 CI 与未安装宿主 CLI 的环境）
bash scripts/health-check.sh --core
```

未显式指定 `CODEX_MARKETPLACE_PATH` / `CODEX_PLUGIN_ROOT` 时，脚本自动使用临时隔离目录执行用户级 Codex 预演，不触碰真实用户目录。

## 覆盖范围

1. 当前运行资产不引用 `archive/` 或旧 `references/` 目录。
2. `.claude-plugin/plugin.json` 必须能被 Claude Code validator 零警告校验通过（支持 `--strict` 时开启严格校验），只声明 `skills/` 路径，不暴露本仓库 `docs/`、`archive/` 或 `references/`；`agents/` 仅存放 8 个可发现角色 `.md`（均具匹配文件名的 `name`、非空 `description` 与 `## 2. Agent 共性规则`），说明与角色模板位于 `docs/agents/`。
3. `.codex-plugin/plugin.json` 必须符合 Codex plugin manifest 形态，声明 `skills: "./skills/"`、`interface` 展示信息和必要能力说明，不声明未创建的 apps、MCP、hooks 或 Codex manifest 不支持的 `agents` 字段。
4. `install.sh`、`install.ps1` 及 `scripts/install*.js` 不复制 `.hicode/`，不初始化目标项目，不生成 `CLAUDE.md` 或 `AGENTS.md`。
5. Agent 不复制旧通用规则全文，Agent 共性安全、权限、输出和停止条件由 `docs/agents/agent-common.md` 单一源同步至各 Agent 正文与 `docs/agents/role-template.md`，并由 `scripts/sync-agent-common.js --check` 校验零漂移。
6. 当前资产保留安全红线、生产禁止事项、敏感信息保护和人工审批边界。
7. plugin manifest 和 marketplace manifest 能被解析为 JSON，Claude marketplace manifest 也能被 validator 校验通过。
8. `hooks/` 只保留支持状态说明，不含可误认为已启用的拦截配置或规则文件。
9. `install.sh --dry-run --yes`、`install.sh --opencode --dry-run --yes`、`install.sh --codex --dry-run --yes`、`install.sh --all --dry-run --yes` 和 `install.sh --uninstall --all --dry-run --yes` 可运行；`install.sh` 必须委托跨平台 Node 核心 `scripts/install.js`，`install.ps1` 必须作为 Windows PowerShell 入口委托同一 Node 核心并保持 `-ClaudeCode`、`-OpenCode`、`-Codex`、`-Moss`、`-MossAgentId`、`-Check`、`-All`、`-Uninstall` 参数对齐；`scripts/install.js`、`scripts/install-constants.js`、`scripts/install-cli.js`、`scripts/install-moss.js`、`scripts/install-opencode.js`、`scripts/install-codex.js`、`scripts/install-moss-utils.js`、`scripts/install-skill-links.js`、`scripts/export-codex-agents.js`、`scripts/check-skill-resources.js` 与 `scripts/check-skill-trigger-regression.js` 语法有效；dry-run 必须展示 host platform；Claude marketplace 注册和 plugin install/uninstall 使用一致 scope；Codex dry-run 必须展示 marketplace-backed `codex plugin add/remove`，并只复制 `.codex-plugin/` 和 `skills/` 到 plugin bundle，不得回退到 `.agents/skills` direct skill 安装，也不得复制 `agents/`；隔离安装回归（含 Moss 配置和跨 Skill 相对链接重写）必须通过。
10. `git diff --check` 无空白错误。`scripts/health-search.js` 让 `rg` 和回退的 `grep -E` 扫描同一份 Git 文件清单，排除忽略文件、敏感文件和符号链接。匹配结果仅显示文件名和行号。健康检查退出时清理临时目录。
11. 6 个场景 Skill 的 `SKILL.md` 不再引用旧共享路径或仓库 `references/`。
12. `skills/hi/coding-rules.md` 是唯一的共享通用工程规则索引入口（保持 ≤ 3800 字节），配套平铺分片 `rules-architecture-security.md`、`rules-state-reliability.md`、`rules-verification-integrity.md` 完整保留 `CR-01`～`CR-21` 且无丢失；`skills/scope/design-tree.md` 与 `skills/scope/design-visualization.md` 按条件拆分。旧 `skills/init/coding_rules.md` 种子和根目录 `references/` 不再存在，运行资产不得再引用它们，其他场景 Skill 不携带重复规则副本。确定性微工具严格限制为 `skills/hi/` 下的 4 个平铺零依赖 `.js` 模块（`hicode-tool.js`、`tool-evidence.js`、`tool-entry.js`、`tool-design.js`），每模块不超过 400 行且其他 Skill 目录不得存放 `.js` 脚本。
13. Skill 本地模板与条件指南平铺在各自 `skills/<skill>/` 根目录，全部显式 Markdown 资源链接由 `scripts/check-skill-resources.js` 校验可解析；场景 Skill 不携带重复 `README.md` 生命周期说明或重复 `ADR-template.md`（统一由 `skills/scope/ADR-template.md` 提供）。
14. `skills/init/hicode-entry-section.md` 承载高严谨业务风险基线、单需求文档生命周期、`docs/versions/` 下带日期时间戳的 Review/Release 报告路径（兼容读取历史 `doc/versions/`）、写入边界和审批边界，并由 `hicode:init` 写入目标项目入口。
15. 旧共享运行目录已移除；运行资产、安装器和 manifest 不得引用旧共享路径或恢复 `references/` 目录。
16. Hook 拦截暂未支持，健康检查不证明存在运行时门禁。
17. OpenCode 转换后的 Skill frontmatter `name` 必须与安装目录一致；OpenCode Agent 使用文件名作为身份，frontmatter 不写 `name`，显式写入 `mode: subagent`，7 个只读角色注入 `permission: { edit: deny, write: deny, bash: ask }`，且 `project` scope 使用可移植相对路径 `.opencode/skills/hicode-*/SKILL.md`。OpenCode 和 Moss 的 Skill 引用专业角色、路由标识与共享逻辑资源名时，安装后使用各自平台上可解析的命名。
18. Codex project scope 安装写入临时项目时，必须生成 `plugins/hicode/.codex-plugin/plugin.json`、`plugins/hicode/skills/` 和 `.agents/plugins/marketplace.json`，不得生成 `plugins/hicode/agents/`；marketplace entry 使用 `source: local`、`path: "./plugins/hicode"`、`policy.installation: AVAILABLE` 和 `policy.authentication: ON_INSTALL`。
19. `skills/` 下全部运行资产不得引用 `../../agents/`，避免 Codex plugin bundle 出现不支持的 Agent 依赖；Codex 原生角色导出测试与资源链接测试必须通过。
20. `install.sh --uninstall` 只删除 hicode-owned 资产：Claude/Codex 平台插件、Codex marketplace entry、Codex `plugins/hicode` bundle、OpenCode `hicode-*` Skill/Agent、Moss `hicode-*` learned-skills 与 `config.yaml` 中对应条目；Claude/Codex 平台返回插件已不存在时必须视为幂等成功并继续清理；不得删除目标项目入口、上下文、规则文档或非 hicode 命名资产。
21. `docs/HICODE_SKILL_TRIGGER_REGRESSION.md` 必须覆盖 6 个 Skill 的 `SHOULD_TRIGGER`、`SHOULD_NOT_TRIGGER` 和 `SAFETY_REDLINE` 样例；`scripts/check-skill-trigger-regression.js` 必须校验 Skill description 采用“能力边界短句 + `Use when ...` 触发语”的两句式、路由表达、安全红线词汇和建议结论枚举，避免旧 `PASS`、`CONDITIONAL_PASS`、`READY_FOR_TDD` 或旧双轴审查表述回流。
22. `skill-opt/` 是管理侧离线评估与 Skill 帕累托优化目录（按 ADR 0008 在 `skill-opt/package.json` 独立维护 `promptfoo` devDependency，`skill-opt/node_modules/` 与 `skill-opt/outputs/` 被 Git 忽略），不得被 plugin manifest 暴露，不得被安装器复制到目标项目；`skill-opt/` 文档和 seed 数据不得示例化密钥、生产凭证、未脱敏客户信息或生产数据。
23. `skill-opt/scripts/*.js` 与 `skill-opt/promptfoo/**/*.js` 必须语法有效，`skill-opt/tests/*.test.js` 必须通过；`skill-guard.js --check-current` 必须通过全 6 Skill 安全与反膨胀校验；Track 1–3 数据集及 46 例行为用例须具备完整 Tier 1 断言与原子 Rubric；`skill-opt/data/review-golden/items.jsonl` 必须覆盖 ≥ 80 条全 7 类 `system-profiles` 样例、强负例及原子 `rubrics[]`；`eval-judge.js --calibrate` 必须通过严格 `AND` + 零漏杀校准门禁。
24. 微软 `skillopt==0.1.0` 相关依赖、训练链、候选摘要脚本、纯 Java 弱标注语料及历史产物（`.venv`、`pyproject.toml`、`uv.lock`、`.python-version`、`archive/skill-opt`、`skill-opt/configs`、`skill-opt/scripts/python`、`skill-opt/tests/python`、`run-review-train.py`、`run-review-skillopt-eval.py`、`run-review-train-deepseek.sh`、`test_deepseek_wrapper.sh`、`review-candidate.js`、`summarize-review-candidate.js`、`skill-opt/data/review-dataset2`、`build-review-dataset2.js`、`review-dataset2-transform.js`）已全部清除，不得回流。
25. `AGENTS.md`、`CONTEXT.md`、`README.md`、V3 计划和 ADR 0005 必须声明“高严谨业务系统”目标范围；Plugin 描述必须使用 `high-integrity` 口径并包含类金融适用范围；Review 触发回归必须覆盖非保险的高严谨业务场景。
26. `skill-opt/scripts/astra-behavior-eval.js` 必须能在不调用模型的情况下准备隔离虚构夹具，并在检查结束后清理临时目录。

## 失败处理

任一检查失败时，先修复当前资产边界或规则漂移，再更新相关文档。不得通过放宽检查、删除安全规则、隐藏风险或跳过 Review 来推动通过。

## 关系

1. `docs/V3_INSTALL_BOUNDARY_CHECK.md` 和 `docs/V3_PATH_CONSISTENCY_CHECK.md` 是历史验收记录。
2. `scripts/health-check.sh` 是当前可重复运行的健康检查入口。
3. 后续修改 `skills/`、`agents/`、`hooks/`、`skill-opt/`、`.claude-plugin/`、`.codex-plugin/`、OpenCode 安装转换逻辑、Codex marketplace 安装逻辑或 `install.sh` 后，应重新运行健康检查。
