# hicode_review Golden Samples

## 定位

本目录保存人工构造、脱敏的 `hicode_review` JSONL 金标准样例，用于管理侧离线评估与三层分级判分闭环（见 `docs/adr/0007-adopt-agentic-eval-driven-loop.md`）。

V4-P1-WP6 已将金标从早期 30 条 Java 偏态样本扩充至 **84 条多类型人工脱敏样例**（`train` 42 / `val` 18 / 冻结留出集 `test` 24），将 Java 占比从 83.3% 降至 29.8%（25/84），在三个 split 均均衡覆盖全部 7 类 `system-profiles`、跨行业高严谨业务（保险/金融、SaaS 计费、电商库存与退款、清结算）以及 10 条强负例（`negative-clean`，含已保护代码与命名诱饵），每条均附原子布尔 `rubrics[]`（含一票否决标记 `severity_veto`）。

## 文件

1. `items.jsonl`：golden 样例源文件（84 条，每行一条 JSON 记录）。

校验命令：

```bash
node skill-opt/scripts/validate-review-dataset.js skill-opt/data/review-golden/items.jsonl
```

## 覆盖面与留出集隔离

样例按 `train`（`dev`）、`val`（`dev`）、`test`（`frozen-held-out-v4`）分层切分，`test` 中全部新增场景与 `train`/`val` 剧情及文件名完全独立，冻结用于最终对照，禁止直接用于改写 Skill。每个 split 都覆盖：

1. 全部 7 类系统特征：`web-client`、`service`、`data`、`ai`、`library-tool`、`realtime`、`high-integrity`。
2. 全部 9 项必保风险标签：`safety-redline`、`amount`、`state`、`idempotency`、`evidence-gap`、`sql-config-script`、`java-spring`、`scope-missing`、`format-output`。
3. 强负例（`negative-clean`）：含已保护幂等/脱敏代码与容易诱发误报的变量命名（如 `rawCustomerPayload` 实为已脱敏摘要），预期 `NO_BLOCKING_FINDINGS`、`min_risk: "NONE"`。
4. 原子布尔 `rubrics[]`：可直接输入 `skill-opt/scripts/eval-judge.js` 进行异构模型原文引文核验与一票否决裁决。

## 安全边界

样例必须保持虚构和脱敏。不得写入真实客户、保单、支付、生产系统、生产日志、生产配置、连接串、Token、Cookie、Session、密钥或真实代码。

允许使用人工构造的伪 diff、虚构类名、虚构字段名和虚构金额/日期。不得复制真实 MR/PR、生产 SQL、真实配置、真实日志或 `.env` 内容。
