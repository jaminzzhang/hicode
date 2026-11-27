# ADR 0007: Upgrade Management-Side Evaluation to an Agentic Eval-Driven Loop

## Status

Accepted — 2026-11-27 经用户确认采纳，接续替代 [ADR 0004](./0004-adopt-skillopt-management-side-offline-optimization.md) 中“采用 `skillopt==0.1.0` 单轮自动梯度训练优化 `skills/review/SKILL.md`”的机制；按用户最新指令，原有 `skillopt==0.1.0` Python 训练链、配置与依赖已即时清除，保留纯 Node.js 离线评估与隔离行为评测底座。ADR 0004 中“管理侧离线隔离、仅用虚构/脱敏样例、严禁自动覆盖运行资产、人工审查补丁采纳”的治理与安全边界继续永久有效。

## Context

hicode 在 [ADR 0004](./0004-adopt-skillopt-management-side-offline-optimization.md) 中引入了 Microsoft `SkillOpt` 作为 `hicode:review` 的离线优化实验链路，随后在 Astra 适配与 Harness 优化中又发展出评估器 v2（[EVALUATOR_SPEC.md](../../skill-opt/docs/EVALUATOR_SPEC.md)）和基于真实沙箱的隔离行为评测（[ASTRA_BEHAVIOR_EVAL.md](../../skill-opt/docs/ASTRA_BEHAVIOR_EVAL.md)）。

随着 hicode 演进为面向多类型软件系统、条件加载共享规则、具备 TDD 确认门禁与跨宿主分发的现代 Agentic Harness，原有基于 `skillopt==0.1.0` 的自动训练机制已暴露出 5 项结构性错位，无法继续支撑后续 6 个 Skill 的系统化改进：

1. **执行形态错位（单轮静态 Chat vs. 多步工具态 Agent）**：`skill-opt/scripts/python/hicode_review_skillopt/prompt.py` 与 `adapter.py` 采用 `max_turns=1` 纯单轮对话，仅将 `skills/review/SKILL.md` 单个文件拼入 system prompt，既没有文件系统与工具调用轨迹，也缺失条件加载的 `coding-rules.md`、`system-profiles.md`、`project-review.md` 与 `review-report.md`，离线评分与真实宿主行为存在严重分布偏移。
2. **优化面过窄且天然加剧 Prompt 熵增**：SkillOpt 仅作用于 `skills/review/SKILL.md` 单文件，且其反射补丁以末尾 `append` 为主；既无法评估优化 `hi`/`init`/`scope`/`tdd`/`release` 及共享规则，又容易把精简入口不断改胖。
3. **与评估器 v2 存在内在死锁**：hicode 正确地拒绝了关键词刷分与未复核正奖励，导致 `run-review-train.py` 非 `--dry-run` 永久返回退出码 `2`；若为跑通梯度循环放松奖励判据，则会重新引入 Reward Hacking。
4. **数据偏态与小样本过拟合风险**：当前 `review-golden/items.jsonl` 仅 30 条（83.3% 为 Java/旧保险场景），`review-dataset2` 300 条全部来自 Java 仓库且 `amount_precision` 为 0 条并存在跨 split PR 重叠；在 6 条验证集上跑自动 Prompt 搜索极易过拟合噪声。
5. **双语言栈维护成本高、零实际产出**：为适配上游 `skillopt==0.1.0`，仓库额外维护了 Python `uv` 环境、600 余行适配器及 monkey-patch 上游模块的 `prompt_fallbacks.py`，但实际处于停摆状态。

同时，仓库中已建成的 `astra-behavior-eval.js`（29 例隔离夹具 + SHA-256 资产/产物防篡改绑定）虽然方向正确，但仍存在硬编码单一宿主 `codex exec`、以单轮 JSON 字符串重放模拟多轮确认、缺乏真实插件自动发现与独立留出集对照等短板。

## Decision

将管理侧离线评估与改进体系从“单轮 SkillOpt 自动梯度训练”升级为 **Agentic Eval-Driven Loop（轨迹驱动的分层评测与诊断改进环）**，目录仍保持在非运行、非安装的根目录 `skill-opt/`（不改变现有插件隔离边界）：

