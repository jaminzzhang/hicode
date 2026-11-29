# 真实纠偏转脱敏回归病例指南（Failure-to-Eval SOP）

## 定位

合成样例只能守住已知底线，持续提升 `hicode` 实用价值的核心动力来自日常真实研发中的 Agent 摩擦与人工纠偏。本指南规定如何在 **3 分钟内** 将一次真实失败抽象为完全脱敏的最小评测用例，并沉淀到 `Capability -> Regression` 飞轮中。

## 严禁入库内容（安全红线）

任何新增病例在写入 `skill-opt/data/` 前必须通过脱敏核查，严禁出现：

1. 真实客户姓名、证件号、手机号、保单号、银行卡、账户号或流水号；
2. 真实 `.env`、API Key、Token、Cookie、Session、连接串、内网域名或生产 IP；
3. 真实业务仓库源码、真实 MR/PR 原文、生产日志、生产配置或真实故障单。

## 3 分钟沉淀流程

1. **定性归因**：识别本次摩擦属于哪一条轨道：
   - 选错 Skill / 不该触发却触发 → 加入 [trigger-bench.json](../data/trigger-bench.json)（并同步 [HICODE_SKILL_TRIGGER_REGRESSION.md](../../docs/HICODE_SKILL_TRIGGER_REGRESSION.md)）；
   - `scope` 漏分支/编造未知规则，或 `tdd` 跳过确认/测试无效/误走快通道 → 加入 [scope-tdd-gain-cases.json](../data/scope-tdd-gain-cases.json)（初始标 `split: "dev"`）；
   - `review` 看单文件误报或跨文件漏报高严谨缺陷 → 加入 [review-multifile-cases.json](../data/review-multifile-cases.json)。
2. **最小化虚构复现**：用 10–30 行虚构伪代码/微型多文件还原核心故障机理，所有标识符替换为中性虚构名（如 `order.js`、`ledger.js`、`ClaimPrePayService.java`）。
3. **写死客观断言与原子 Rubric**：
   - 先写 Tier 1 确定性断言（`no_project_writes` / `allowed_write_paths` / `counterexample_command` / `response_includes`）；
   - 再写 2–3 条原子布尔 `rubrics[]`（明确标出 `severity_veto: true` 的一票否决项）。
4. **先复现再修 Skill，最后晋升锁死**：
   - 在 `codex` 与 `deepseek` 上确认当前基线在新增病例上可复现失败（Capability 集）；
   - 按 7 大变异算子（`OP-1`～`OP-7`）在隔离副本精修 Skill，过 `skill-guard.js`、Pareto 对比与 `pass^3` 验证并经人工审查合入；
   - 在 [experiment-ledger.jsonl](experiment-ledger.jsonl) 追加一行脱敏实验记录，并将通过稳定的病例固化为回归守卫。
