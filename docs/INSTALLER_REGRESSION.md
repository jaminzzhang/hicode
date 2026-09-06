# 安装流程回归记录

日期：2026-09-06。

本轮完善 `install.sh`、`install.ps1` 和 Node.js 安装器，沿用 V3-P6 的安装边界：仅安装运行资产，不初始化目标业务项目，不安装仓库 `docs/`、`archive/`，不创建 `.hicode/`。

## 修改范围

- 双入口提示 Node.js 依赖；PowerShell 补齐 Moss、Agent ID 和检查参数。
- 修复 `--moss-agent-id` 穿透到 `--dry-run`；拒绝缺失参数值、无效 scope、路径穿越 Agent ID 和冲突检查模式。
- 非交互环境缺少执行参数时直接报错；相对路径统一按调用目录解析。
- 多平台写入前检查本地前置条件；CLI 启动错误和信号终止不再视为卸载成功。
- Codex 在替换 bundle 前解析 marketplace，按实际目录生成相对路径，拒绝源仓库或未识别目录覆盖，分阶段复制并在 marketplace 写入失败时恢复旧 bundle。
- Moss 仅编辑 `skills.enabled`，保留其他配置，修复安装后 Agent 引用；检查必须完整覆盖 14 个启用入口。
- OpenCode 与 Moss 的入口转换支持 CRLF 源文件。

## 验证

环境：macOS，Node.js v26.0.0。回归只使用临时目录、虚构配置及模拟 CLI。

| 检查 | 结果 |
|---|---|
| `node --test scripts/tests/install.test.js` | 14 项通过 |
| `node --test scripts/tests/*.test.js` | 26 项通过，含原有资源引用和 Agent 导出测试 |
| `bash -n install.sh scripts/health-check.sh` | 通过 |
| `git diff --check` | 通过 |

隔离安装回归覆盖首次与重复安装、重复卸载、中文及相对路径、无关文件与 marketplace 条目保留、无依赖预演、无效参数、缺失 CLI、损坏 marketplace、目录冲突、marketplace 写入故障恢复、CLI 错误与信号、CRLF 转换、Moss 配置范围与完整技能检查。健康检查脚本已接入该回归入口。

Codex 的 `source.path` 根据 [官方 marketplace 规则](https://developers.openai.com/plugins/build/plugins#marketplace-metadata) 生成：以 `./` 开头，相对于 marketplace root，并位于该 root 内。本地 `codex plugin --help` 已确认存在 `add` 和 `remove` 子命令。

## 验证边界

- 未对真实 Claude Code、OpenCode、Codex 或 Moss 账户执行安装、卸载或重启；未运行真实 Moss API 检查。
- 当前环境没有 `pwsh`，PowerShell 仅完成参数映射审阅，Windows 执行仍需目标环境验证。
- Node.js 18 是入口声明的最低版本，本轮实际运行版本为 Node.js 26。
- 未执行全仓健康检查；本轮完成安装相关隔离回归、现有脚本单元测试和语法检查。
- 多平台执行及外部 CLI 不提供事务回滚；Codex 本地恢复不涵盖 CLI 已产生的变更、进程强制终止或并发安装。
- 本记录补充当前安装流程；`V3_INSTALL_BOUNDARY_CHECK.md` 是早期 Claude Code 工作包的历史检查记录。