### 1. 多宿主真沙箱行为评测引擎

以现有 `astra-behavior-eval.js` 为基础重构为通用评测引擎（纯 Node.js），支持：

1. **可插拔 Host Adapter**：抽象宿主调用契约，首批支持 `codex`、`claude`（如 `claude -p`）与 `opencode` 隔离执行，去除对单一 CLI 或模型名的硬编码绑定。
2. **真实多轮状态机驱动**：对 TDD 确认点、部分确认、需求更正与中断接续场景，支持真实双轮会话——第 1 轮先由程序确定性校验“停在 `NEEDS_CONFIRMATION` 且源码/测试零写入”，再自动注入用户确认回复进入第 2 轮并校验实现与测试通过。
3. **原生发现与完整资产加载**：除显式路径对照外，补充在临时隔离目录安装真实插件后的自动选路评测，并保证被测宿主可按需读取 `coding-rules.md`、`system-profiles.md` 与确定性微工具。

### 2. 三层分级判分金字塔（解开评估器 v2 死锁而不放水）

将评测判定拆分为严格分层的三层结构，禁止目标模型自评：

1. **Tier 1：确定性状态与契约断言（程序客观判分，覆盖约 60%–70% 判据）**：
   - 文件差异与权限边界（确认前零写入、未触碰敏感文件、入口区外原文 100% 保留、二次同步零 diff）；
   - 行为反证验证（将模型产出的新回归测试分别运行在原缺陷代码与修复后代码上，断言原实现必失败、修复后必通过）；
   - 结构与红线契约（复用 `review-evaluator.js` 的正式结论、风险下限、三轴完整、禁用审批词与安全红线检查）。
2. **Tier 2：原子布尔 Rubric 独立语义 Judge（仅评估必须语义判定的维度）**：
   - 为每条样例编写 2–5 条具体、可核验的原子布尔检查项（如“是否指出重复调用会导致金额二次冲销，并定位到对应函数/行”），输出 `YES / NO + 必须引用报告或轨迹原文片段`；
   - 强制使用异构独立模型（或独立会话/系统提示）运行，输出仍与样例 SHA-256、产物 SHA-256 及轨迹 SHA-256 严格绑定；对象变化即标记 `STALE`。
3. **Tier 3：人工校准门禁与抽检**：
   - 维护固定的人工标定校准集（Calibration Set），在启用或升级 Judge 模型/提示前核验其与人工裁定的一致率，已确认准入门槛为**一致率 ≥ 90% 或 Cohen's κ ≥ 0.85**；
   - 每次重大改版与候选合入前，对高风险失败例、边界争议例及一定比例通过例进行人工抽检复核。

### 3. 失败根因聚类诊断与结构化精修（替代黑盒 `append` 搜索）

1. **三臂盲测对照**：在固定开发集与严格冻结的**未见留出集（Held-out Set）**上对比 `No-Skill`、`Current Baseline` 与 `Candidate`，同时输出**质量维度**（任务完整验收率、确认点遵守率、P0/P1 漏报率、误报率、接续成功率）与**效率维度**（耗时、Token 用量、工具调用次数）。
2. **失败轨迹根因聚类**：将失败例归类为可操作根因（触发选路错、条件资源漏读、确认点违规、高严谨不变量遗漏、过度保守误报、微工具误用、上下文膨胀等）。
3. **全手段结构化精修**：由维护者（可借助只读诊断代理）基于聚类根因执行人工可审计的精修——包括**删减冗余、重写触发描述、拆分条件资源、修正跨宿主安装重写逻辑，或将易错步骤下沉到 ADR 0006 规范的确定性微工具**，而不局限于往单文件末尾追加文本。候选仍须经过 `review-candidate.js` 红线防回归检查与人工审查后方可合入。

### 4. 数据集去偏扩容与旧 Python SkillOpt 胶水有序退场

