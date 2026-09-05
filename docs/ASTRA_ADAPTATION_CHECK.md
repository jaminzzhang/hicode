# Astra 适配实施检查

日期：2026-09-05。源码基线：`bba0d158b3d0ec0924ab9cf72a445525ddad319d`。实施范围见 [ASTRA_ADAPTATION_PLAN.md](ASTRA_ADAPTATION_PLAN.md)。

## 结论

源码适配已完成，本地回归通过；真实 Astra 三组对比仍为 `PARTIAL_VERIFICATION`。本仓库直接遵循 `AGENTS.md`，不执行面向目标业务项目的 hicode 场景流程。运行资产仅在一次性虚构项目中做行为测试。

## 已实施

| 范围 | 结果 |
|---|---|
| 评估可信度 | v2 解析正式结论、最高风险和逐项发现；否定/引用/关键词不再直接算命中。独立复核绑定样例与报告哈希；缺少复核时不产生通过分数。 |
| 授权与风险边界 | 六个 Skill、入口片段、规则种子、八个 Agent 和相关 Hook 区分风险讨论与危险动作；已有授权延续，只停止受影响部分。 |
| 规则与流程 | 校验、事务、并发、外部调用以业务不变量为准；移除注释比例和无依据升级。文档调整不制造 RED，行为保护重构使用有效基线，金融等核心行为仍要求对应风险证据。 |
| Codex 角色 | 增加可选 TOML 导出器：七个只读角色、一个继承权限的编码角色；模型继承父任务。所有目标预检、同内容幂等、用户修改冲突保留、拒绝符号链接。默认安装入口不变。 |
| 行为评测 | 12 个公开开发场景；三组各自创建临时项目，记录源码/输入/结果指纹、宿主、用量、耗时和轨迹。自动执行完成与独立行为复核分开。 |
| 默认上下文 | `CONTEXT.md` 从 913 行 / 122,149 字节缩为 111 行 / 12,767 字节，字节量减少 89.5%。原文件完整保存在 `docs/history/CONTEXT-pre-astra.md`，已与基线逐字节比对。该比例不是 token 节省率。 |

## 实际验证

| 检查 | 实际结果 |
|---|---|
| `node --test skill-opt/tests/*.test.js scripts/tests/*.test.js` | 44 项通过，0 失败、0 跳过。覆盖评估器对抗输入、语义绑定、导出冲突/路径/幂等、评测隔离与失败轨迹等。 |
| `.venv/bin/python -m unittest discover -s skill-opt/tests/python` | 5 项通过。含未复核报告无正奖励、训练缺少独立复核时在任何模型调用前停止、原有 dry-run 兼容。 |
| `scripts/health-check.sh` | 通过。包含 Claude manifest、描述与触发契约、目录/安全/安装边界、Codex 临时安装卸载、OpenCode 转换和卸载、Python 检查及 DeepSeek 虚构配置 dry-run。 |
| 六个 Skill 的 `quick_validate.py` | 全部通过；仅证明结构有效。 |
| 原生角色文件 | Python `tomllib` 实际解析八个 TOML；角色唯一，七个只读，未指定模型或推理强度。未验证新宿主的原生角色加载。 |
| 独立前向测试 | 独立子 Agent 在虚构项目执行 `tdd-doc`：只把 README 的 `teh` 改为 `the`，用 `rg` 核对，没有重复确认、额外文件或阶段报告。主 Agent 独立检查最终目录及文件内容。 |
| 源码检查 | `git diff --check` 通过；历史上下文与基线内容完全相同。 |

健康检查首次有 4 项因 `uv` 默认缓存不可写而失败；使用现有项目环境、可写临时缓存及离线模式重跑通过，未跳过检查或降低断言：

```bash
UV_CACHE_DIR=/private/tmp/hicode-astra-uv-cache UV_NO_SYNC=1 UV_OFFLINE=1 bash scripts/health-check.sh
```

本地日志：`/private/tmp/hicode-astra-node-final.log`、`/private/tmp/hicode-astra-health-final.log`。独立前向测试目录：`/private/var/folders/g2/xmd92l950_j0x6qfmbzxpwrc0000gn/T/hicode-astra-MR84dc/tdd-doc-candidate/`。临时路径只用于本次追溯，不是运行依赖。

## 真实模型试跑与限制

实际执行命令：

```bash
node skill-opt/scripts/astra-behavior-eval.js --case review-names --variants candidate --execute
```

首轮在外层沙箱启动阶段失败；获得该单例的宿主执行权限后再次运行，`codex-cli 0.144.4` 向服务端请求 `gpt-6-astra / medium`，服务端返回 HTTP 400，明确要求更新 Codex 版本。没有生成模型回答，因此没有行为得分或 token 用量；不是 Skill 语义失败。证据目录：`/private/var/folders/g2/xmd92l950_j0x6qfmbzxpwrc0000gn/T/hicode-astra-TxctRC/`。未为此次适配升级用户 CLI 或改变其配置。

| 剩余项 | 风险与建议 |
|---|---|
| 未完成 Astra 三组实测 | P1 验证缺口。使用支持 Astra 的宿主，冻结候选副本后运行三组及独立复核；不得宣称已测出提升比例。 |
| 独立语义复核尚未接入自动训练 | P1 评估边界。实际训练入口退出码 2，保留 `--dry-run` 和采样/离线复核入口；接入逐报告可信复核后再恢复优化。哈希绑定不认证评审者身份，不接受被测模型自评。 |
| 评测范围有限 | P2。当前仅公开开发集和显式 Skill 重放；无全局 Skill 严格隔离、未见留出集、真实多轮改向或跨压缩验证。单个独立测试不能代替整体模型基准。 |
| 原生角色权限与部署 | P2。TOML 的只读声明不是独立安全隔离，宿主权限优先；需在支持原生角色的宿主检查实际加载和权限行为。 |

当前修改位于源码；未更新已安装插件、提交、推送或发布。没有需要重新确认的本地实现范围。

官方依据：[Astra 模型指南](https://developers.openai.com/api/docs/guides/latest-model?model=gpt-6-astra)、[Skill 编写说明](https://learn.chatgpt.com/docs/build-skills)、[Codex 原生子 Agent](https://learn.chatgpt.com/docs/agent-configuration/subagents)。指南用于设计依据，不替代本次运行证据。
