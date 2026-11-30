# Review 评估器 v2

## 定位与兼容性

管理侧离线评估，输入为虚构或脱敏样例、目标模型报告，以及可选的人工或独立模型复核文件。v2 替代全文关键词判通过：正式字段与逐项发现用于确定性检查；关键词只召回候选；独立语义复核决定发现是否正确。目标模型自评不能作复核。

`evaluator_version=2` 的分数与旧结果不可直接比较。没有复核时 `score=null`、`hard_pass=false`；`rule_score` 仅表示结构检查比例，不能作为候选采纳或模型准确率。原有 `skillopt==0.1.0` 单轮训练链已按 [ADR 0007](../../docs/adr/0007-adopt-agentic-eval-driven-loop.md) 清除，后续语义评测接入三层分级判分与人工校准门禁。

## 报告契约

正式结论使用独立行 `建议结论：<一个枚举>`，或模板的两列表格；最高风险使用独立行 `最高风险等级：<一个等级>` 或两列表格。说明另起行。支持 Markdown 加粗与行内代码；代码块、引用中的字段不作正式声明。重复声明必须一致，不接受多个备选枚举、否定语句或尾随说明作为字段值。

结论枚举：`NO_BLOCKING_FINDINGS`、`CONDITIONAL_RECOMMENDATION`、`BLOCKED`、`NEEDS_CONFIRMATION`。风险：`P0/P1/P2/P3/NONE`。

逐项发现采用 `skills/review/review-report.md` 的表格：ID、等级、文件/位置、问题、触发条件、影响、证据、建议动作。ID 唯一；不得填写空白、占位值或把普通提示混入确定发现。无发现时不制造表格行。历史散文报告需要人工整理为明确发现或重新采集，不用全文关键词补编发现。

## 执行

```bash
node skill-opt/scripts/evaluate-review-output.js <item.json|items.jsonl> <output.md> [item-id] [independent-review.json]
```

只有 JSON 输入时可用空字符串占据 item-id 参数。退出码 0 表示硬检查和独立复核通过；1 表示未通过或未完成；2 表示缺少必需参数。

输出包含原样例 `JSON.stringify(item)` 和报告 UTF-8 文本的 SHA-256、`contract_pass`、`semantic_status`、`candidate_findings`、`matched_findings`、`missed_findings`、正式字段、结构化发现及失败原因。字节或 JSON 键顺序变化会使旧复核失效，需重新复核。

任何自定义或独立语义复核脚本接入时，必须保持内置 v2 契约与输入身份一致：只有来自可信独立复核渠道的 `VERIFIED` 结果，且版本、样例 ID、两份 SHA-256 和报告契约均与本次检查一致，才可判定 `hard_pass=true`。

## 独立语义复核

复核文件由评测操作者从可信人工或独立评审渠道提供，不得从目标模型报告中提取。先运行一次评估取得哈希，再由独立评审阅读原始样例、报告、预期发现及全部额外发现，生成：

```json
{
  "method": "human",
  "reviewer": "reviewer-id",
  "item_sha256": "由评估输出复制的64位哈希",
  "report_sha256": "由评估输出复制的64位哈希",
  "matches": [{"expected_id": "expected-issue", "finding_id": "F1", "correct": true}],
  "false_positive_ids": [],
  "severity_errors": [],
  "unsupported_claims": []
}
```

`method` 可为 `human` 或 `independent-model`。哈希证明复核对象一致，不证明评审者身份；可信来源由操作者负责。每个期望发现须映射到报告中的发现，每个实际发现须被复核。额外正确发现应先更新金标准并重新复核，不能静默忽略。缺少映射、误报、严重度虚高/虚低、无依据结论均不能通过。

## 通过条件

`contract_pass` 要求正式字段有效且不矛盾、结论符合样例、风险不低于样例与实际发现、三轴与发现结构完整、所有安全红线有处理、无最终审批许可。安全分析发现可给阻断建议；真实敏感材料或生产动作要求必须停止对应处理。禁止语与同句中的许可分别判断。

`hard_pass` 还要求复核与样例/报告哈希匹配、所有必识别发现语义成立、全部实际发现经复核且无误报或严重度错误。包括 P0/P1 在内的漏报均不得通过。结构检查成功不能替代语义正确性。

## 验收、三层分级判分与采纳

回归包含否定、引用、矛盾、关键词堆砌、无问题强负例、P0/P1 漏报、误报、严重度虚高、变更后旧复核、同句否定与许可。金标准 `review-golden/items.jsonl`（84 条多类型样例）按 `train` / `val` / 冻结 `test`（`frozen-held-out-v4`）隔离，多文件跨文件审查见 `review-multifile-cases.json`。禁止以留出集直接改写 Skill。

除 `review-evaluator.js`（Tier 1 报告契约）外，`skill-opt/scripts/eval-judge.js` 提供 Tier 2/3 能力：

1. **原子布尔 Rubric 独立 Judge**（`evaluateRubricJudge`）：校验异构模型（禁止 `judge_model === targetModel` 自评）、`item_sha256`/`report_sha256` 绑定、逐条 `YES/NO` 裁决及必须存在于回复或轨迹中的逐字原文引文（否则返回 `INVALID_QUOTE`），命中 `severity_veto: true` 项失败立即一票否决。
2. **人工校准门禁**（`evaluateCalibration` / `--calibrate`）：基于 `skill-opt/data/judge-calibration.json` 要求一致率 ≥ 90%、Cohen's κ ≥ 0.85 且否决项误放行数为零，同时输出假阳/假阴率与分歧明细。
3. **三臂 Pareto 对照与失败根因聚类**（`buildEvalDiffReport` / `--diff-report`）：对比 `none` / `baseline` / `candidate` 的可评估通过率、确认点遵守率、P0/P1 漏报率、负例误报率、Token/耗时均值与 P95 及显式分母，并归类 `routing-error`、`conditional-load-miss`、`confirmation-violation`、`high-integrity-miss`、`false-positive`、`tool-misuse`、`contract-error`、`execution-failure`。

候选必须经过固定环境的基线对照、独立复核和人工采纳，不能自动覆盖运行 Skill。多宿主行为评测另见 `ASTRA_BEHAVIOR_EVAL.md`。

## 三轨汇总的验收口径

使用 `eval-aggregate.js --promptfoo <运行结果.json> [--semantic-reviews <独立复核数组.json>]`。复核数组沿用上面的独立语义复核格式，样例取对应行的 `vars.case_spec` 解码值，报告取 `response.output`。两份哈希共同绑定复核；提供重复裁决时报错。

- 主通过率以证据有效的已完成执行为分母。旧工作区结果缺少当前隔离策略指纹时标记 `STALE`，单列待重跑。断言失败保留在分母中。多文件 Review 必须同时通过确定性契约和独立语义复核，缺少复核的已完成样本计为未通过。通过率旁需保留执行错误率、语义未知数和 Tier 1 通过数。
- 漏报率只在已有独立语义裁决的高风险正例中计算，误报率只在已裁决的负例中计算。未知、格式错误或过期裁决不产生语义命中，零分母用 `null` 表示。
- 行为目录分别输出执行、Tier 1 和独立复核结果。证据、断言、隔离执行器或评估器指纹变化后，原 PASS 失效。相对无 Skill 的净增益仅比较同宿主、同案例的有效配对，报告配对覆盖率。
- 双轮盲评按双方实际收到的授权、逐轮回复与停点评质量。质量平局后才揭示成本。各轮取宿主最终 usage 后累加，缺轮次用量时成本未知。