1. **多类型数据重构**：扩充 `review-golden` 至 80–100 条并严格划分隔离留出集，打破 83.3% Java/旧保险单一偏态，均衡覆盖 7 类 `system-profiles`（Web/Client、Service、Data、AI、Library/CLI、Realtime、High-Integrity 跨行业）及强负例（已有完整保护、命名误导、提示注入、无问题样例）；修复 `review-dataset2` 的跨 split PR 泄漏。
2. **行为套件扩容**：将隔离行为套件从 29 例扩充至 45+ 例，补齐 TDD 轻量快通道边界、微工具调用与降级、复杂可视化、多类型系统矩阵、`release` 准备与跨压缩检查点接续场景。
3. **旧 Python SkillOpt 胶水层即时清除**：按 2026-11-27 用户指令，已即时清除停摆的 `skillopt==0.1.0` Python 训练胶水层与配置依赖（`run-review-train.py`、`run-review-skillopt-eval.py`、`run-review-train-deepseek.sh`、`skill-opt/scripts/python/`、`skill-opt/tests/python/`、`skill-opt/tests/test_deepseek_wrapper.sh`、`skill-opt/configs/review-train-minimal.yaml`、`pyproject.toml`、`uv.lock`、`.python-version`），保留纯 Node.js 的 `review-evaluator.js`、`review-candidate.js`、`review-dataset.js`、`astra-behavior-eval.js` 与脱敏数据集资产，全仓收敛为单一 Node.js 技术栈。

### 5. 安全与高严谨业务边界

1. 所有新增样例、行为夹具与校准集必须 100% 人工构造或严格脱敏，严禁导入真实客户信息、真实生产日志/配置/SQL、真实内部 MR 或任何凭证。
2. 评测脚本不得打印、记录或提交任何模型 API Key；高严谨业务系统相关的 P0/P1 漏报、未确认擅自编码、虚假验证与红线越权实行**一票否决**，不得用平均分抵消。

## Consequences

### Positive

1. 评测对象从“1/6 单轮文本 Skill”升级为“6/6 真实工具态、多轮、多宿主 Agentic Harness”，真正贴合生产使用场景。
2. 破解评估器 v2 与自动化回归之间的死锁，在坚守反自评、防刷分底线的前提下恢复可持续的量化迭代飞轮。
3. 改进手段从低效的末尾 `append` 升级为结构化减负与微工具协同，直接抑制上下文膨胀。
4. 清除停摆的 Python `skillopt==0.1.0` 依赖后，全仓收敛为单一 Node.js 工具链，消除 `uv` 缓存/跨平台兼容负担与脆弱的第三方包 monkey-patch。

### Trade-offs

1. 放弃全自动黑盒端到端梯度搜索，改进迭代需要维护者基于聚类诊断报告执行结构化决策（对高严谨工程底座而言，可控性与可解释性反而更高）。
2. 真沙箱多宿主多轮运行单次耗时与模型调用成本高于单轮直聊，需要通过“轻量快测子集（PR 级）+ 全量留出集（发版/大改级）”分层调度控制成本。
3. 扩充多类型金标与编写原子布尔 Rubric 需要一次性高质量人工投入。

## Alternatives Considered

1. **保留 `skillopt==0.1.0`，仅给 Python 适配器接入独立 Judge 强行解冻训练**
   - 否决理由：无法解决单轮无工具失真、缺失条件加载资源、仅覆盖 `review`、末尾 `append` 导致 Prompt 膨胀、以及 6 条验证集过拟合等根本缺陷。
2. **完全放弃自动语义判定，坚持全部样例 100% 纯人工逐条复核**
   - 否决理由：在行为套件扩充至 45+ 例、金标扩至 80+ 例并覆盖多宿主多变体（>300 次执行/轮）后，纯人工逐条判分不可持续，会导致团队回避跑评测，反而失去回归保护。
3. **采用 Agentic Eval-Driven Loop（确定性断言 + 原子布尔 Rubric Judge + 人工校准 + 根因聚类精修）**
   - 选择此方案：兼顾评估诚实性、多宿主真实性、迭代效率与低维护成本。
