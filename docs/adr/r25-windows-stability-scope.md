# ADR R25：Windows 稳定版与跨语研究分开

**状态：2026-12-19（北京时间）用户确认。本地开发验收，不发布。**

## 决策

R25 稳定版保留 Windows 壳层、通知、故障恢复、演练和 Electron 45.8.2 补丁，生产跨语聚合恢复为 R24 收官 `ae3d08a` 的逻辑、离线词典与候选索引。SQLite v23、Backup v4、MCP 51/9/7 与既有设置不变。保留 R24 质量门禁及冻结 600 对的原断言，不以放宽阈值换通过。

[原始实施计划](../design/r25/implementation-plan.md)和[原跨语研究 ADR](r25-xlingual-precision.md)继续原样保留，记录当时已批准的实验；本 ADR 只收窄本次生产验收范围。W5 实验的历史源码、冻结指纹与测试可追溯至 `4e8a9f1`。[初次冻结锁](../design/r25/xlingual-audit-lock.json)及原审计凭据不能重写、删除或重用来计分。当前稳定版的 `verify:r25:quality` 记为 **NOT_APPLICABLE（历史实验，不是生产门禁通过）**。

## 为什么不把算法改动带入稳定版

| 验证 | 证据与结论 |
| --- | --- |
| 旧 R24 留出 70 对，要求数值不退化 | R24 收官 `P 0.9000 / R 0.3000`（TP9/FP1/FN21/TN39）。W5 原候选及后续冻结修订的单次复核均为 `P 0.8750 / R 0.2333`（TP7/FP1/FN23/TN39）。测试进程退出 0 不代表基线守恒，仍为硬失败。 |
| 冻结 600 对 | 原 W7 与后续修订的整体 `P 0.8882978723 / R 0.7952380952` 均与旧基线一致；这一点不能抵销 R24 留出倒退。 |
| 原 R25 176 对一次审计，只属于 W5 冻结指纹 | 48h 定义下，原版→W5 `P 1.0000→1.0000`（达到 0.95）、`R 0.2778→0.2111`（未达 0.40，WARN_NOT_MET）。这些结果不能用于调参；不把远期负例过滤带来的优势当作纯内容精度。 |
| 同一修订的新独立补充盲审，204 对 | 冻结修订 `56e28e90258d2a87306a098daf369785062b1b193809c5e9cac22356596538cd` 一次评估，TP41/FP14/FN65/TN84，`P 0.7455 / R 0.3868`，0.95 与软目标 0.40 均未达到。此结果不属于原 R25 留出集。 |

补充样本为 212 篇真实公开报道、106 正与 98 近时间难负，覆盖 8 个领域，按与既有语料不重叠的事件分组封存。固定相似度门槛 0.24、48 小时窗口；日期级样本仅在保守编辑日边界也不超过 48 小时时纳入。样本之间可共享报道，不是独立同分布样本，也不是全网新闻的代表性估计。两份留出证据均不提供逐对错例给调参者。

## 证据和后续验收

- 原实验：`artifacts/r25/w7-evidence/blocked-summary.md`、`artifacts/r25/w7-evidence/r24-quality-report.json`、`artifacts/r25/w7-evidence/r25-quality-report.json`，以及 `artifacts/r25/quality-audit-started.json`、`artifacts/r25/quality-audit-receipt.json`（本地证据，非 Git 发布文件）。原 R25 汇总 SHA-256：`35bde016d652a5c485ef1cb9c05233c41f284345f500e57cb381138e77a3b5fd`。
- 冻结修订：`artifacts/r25/w7-supplement-56e28e90/r24-aggregate-receipt.json`（`2b50f9de11822393eec5711772b74f1dccad6d066194b8b1cb6c06e8d8097ad6`）及同目录 `supplement-aggregate-receipt.json`（`b06939a692f1606d9475cc978121488d30411547c9fcef8bef71faa7856ad83c`）。数据及模型锁由各自原始凭据引用；没有重跑原 R25。
- 生产验收只使用恢复后的源码重新验证 R24 历史基线及冻结数据，并按[验收账本](../design/r25/acceptance.md)记录其余 W7 实测。旧报告不能作新构建的通过凭据；所有未实测、软告警和物理动作分别保留，不用 `NOT_APPLICABLE` 掩盖尚未执行的要求。

## 范围拆分实测

- 生产聚合器、候选索引与特征、四份词典产物及生成器共 8 个文件，逐字节等同 `ae3d08a` 的 Git 对象。用独立目录验证离线再生成一致：3328 个实体、154 个动词家族。两套 TypeScript 检查与定向 Vitest 112/112 通过；包含 4 个不读取留出集的生产兼容用例。R16 派生 300 例仍过其原门槛（P 0.9863、R 1.0000），不声称 300/300。
- 原 [实验测试文件](../../tests/r25-xlingual-clustering.experiment.ts) 仅同层改名，字节与原文件完全一致，明确不属于默认 `tests/**/*.test.ts`。只恢复生产算法，没有放宽或删改实验断言；仍可从 `4e8a9f1` 追溯实验源码和原测试。
- 保留原 `verify:r25:quality` 及冻结锁。已验证直接调用历史门禁后，在 `tests/r25-quality.gate.ts:238` 的 `expect(fingerprint()).toEqual(frozen.input)` 退出 1，未到评分分支；锁定 scorer 为 `6ed10fe4…`，现行 R24 scorer 为 `00b3a421…`。这是 **NOT_APPLICABLE** 的实证，不是通过。不要删掉旧回执来重跑评分；新检出目录没有本地回执，也不能把原留出再当作新实验。
- 修订候选与测试已原样封存在本地 `artifacts/r25/w7-production-split-56e28e90-verified/`。两份补丁分别在原研究态 `c801155` 和 R24 生产态 `ae3d08a` 的独立临时目录通过正向回放及反向校验；`candidate-proof.json` 列出 SHA-256。拆分前后复核原始 R25 与补充盲审等 39 个证据文件字节不变。
