---
name: glassnews-clustering-evaluation
description: GlassNews 新闻聚类算法（gn-intel）、误合并、转载折叠、变化检测或跨语指标评估时使用（M2 起适用）。无关任务跳过。
---
先读 AGENTS.md、plans/SPEC.md、plans/CURRENT.md 与 docs/design/rust-v2/verification-and-rattle-guardrails.md，按当前阶段约束执行。

核对 crates/gn-intel（确认零依赖 gn-ai），只用合成数据或获准 dev 集调优。tests/fixtures/ 严格只读，严禁偷看冻结错例、严禁将 R24 holdout 或 R25 封存集用于调参，严禁放宽既有阈值。

回归核对：clustering-golden.json 100%、冻结 600 对不低于 v0.1.1 基线（P≥0.8883 / R≥0.7952，原 97%/90% 未达继续如实记 WARN_NOT_MET）、R18 变化 P≥95% / R≥75%、R26 随机入库顺序稳定性 ≥0.92 且早报黑洞与链式桥接零误并。分语言报告 TP/FP/FN，零分母记不可计算。

记录输入摘要、时间窗口、版本、参数与 P95 耗时；只报告可复核的命令、结果与未验证项，失败保留现场，不降标。
