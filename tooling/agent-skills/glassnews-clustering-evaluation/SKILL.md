---
name: glassnews-clustering-evaluation
description: GlassNews 新闻聚类算法、误合并或跨语指标评估时使用。无关任务跳过。
---
先读 AGENTS.md、plans/SPEC.md 和 plans/CURRENT.md，按当前阶段约束执行。

核对 src/core/clustering 与 R26 ADR，只用合成或获准开发集。禁止查看冻结错例或重跑 R25 留出审计。记录输入摘要、窗口、版本和参数。

同输入两轮比较 TP/FP/FN、精度和召回。分语言报告，零分母记不可计算，禁止用开发成绩替代留出验证。

只报告可复核的命令、结果、脱敏证据及未验证项。失败保留现场，不降标。
