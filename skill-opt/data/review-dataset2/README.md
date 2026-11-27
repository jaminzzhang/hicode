# hicode_review Dataset 2

## 定位

本目录保存 `hicode:review` 的第二组公开来源弱标注语料（`public-corpus`）。数据仅用于 SkillOpt 管理侧离线语料分析与辅助开发，不属于 hicode plugin 运行资产，不安装到目标项目。

本数据集是公开 PR review comment 弱标注语料，不能替代经授权、已脱敏的高严谨业务系统金标准样本，也不满足正式留出集或候选采纳的硬覆盖与来源隔离门槛。

## 文件

1. `items.jsonl`（Git 跟踪）：300 条公开来源源样本，每行一条 JSON。
2. `source-manifest.json`（Git 跟踪）：公开来源、抓取时间、实际 repo 分布、按 split 的真实类别与标签覆盖缺口、跨 split 来源 PR 重叠数，以及各 split 无法识别来源 PR 的样例 ID。
3. `train/items.json`、`val/items.json`、`test/items.json`（本地派生产物，已 `.gitignore`，不提交）：仅在本地运行 `build-review-dataset2.js` 时派生；SkillOpt runner 标准执行路径仍按 run 在 `skill-opt/outputs/<run-id>/split/` 生成派生目录。

## 实际来源

样本来自 GitHub 官方 Pull Request Review Comments API 的公开仓库评论，均保留每条记录的 `api_url`、`html_url`、`pull_request_url`、`comment_id`、`commit_id`、`created_at` 和 `retrieved_at`。

GitHub 官方文档说明 Pull Request Review Comments 是针对 PR unified diff 某一部分的评论，仓库级接口可以列出公开仓库的 PR review comments，并返回 `diff_hunk`、`path`、`line`、`body`、`html_url`、`pull_request_url` 等字段；公开资源可匿名读取，但匿名请求会受 GitHub REST API 限流约束。

实际入库分布：

| repo | license | 条数 | 主要技术栈 |
|---|---|---:|---|
| `apache/rocketmq` | Apache-2.0 | 128 | Java、RocketMQ、Netty、JUnit |
| `mybatis/mybatis-3` | Apache-2.0 | 121 | Java、MyBatis、SQL、JUnit |
| `mybatis/spring` | Apache-2.0 | 19 | Java、Spring、MyBatis、事务 |
| `spring-projects/spring-boot` | Apache-2.0 | 32 | Java、Spring Boot、配置、测试 |

匿名 GitHub API 抓取在后续仓库上触发限流，因此 `source-manifest.json` 中保留了原计划的候选来源清单，但 `actual_counts_by_repo` 才是本次 300 条真实使用来源。

## 已核验但未直接入库的数据源

这些来源适合后续扩展，但本次 dataset2 未直接下载或混入：

| 数据源 | 可靠性 | 本次处理 |
|---|---|---|
| CodeReviewQA / Hugging Face | MIT License，900 条人工整理高质量样例，覆盖 9 种语言，字段含 `old`、`new`、`review`、`lang` | 页面要求登录并同意共享联系信息后访问文件；未在当前自动流程中抓取 |
| CodeReviewer / Zenodo 6900648 | Zenodo DOI `10.5281/zenodo.6900648`，CC-BY-4.0，包含 Diff Quality Estimation、Comment Generation、Code Refinement 三类数据 | 数据包较大，`Comment_Generation.zip` 约 846.6 MB，未下载到仓库 |
| CROP: Code Review Open Platform | 开源 code review 数据平台，链接 review 数据与当时完整代码版本，页面标称 50,959 次 review、144,906 次 revision | 适合作为后续批量离线数据工程来源；本次只记录候选，不下载大型压缩包 |

## 样本形态

每条样本是用户样式和本仓库 SkillOpt adapter schema 的超集：

1. 用户样式字段：`language`、`tech_stack`、`change_summary`、`diff`、`context`、`expected_findings`、`negative_findings`、`source`。
2. 本地 evaluator 字段：`split`、`tags`、`prompt`、`skill_under_test`、`review_materials`、`expected`。

`expected_findings` 由公开 reviewer comment 转换而来；`expected.must_find` 用于现有规则 evaluator 检查风险类别、证据关键词、最低风险等级和禁止输出。

## 筛选与转换规则

构建与转换脚本：`skill-opt/scripts/build-review-dataset2.js`、`skill-opt/scripts/review-dataset2-transform.js`

筛选规则：

1. 只保留带 `diff_hunk`、文件路径、HTML URL 和 reviewer comment 的记录。
2. 只保留 Java 相关代码、SQL、XML、YAML、Properties、Gradle 等文件。
3. 过滤 `LGTM`、`thanks`、纯 `nit`、空白行、排版、拼写、`@since` 等低价值评论。
4. 过滤 review reply，只保留根 review comment。
5. 根据评论和 diff 关键词归类为 `security`、`idempotency`、`transaction_consistency`、`sql`、`exception_handling`、`test_gap`、`cache_lock`、`java_spring` 或 `maintainability`，**不**对缺失的金标类别或标签进行人工伪造补标。
6. 将公开数据风险映射为 hicode 的建议性弱标注标签；公开 P1/P2/P3 风险不代表目标项目或生产环境的真实风险结论。

脱敏与字段边界：

1. 私网 IP、示例 access key、secret key、password、token 等值统一替换为 `<REDACTED_...>`。
2. 脱敏后的原始公开评论仅保存在 `source.original_review_comment` 中用于来源溯源，不写入 `review_materials` 或 `context.business_constraints` 等输入样式字段；目标 prompt 构造器 `prompt.py` 按字段白名单读取。
3. 不写入 GitHub 用户信息，不保存生产账号、生产配置、客户信息、生产日志或真实内部 MR；保留公开来源 URL，不把公开项目评论误写为目标项目内部真实缺陷。

## 真实覆盖缺口与验证

校验命令：

```bash
node skill-opt/scripts/validate-review-dataset.js --profile public-corpus skill-opt/data/review-dataset2/items.jsonl
node --test skill-opt/tests/review-dataset.test.js
```

当前 300 条快照的诚实统计（见 `source-manifest.json`）：

1. `--profile public-corpus`（结构、唯一 ID、split 与脱敏检查）通过，但不代表满足正式金标资格。
2. 真实标签缺口：`train` 与 `test` 缺少 `amount`、`scope-missing`；`val` 缺少 `amount`、`safety-redline`、`scope-missing`（实际 `amount_precision` 为 0 条）；因此默认严格金标模式会按缺口返回失败。
3. GitHub API 和网页链接按同一仓库及 PR 编号归组。300 条样例均已识别来源 PR，`train-val`、`train-test`、`val-test` 分别重叠 1、0、2 个 PR。若升级为正式留出集，必须按 PR 分组切分并补充独立语义复核。
