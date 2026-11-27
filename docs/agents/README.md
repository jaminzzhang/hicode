# hicode 专业 Agent

Agent 是可选专项委托入口，Skill 定义阶段方法，目标项目规则提供业务依据。只有任务可独立划分且委派有收益、宿主允许时使用；不为普通需求建立逐角色审批链。

## 角色与权限

| 角色 | 关联 Skill | 专项 | 写入 |
|---|---|---|---|
| requirement-reviewer | scope | 规则、目标和验收缺口 | 只读 |
| coding-planner | tdd | 设计到任务的映射、依赖和集成顺序 | 只读 |
| tdd-guide | tdd | 测试设计、反证和覆盖建议 | 只读，含测试文件 |
| coding-assistant | tdd | 独立实现切片及对应测试 | 父任务指定范围且宿主允许 |
| code-reviewer | review | 变更与回归 | 只读 |
| security-reviewer | review | 权限、隐私、信任边界 | 只读 |
| java-reviewer | review | Java/Spring、事务和消息 | 只读 |
| release-reviewer | release | 当前发布证据与恢复条件 | 只读 |

实现者维护同一切片的测试与代码循环；不要每轮 RED/GREEN 更换角色。当前主 Agent 维护总目标、计划、文件归属、证据汇总和整体验收；不并发写同一文件。

## 委托与返回

输入给目标、原始证据、当前契约、允许动作/对象和返回条件；独立验证不提供隐藏答案或预设发现。返回对象版本、可核实结果、验证状态及缺口。主 Agent 验证产物、解决冲突并回写原计划；缺少角色则在原权限内继续，不增加审批轮次。

角色源文件平铺在根目录 `agents/`（仅保留 8 个可发现角色 `.md`，不放说明或模板文件），frontmatter 只用稳定 `name` 与 `description`，不硬编码模型或平台权限字段。正文保留必要隔离边界，完整流程从相应 Skill 按需读取；专项不能覆盖 Skill 的模式、准入和完成契约。新增角色参考同目录 [role-template.md](role-template.md)，不要引入与现有角色重复的阶段。

## 宿主差异

Claude Code 提供 plugin root Agent；OpenCode 转换为 subagent；Codex 默认 plugin 只交付 Skills，可显式导出角色；Moss 将角色材料安装为 learned-skills，不等于原生子 Agent。安装格式通过不证明宿主发现、实际权限和委派行为已验证。

Codex 导出：`node scripts/export-codex-agents.js --output-dir <新目录> --skills-dir <已安装plugin的skills目录> [--dry-run]`。七个只读角色设置 read-only，coding-assistant 继承父会话权限并受授权文件范围限制；宿主实时限制仍优先。TDD Guide 不承诺写测试。

导出整批预检依赖、符号链接和冲突；同内容重复执行幂等，用户修改不覆盖。升级先导出新目录比较，不修改 config.toml、不指定模型或启用 Hook。主 Agent 不能因角色受限而请求更宽权限来实现原本只读委托。
